#!/usr/bin/env node

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const limit = 3;
const fullSha = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const USAGE = `usage:
  rounds.mjs status <run>
  rounds.mjs begin <run> <round> <commit> | <repo>=<commit>...
  rounds.mjs complete <run> <round> <commit> | <repo>=<commit>...
  rounds.mjs route <run> --verification <report> [--ledger <ledger>] [--coverage <report>]
  rounds.mjs ready <checks-report> --commit <sha>`;
const OPTIONS = ['verification', 'ledger', 'coverage', 'commit'];

/**
 * What a round pins: one commit for a single repo, or the head of every changed repo of a work item
 * across repos as `<repo>=<commit>`. Returns `{ commit }` or `{ commits: { repo: commit } }`.
 */
function parsePins(values, what) {
  const named = values.map((value) => /^([A-Za-z0-9._-]+)=(.*)$/.exec(value));
  if (named.every(Boolean) && named.length > 0) {
    const commits = {};
    for (const [, repo, commit] of named) {
      if (!fullSha.test(commit)) throw new Error(`${what}: ${repo} needs a full commit SHA`);
      if (Object.hasOwn(commits, repo)) throw new Error(`${what}: ${repo} named twice`);
      commits[repo] = commit;
    }
    return { commits };
  }
  if (named.some(Boolean) || values.length !== 1) throw new Error(`${what}: a round pins named repo heads or one commit, not both`);
  if (!fullSha.test(values[0])) throw new Error(`${what}: expected a full commit SHA`);
  return { commit: values[0] };
}

