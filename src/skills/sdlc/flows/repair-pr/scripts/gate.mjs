#!/usr/bin/env node

// The gate before a repair push: the reports of one repair cycle, read from disk, must speak for the
// commits about to be pushed and show nothing failing or missing. Every scripted check report and the
// verification report carry the head they ran on (`Commit:`, or an integrated run's `## Participants`
// revisions), the checks passed and left no changes, a configured mutation run completed, no criterion,
// mapped feature or contract failed or went unexercised, and the review ledger is `accepted`. Every head
// needs its own checks report, and several heads need an integrated verification that names each one. The
// ledger carries no stamp of its own: `review-change` refuses a verification stamped for another commit,
// so an accepted ledger is bound to the head through the verification it reviewed, and must not be older
// than that verification. It reads only the files named and writes nothing.
//
// Exit 0 prints {status: pass, heads}; exit 1 prints {status: stale | fail, heads, stale, failures, gaps};
// exit 2 is a usage error.

import { readFileSync, statSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = 'usage: gate.mjs --head <sha> | --head <repo>=<sha>... --verification <report> --ledger <ledger> --checks <report>... [--coverage <report>]';
const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;

const sections = (markdown) => markdown.replaceAll('\r\n', '\n').split(/^## /m);
const section = (markdown, heading) => sections(markdown).find((part) => part.startsWith(`${heading}\n`));
const cellsOf = (line) => line.trim().slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim().replaceAll('\\|', '|'));
const tableRows = (body) => (body ?? '')
  .split('\n')
  .filter((line) => line.trim().startsWith('|') && line.trim().endsWith('|'))
  .map(cellsOf)
  .filter((cells) => !cells.every((cell) => /^:?-{3,}:?$/.test(cell)));

/** The heads to push: one `{repo: null, sha}`, or one per repo of a linked set. */
export function parseHeads(values) {
  const heads = (values ?? []).map((value) => {
    const [repo, sha] = value.includes('=') ? value.split('=', 2) : [null, value];
    if (!FULL_SHA.test(sha ?? '')) throw new Error(`--head ${value} does not name a full commit SHA`);
    return { repo, sha: sha.toLowerCase() };
  });
  if (heads.length === 0) throw new Error(USAGE);
  if (heads.length > 1 && heads.some((head) => !head.repo)) throw new Error('several heads each need <repo>=<sha>');
  return heads;
}

/** What a report's stamp disagrees with: its `Commit:` line, or an integrated run's participant revisions. */
export function staleness(name, markdown, heads, { integrated = true } = {}) {
  const commit = /^Commit:[ \t]*(\S+)/m.exec(markdown)?.[1]?.toLowerCase();
  if (!commit) return [`${name}: no Commit line`];
  const participants = tableRows(section(markdown, 'Participants')).slice(1);
  if (integrated && heads.length > 1 && participants.length === 0) return [`${name}: one commit stamp cannot speak for ${heads.length} heads: run it integrated`];
  if (participants.length > 0 && heads.some((head) => head.repo)) {
    return heads.flatMap(({ repo, sha }) => {
      const row = participants.find(([participant]) => participant.replaceAll('`', '') === repo);
      if (!row) return [`${name}: ${repo} is not among its participants`];
      return row[3]?.toLowerCase() === sha ? [] : [`${name}: ${repo} was tested at ${row[3]}, the head to push is ${sha}`];
    });
  }
  if (heads.some((head) => head.sha === commit)) return [];
  return [`${name}: ran on ${commit}, not on ${heads.map((head) => head.sha).join(' or ')}`];
}

/** Failed checks, changes the checks left, a failed mutation run, and failed or unexercised evidence. */
export function reportFindings(markdown) {
  const failures = [];
  const gaps = [];
  const checks = section(markdown, 'Checks');
  if (checks) {
    const body = checks.split(/^### /m, 1)[0];
    for (const cells of tableRows(body)) {
      const result = cells.at(-1);
      if (result === 'fail') failures.push(`check failed: ${cells.at(-3)} (exit ${cells.at(-2)})`);
    }
    const dirty = /^Checks left changes:[ \t]*(.+)$/m.exec(body)?.[1]?.trim();
    if (dirty && dirty !== 'none') failures.push(`checks left changes: ${dirty}`);
    const handoff = /^Handoff checks:[ \t]*(.+?)[ \t]*$/m.exec(body)?.[1];
    if (handoff && handoff !== 'pass') failures.push(`handoff checks: ${handoff}`);
  }
  const mutation = section(markdown, 'Mutation');
  if (mutation && /^Mutation run:[ \t]*failed[ \t]*$/m.test(mutation)) failures.push('mutation run failed');
  for (const heading of ['Evidence', 'Cross-repo']) {
    for (const cells of tableRows(section(markdown, heading))) {
      if (cells.length !== 3) continue;
      const [name, result, where] = cells;
      if (result === 'fail') failures.push(`${heading === 'Cross-repo' ? 'contract failed: ' : ''}${name}: ${where}`);
      else if (result === 'gap') gaps.push(`${name}: ${where}`);
    }
  }
  return { failures, gaps };
}

/** Whether a verification report exercised anything: an evidence table with at least one row. */
export function exercised(markdown) {
  const evidence = section(markdown, 'Evidence');
  if (!evidence || /^Evidence:[ \t]*off[ \t]*$/m.test(evidence)) return false;
  return tableRows(evidence).slice(1).some((cells) => cells.length === 3);
}

/** The ledger's outcome, from the line before its first finding. */
export function ledgerOutcome(markdown) {
  const text = markdown.replaceAll('\r\n', '\n');
  const first = text.search(/^## /m);
  const preamble = first === -1 ? text : text.slice(0, first);
  return /^Outcome:[ \t]*(accepted|revision needed|decision needed)[ \t]*$/m.exec(preamble)?.[1] ?? null;
}

export function gate({ heads, verification, ledger, checks = [], coverage }) {
  const read = (path) => readFileSync(path, 'utf8');
  const checkStamps = checks.map((path) => /^Commit:[ \t]*(\S+)/m.exec(read(path))?.[1]?.toLowerCase());
  const unchecked = heads.filter((head) => !checkStamps.includes(head.sha)).map((head) => `${head.repo ? `${head.repo}: ` : ''}no checks report for ${head.sha}`);
  // A checks report speaks for its own repo's head; the verification must speak for every head.
  const stamped = [['verification', verification, true], ...checks.map((path) => [`checks ${path}`, path, false])];
  const stale = [];
  const failures = [];
  const gaps = [...unchecked];
  if (!exercised(read(verification))) gaps.push('verification exercised nothing: Evidence is off or has no rows');
  for (const [name, path, integrated] of stamped) {
    const markdown = read(path);
    stale.push(...staleness(name, markdown, heads, { integrated }));
    const found = reportFindings(markdown);
    failures.push(...found.failures);
    gaps.push(...found.gaps);
  }
  // The ledger speaks for the verification it reviewed: a verification rerun after it leaves it stale.
  if (statSync(ledger).mtimeMs < statSync(verification).mtimeMs) stale.push('ledger: written before the verification it should have reviewed: rerun the review');
  if (coverage) {
    // The coverage report repeats the verification's own stamp (an integrated run's home commit).
    const markdown = read(coverage);
    const own = /^Commit:[ \t]*(\S+)/m.exec(markdown)?.[1]?.toLowerCase();
    const verified = /^Commit:[ \t]*(\S+)/m.exec(read(verification))?.[1]?.toLowerCase();
    if (!own || own !== verified) stale.push(`coverage: stamped ${own ?? 'nothing'}, the verification ${verified ?? 'nothing'}`);
    const found = reportFindings(markdown);
    failures.push(...found.failures);
    gaps.push(...found.gaps);
  }
  const outcome = ledgerOutcome(read(ledger));
  if (outcome === null) failures.push('review ledger has no Outcome line');
  else if (outcome !== 'accepted') failures.push(`review ledger outcome: ${outcome}`);
  const unique = (list) => [...new Set(list)];
  const result = { heads, stale: unique(stale), failures: unique(failures), gaps: unique(gaps) };
  if (result.stale.length > 0) return { status: 'stale', ...result };
  if (result.failures.length > 0 || result.gaps.length > 0) return { status: 'fail', ...result };
  return { status: 'pass', ...result };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values: options } = parseArgs({
      options: {
        head: { type: 'string', multiple: true }, verification: { type: 'string' }, ledger: { type: 'string' },
        checks: { type: 'string', multiple: true }, coverage: { type: 'string' },
      },
    });
    if (!options.verification || !options.ledger) throw new Error(USAGE);
    const result = gate({
      heads: parseHeads(options.head), verification: options.verification, ledger: options.ledger, checks: options.checks, coverage: options.coverage,
    });
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.status === 'pass' ? 0 : 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
