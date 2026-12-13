#!/usr/bin/env node

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const limit = 3;
const fullSha = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const USAGE = `usage:
  rounds.mjs status <run>
  rounds.mjs begin <run> <round> <commit>
  rounds.mjs complete <run> <round> <commit>
  rounds.mjs route <run> --verification <report> [--ledger <ledger>] [--coverage <report>]`;
const OPTIONS = ['verification', 'ledger', 'coverage'];

function readMarker(run, round, state) {
  let value;
  try {
    value = readFileSync(join(run, `round-${round}.${state}`), 'utf8').trim();
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  if (!fullSha.test(value)) throw new Error(`invalid ${state} commit for round ${round}`);
  return { round, commit: value };
}

function status(run) {
  let completed = null;
  let active = null;
  for (let round = 0; round <= limit; round++) {
    const begun = readMarker(run, round, 'start');
    const finished = readMarker(run, round, 'complete');
    if (!begun && !finished) continue;
    if (!begun || active || round !== (completed?.round ?? -1) + 1) {
      throw new Error(`inconsistent state for verification round ${round}`);
    }
    if (finished) completed = finished;
    else active = begun;
  }
  return { completed, active, remaining: limit - (active?.round ?? completed?.round ?? 0) };
}

function parseVerificationReport(markdown) {
  const text = markdown.replaceAll('\r\n', '\n');
  const sections = text.split(/^## /m);
  const failures = [];
  const gaps = [];

  const checksSection = sections.find((s) => s.startsWith('Checks\n'));
  if (checksSection) {
    const body = checksSection.split(/^### /m, 1)[0];
    for (const row of body.matchAll(/^\| `(.+)` \| (\d+) \| (pass|fail) \|$/gm)) {
      if (row[3] === 'fail') failures.push(`check failed: ${row[1].replaceAll('\\|', '|')} (exit ${row[2]})`);
    }
    const dirty = /^Checks left changes:[ \t]*(.+)$/m.exec(body);
    if (dirty && dirty[1].trim() !== 'none') {
      failures.push(`checks left changes: ${dirty[1].trim()}`);
    }
  }

  const mutationSection = sections.find((s) => s.startsWith('Mutation\n'));
  if (mutationSection && /^Mutation run:[ \t]*failed[ \t]*$/m.test(mutationSection)) {
    failures.push('mutation run failed');
  }

  const evidenceSection = sections.find((s) => s.startsWith('Evidence\n'));
  if (evidenceSection) {
    for (const rawLine of evidenceSection.split('\n').slice(1)) {
      const line = rawLine.trim();
      if (!line.startsWith('|') || !line.endsWith('|')) continue;
      const cells = line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((c) => c.trim().replaceAll('\\|', '|'));
      if (cells.length !== 3) continue;
      const [name, result, where] = cells;
      if (cells.join('|') === 'Criterion|Result|Where' || cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
      if (result === 'fail') failures.push(`${name}: ${where}`);
      else if (result === 'gap') gaps.push(`${name}: ${where}`);
    }
  }

  return { failures, gaps };
}

function readLedgerOutcome(ledgerPath) {
  if (!ledgerPath) return null;
  const text = readFileSync(ledgerPath, 'utf8').replaceAll('\r\n', '\n');
  const firstBlock = text.search(/^## /m);
  const preamble = firstBlock === -1 ? text : text.slice(0, firstBlock);
  const match = /^Outcome:[ \t]*(accepted|revision needed|decision needed)[ \t]*$/m.exec(preamble);
  if (!match) throw new Error('ledger has no valid Outcome line');
  return match[1];
}

function parseCoverageReport(coveragePath) {
  if (!coveragePath) return { failures: [], gaps: [] };
  const text = readFileSync(coveragePath, 'utf8').replaceAll('\r\n', '\n');
  const section = text.split(/^## /m).find((s) => s.startsWith('Cross-repo\n'));
  const failures = [];
  const gaps = [];
  if (!section) return { failures, gaps };
  for (const rawLine of section.split('\n').slice(1)) {
    const line = rawLine.trim();
    if (!line.startsWith('|') || !line.endsWith('|')) continue;
    const cells = line
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map((c) => c.trim().replaceAll('\\|', '|'));
    if (cells.length !== 3) continue;
    const [name, result, where] = cells;
    if (cells.join('|') === 'Contract|Result|Where' || cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
    if (result === 'fail') failures.push(`contract failed: ${name}: ${where}`);
    else if (result === 'gap') gaps.push(`${name}: ${where}`);
  }
  return { failures, gaps };
}

function route(run, options) {
  if (!options.verification) throw new Error(USAGE);
  const current = status(run);
  const { failures, gaps } = parseVerificationReport(readFileSync(options.verification, 'utf8'));
  const coverage = parseCoverageReport(options.coverage);
  failures.push(...coverage.failures);
  gaps.push(...coverage.gaps);
  const ledgerOutcome = readLedgerOutcome(options.ledger);
  if (ledgerOutcome && ledgerOutcome !== 'accepted') {
    failures.push(`review ledger outcome: ${ledgerOutcome}`);
  }
  if (failures.length > 0) {
    if (current.remaining > 0) {
      return {
        action: 'fix-cycle',
        remaining: current.remaining,
        nextRound: (current.completed?.round ?? 0) + 1,
        failures,
        gaps,
        ledgerOutcome,
      };
    }
    return {
      action: 'stop-before-publish',
      remaining: 0,
      nextRound: null,
      failures,
      gaps,
      ledgerOutcome,
    };
  }
  return {
    action: 'open-draft-pr',
    remaining: current.remaining,
    nextRound: null,
    failures: [],
    gaps,
    ledgerOutcome,
  };
}

try {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(OPTIONS.map((name) => [name, { type: 'string' }])),
  });
  const [command, run, roundArg, commit] = positionals;
  if (!run || !['status', 'begin', 'complete', 'route'].includes(command)) {
    throw new Error(USAGE);
  }
  if (command === 'status') {
    console.log(JSON.stringify(status(run)));
  } else if (command === 'route') {
    console.log(JSON.stringify(route(run, options)));
  } else if (command === 'begin' || command === 'complete') {
    if (!/^\d$/.test(roundArg ?? '') || !fullSha.test(commit ?? '')) {
      throw new Error('expected round number and full commit SHA');
    }
    const round = Number(roundArg);
    if (round > limit) throw new Error('fix cycle limit reached');
    const { active, completed } = status(run);
    if (command === 'begin' && (active || round !== (completed?.round ?? -1) + 1)) {
      throw new Error('resume the active round or start the next round in order');
    }
    if (command === 'complete' && round !== active?.round) throw new Error('round is not active');
    writeFileSync(join(run, `round-${round}.${command === 'begin' ? 'start' : 'complete'}`), commit + '\n', { flag: 'wx' });
    console.log(JSON.stringify(status(run)));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