function readMarker(run, round, state) {
  let value;
  try {
    value = readFileSync(join(run, `round-${round}.${state}`), 'utf8').trim();
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  try {
    return { round, ...parsePins(value.split('\n').map((line) => line.trim()).filter(Boolean), `round ${round}`) };
  } catch {
    throw new Error(`invalid ${state} commit for round ${round}`);
  }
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

/** The failures one repo owns: failed checks to rerun, and open findings to address. */
const ownerOf = (owners, repo) => (owners[repo] ??= { checks: [], findings: [] });

function parseVerificationReport(markdown) {
  const text = markdown.replaceAll('\r\n', '\n');
  const sections = text.split(/^## /m);
  const failures = [];
  const gaps = [];
  const owners = {};
  const unattributed = [];

  const checksSection = sections.find((s) => s.startsWith('Checks\n'));
  if (checksSection) {
    const body = checksSection.split(/^### /m, 1)[0];
    for (const row of body.matchAll(/^\| `(.+)` \| (\d+) \| (pass|fail) \|$/gm)) {
      if (row[3] === 'fail') failures.push(`check failed: ${row[1].replaceAll('\\|', '|')} (exit ${row[2]})`);
    }
    // An integrated run copies the handoff's checks with the repo that ran each one.
    for (const row of body.matchAll(/^\| `?([A-Za-z0-9._-]+)`? \| `(.+)` \| (\d+) \| (pass|fail) \|$/gm)) {
      if (row[4] !== 'fail') continue;
      const failure = `check failed: ${row[2].replaceAll('\\|', '|')} (exit ${row[3]})`;
      failures.push(failure);
      ownerOf(owners, row[1]).checks.push(failure);
    }
    const handoff = /^Handoff checks:[ \t]*(.+?)[ \t]*$/m.exec(body)?.[1];
    if (handoff && handoff !== 'pass') {
      failures.push(`handoff checks: ${handoff}`);
      unattributed.push(`handoff checks: ${handoff}`);
    }
    const dirty = /^Checks left changes:[ \t]*(.+)$/m.exec(body);
    if (dirty && dirty[1].trim() !== 'none') {
      failures.push(`checks left changes: ${dirty[1].trim()}`);
      unattributed.push(`checks left changes: ${dirty[1].trim()}`);
    }
  }

  const mutationSection = sections.find((s) => s.startsWith('Mutation\n'));
  if (mutationSection && /^Mutation run:[ \t]*failed[ \t]*$/m.test(mutationSection)) {
    failures.push('mutation run failed');
    unattributed.push('mutation run failed');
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
      if (result === 'fail') {
        failures.push(`${name}: ${where}`);
        unattributed.push(`${name}: ${where}`);
      } else if (result === 'gap') gaps.push(`${name}: ${where}`);
    }
  }

  return { failures, gaps, owners, unattributed };
}

/** Open Important and decision-needed claims, including the implementer's latest reason. */
function blockingFindings(text) {
  const findings = [];
  for (const block of text.split(/^## /m).slice(1)) {
    const field = (label) => new RegExp(`^- ${label}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(block)?.[1] ?? '';
    const blocking = field('Severity') === 'Important' || field('Decision needed') === 'yes';
    if (field('Verdict') !== 'open' || !blocking) continue;
    const repo = field('Repo');
    findings.push({
      id: block.split('\n', 1)[0].trim(),
      ...(repo ? { repo } : {}),
      summary: field('Summary'),
      status: field('Status'),
      reason: field('Reason'),
    });
  }
  return findings;
}

function ledgerOutcomeFrom(text) {
  const firstBlock = text.search(/^## /m);
  const preamble = firstBlock === -1 ? text : text.slice(0, firstBlock);
  // A review that overlapped runtime verification is preliminary until it reconciles the final evidence.
  // Any Preliminary line refuses, even an empty one, as ledger.mjs readPreliminary and open-pr do.
  const preliminary = /^Preliminary:[ \t]*(.*?)[ \t]*$/m.exec(preamble);
  if (preliminary) throw new Error(`ledger is preliminary at ${preliminary[1] || 'no commit'}: reconcile the final evidence first`);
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
  const { failures, gaps, owners, unattributed } = parseVerificationReport(readFileSync(options.verification, 'utf8'));
  const coverage = parseCoverageReport(options.coverage);
  failures.push(...coverage.failures);
  unattributed.push(...coverage.failures);
  gaps.push(...coverage.gaps);
  const ledger = options.ledger ? readFileSync(options.ledger, 'utf8').replaceAll('\r\n', '\n') : null;
  const ledgerOutcome = ledger === null ? null : ledgerOutcomeFrom(ledger);
  const blockers = ledger === null ? [] : blockingFindings(ledger);
  if (ledgerOutcome && ledgerOutcome !== 'accepted') {
    failures.push(`review ledger outcome: ${ledgerOutcome}`);
  }
  for (const { repo, id, summary } of blockers) {
    if (repo) ownerOf(owners, repo).findings.push(`${id}: ${summary}`);
  }
  const routed = { owners, unattributed };
  if (failures.length > 0) {
    if (current.remaining > 0) {
      return {
        action: 'fix-cycle',
        remaining: current.remaining,
        nextRound: (current.completed?.round ?? 0) + 1,
        failures,
        gaps,
        ledgerOutcome,
        ...routed,
      };
    }
    return {
      action: 'stop-before-publish',
      remaining: 0,
      nextRound: null,
      failures,
      gaps,
      ledgerOutcome,
      blockers,
      ...routed,
    };
  }
  // The one publication decision: ready for review only after an accepted review with no evidence gap.
  return {
    action: 'open-pr',
    draft: gaps.length > 0 || ledgerOutcome !== 'accepted' ? 'yes' : 'no',
    remaining: current.remaining,
    nextRound: null,
    failures: [],
    gaps,
    ledgerOutcome,
    ...routed,
  };
}

/**
 * Whether check-change's report may go to the independent verifier: stamped at the pinned commit,
 * every check passing, no tooling change, a configured mutation run completed and no failing
 * build-time eval. Eval gaps (a budget block, say) stay explicit and never withhold the handoff.
 */
function ready(reportPath, commit) {
  if (!fullSha.test(commit ?? '')) throw new Error('ready needs --commit <full sha>');
  const text = readFileSync(reportPath, 'utf8').replaceAll('\r\n', '\n');
  const reasons = [];
  const stamped = /^Commit:[ \t]*(\S+)/m.exec(text)?.[1];
  if (!stamped) reasons.push('report has no Commit line');
  else if (stamped.toLowerCase() !== commit.toLowerCase()) reasons.push(`report ran on ${stamped}, pinned commit is ${commit}`);
  const sections = text.split(/^## /m);
  if (!sections.some((section) => section.startsWith('Checks\n'))) reasons.push('report has no Checks section');
  const { failures, gaps } = parseVerificationReport(text);
  reasons.push(...failures);
  const mutation = sections.find((section) => section.startsWith('Mutation\n')) ?? '';
  if (/^Mutation command:/m.test(mutation) && !/^Mutation run:[ \t]*(completed|failed)[ \t]*$/m.test(mutation)) {
    reasons.push('mutation run incomplete');
  }
  return { ready: reasons.length === 0, commit, reasons, gaps };
}

try {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(OPTIONS.map((name) => [name, { type: 'string' }])),
  });
  const [command, run, roundArg, ...pins] = positionals;
  if (!run || !['status', 'begin', 'complete', 'route', 'ready'].includes(command)) {
    throw new Error(USAGE);
  }
  if (command === 'ready') {
    const result = ready(run, options.commit);
    console.log(JSON.stringify(result));
    if (!result.ready) process.exitCode = 3;
  } else if (command === 'status') {
    console.log(JSON.stringify(status(run)));
  } else if (command === 'route') {
    console.log(JSON.stringify(route(run, options)));
  } else if (command === 'begin' || command === 'complete') {
    if (!/^\d$/.test(roundArg ?? '') || pins.length === 0) {
      throw new Error('expected a round number and its pinned commits: <commit> or <repo>=<commit>...');
    }
    const round = Number(roundArg);
    if (round > limit) throw new Error('fix cycle limit reached');
    const pinned = parsePins(pins, `round ${round}`);
    const { active, completed } = status(run);
    if (command === 'begin' && (active || round !== (completed?.round ?? -1) + 1)) {
      throw new Error('resume the active round or start the next round in order');
    }
    if (command === 'complete' && round !== active?.round) throw new Error('round is not active');
    if (command === 'complete' && Boolean(active.commits) !== Boolean(pinned.commits)) {
      throw new Error('complete the round as it began: named repo heads or one commit');
    }
    // A repo that joins mid-cycle may be completed too; every repo the round began with must be.
    const missing = Object.keys(active?.commits ?? {}).filter((repo) => command === 'complete' && !pinned.commits?.[repo]);
    if (missing.length > 0) throw new Error(missing.map((repo) => `${repo}: no verified head`).join('; '));
    const content = pinned.commits ? Object.entries(pinned.commits).map(([repo, sha]) => `${repo}=${sha}`).join('\n') : pinned.commit;
    writeFileSync(join(run, `round-${round}.${command === 'begin' ? 'start' : 'complete'}`), content + '\n', { flag: 'wx' });
    console.log(JSON.stringify(status(run)));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
