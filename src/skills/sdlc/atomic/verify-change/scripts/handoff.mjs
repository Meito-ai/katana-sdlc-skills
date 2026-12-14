#!/usr/bin/env node

// The build handoff of one work item across repos: each changed repo's base, head and scripted
// check outcomes, and each unchanged participating repo's revision. `compose` writes it from the
// per-repo verification reports; `check` is the receiving worker's gate, rejecting it as proof of a
// clean passing build and naming the repo at fault.

import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `usage:
  handoff.mjs compose < <json: {item, changed: [{repo, worktree, base, report, mutation?}], unchanged: [{repo, checkout} | {repo, unavailable}]}>
  handoff.mjs check --handoff <file> [--checkout <repo>=<path> ...]`;

const gitIn = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function dirtyFiles(cwd) {
  const status = execFileSync('git', ['-C', cwd, 'status', '--porcelain'], { encoding: 'utf8' });
  return status.split('\n').filter(Boolean).map((line) => line.slice(3));
}

const realpath = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

const unpipe = (cell) => cell.replaceAll('\\|', '|');
const pipe = (value) => value.replaceAll('|', '\\|');

/** The fields of a verify-change report the handoff needs. */
export function parseReport(markdown) {
  const normalized = markdown.replaceAll('\r\n', '\n');
  const [header, ...sections] = normalized.split(/^## /m);
  const line = (key, where = header) => new RegExp(`^${key}:[ \\t]*(.+?)[ \\t]*$`, 'm').exec(where)?.[1] ?? null;
  const checks = sections.find((section) => section.startsWith('Checks\n'))?.split(/^### /m, 1)[0] ?? '';
  const mutation = sections.find((section) => section.startsWith('Mutation\n')) ?? '';
  const rows = [...checks.matchAll(/^\| `(.+)` \| (\d+) \| (pass|fail) \|$/gm)].map(([, command, exit, result]) => ({
    command: unpipe(command),
    exit: Number(exit),
    result,
  }));
  return {
    commit: line('Commit'),
    repo: line('Repo'),
    worktree: line('Worktree'),
    rows,
    leftChanges: line('Checks left changes', checks),
    mutation: line('Mutation run', mutation),
    mutationCommand: line('Mutation command', mutation),
  };
}

/** One changed repo's row: what its worktree holds now, and whether its report proves a clean pass. */
function changedRepo({ repo, worktree, base, report, mutation }) {
  const head = gitIn(worktree, 'rev-parse', 'HEAD');
  const baseSha = gitIn(worktree, 'merge-base', base, 'HEAD');
  const parsed = parseReport(readFileSync(report, 'utf8'));
  const dirty = dirtyFiles(worktree);
  const failed = parsed.rows.filter((row) => row.result !== 'pass' || row.exit !== 0).map((row) => row.command);
  if (parsed.mutation === 'failed') failed.push('mutation');
  else if (mutation && (parsed.mutation !== 'completed' || parsed.mutationCommand !== mutation)) failed.push('mutation not run');
  let status = 'pass';
  if (!parsed.worktree) status = 'wrong checkout: report names no worktree';
  else if (realpath(parsed.worktree) !== realpath(worktree)) status = `wrong checkout: ran in ${parsed.worktree}`;
  else if (parsed.repo && parsed.repo !== repo) status = `wrong checkout: report for ${parsed.repo}`;
  else if (parsed.commit !== head) status = `stale: report at ${parsed.commit ?? 'no commit'}`;
  else if (dirty.length > 0) status = `dirty: ${dirty.join(', ')}`;
  else if (parsed.leftChanges !== 'none') status = `dirty: ${parsed.leftChanges ?? 'no Checks left changes line'}`;
  else if (parsed.rows.length === 0) status = 'fail: no checks recorded';
  else if (failed.length > 0) status = `fail: ${failed.join(', ')}`;
  return {
    repo,
    base: baseSha,
    head,
    status,
    mutation: parsed.mutation ?? 'not configured',
    report,
    rows: parsed.rows,
  };
}

function unchangedRepo({ repo, checkout, unavailable }) {
  if (unavailable) return { repo, revision: `unavailable: ${unavailable}` };
  return { repo, revision: gitIn(checkout, 'rev-parse', 'HEAD') };
}

export function compose({ item, changed = [], unchanged = [] }) {
  if (changed.length === 0) throw new Error('compose needs at least one changed repo');
  const repos = changed.map(changedRepo);
  const outcome = repos.every((repo) => repo.status === 'pass') ? 'pass' : 'fail';
  return [
    '# Build handoff',
    '',
    `Item: ${item ?? 'none'}`,
    `Outcome: ${outcome}`,
    '',
    '## Changed repos',
    '',
    '| Repo | Base | Head | Status | Mutation | Report |',
    '|---|---|---|---|---|---|',
    ...repos.map((r) => `| ${r.repo} | ${r.base} | ${r.head} | ${pipe(r.status)} | ${r.mutation} | \`${r.report}\` |`),
    '',
    '## Unchanged repos',
    '',
    '| Repo | Revision |',
    '|---|---|',
    ...unchanged.map(unchangedRepo).map((r) => `| ${r.repo} | ${r.revision} |`),
    '',
    '## Checks',
    '',
    '| Repo | Command | Exit | Result |',
    '|---|---|---|---|',
    ...repos.flatMap((r) => r.rows.map((row) => `| ${r.repo} | \`${pipe(row.command)}\` | ${row.exit} | ${row.result} |`)),
    '',
  ].join('\n');
}

/** Splits a Markdown table row into cells, keeping escaped pipes inside a cell. */
const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((cell) => cell.trim());

function tableRows(markdown, heading) {
  const section = markdown.split(/^## /m).find((part) => part.startsWith(`${heading}\n`));
  if (section === undefined) throw new Error(`handoff has no "## ${heading}" section`);
  return section
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .slice(2)
    .map(cells);
}

export function parseHandoff(markdown) {
  const normalized = markdown.replaceAll('\r\n', '\n');
  const outcome = /^Outcome: (pass|fail)$/m.exec(normalized)?.[1];
  if (!outcome) throw new Error('handoff has no Outcome: pass | fail line');
  return {
    outcome,
    changed: tableRows(normalized, 'Changed repos').map(([repo, base, head, status, mutation]) => ({ repo, base, head, status: unpipe(status), mutation })),
    unchanged: tableRows(normalized, 'Unchanged repos').map(([repo, revision]) => ({ repo, revision })),
    checks: tableRows(normalized, 'Checks').map(([repo, command, exit, result]) => ({
      repo,
      command: unpipe(command.replace(/^`|`$/g, '')),
      exit: Number(exit),
      result,
    })),
  };
}

/** Every reason the handoff is no proof of a clean passing build, each naming its repo. */
export function check(handoff, checkouts = {}) {
  const problems = [];
  for (const repo of handoff.changed) {
    if (repo.status !== 'pass') problems.push({ repo: repo.repo, reason: repo.status });
    else if (!handoff.checks.some((row) => row.repo === repo.repo)) problems.push({ repo: repo.repo, reason: 'no checks recorded' });
  }
  for (const row of handoff.checks) {
    const owner = handoff.changed.find((repo) => repo.repo === row.repo);
    if (!owner) problems.push({ repo: row.repo, reason: `\`${row.command}\` belongs to no changed repo` });
    else if (owner.status === 'pass' && (row.result !== 'pass' || row.exit !== 0)) {
      problems.push({ repo: row.repo, reason: `\`${row.command}\` exit ${row.exit}` });
    }
  }
  if (handoff.outcome === 'pass' && handoff.changed.some((repo) => repo.status !== 'pass')) {
    problems.push({ repo: 'handoff', reason: 'Outcome: pass with a changed repo that did not pass' });
  }
  for (const [name, path] of Object.entries(checkouts)) {
    const changed = handoff.changed.find((repo) => repo.repo === name);
    const unchanged = handoff.unchanged.find((repo) => repo.repo === name);
    const expected = changed?.head ?? unchanged?.revision;
    if (!expected) {
      problems.push({ repo: name, reason: 'not in the handoff' });
      continue;
    }
    const head = gitIn(path, 'rev-parse', 'HEAD');
    if (head !== expected) problems.push({ repo: name, reason: `checkout ${path} at ${head}, handoff ${changed ? 'head' : 'revision'} ${expected}` });
    const dirty = dirtyFiles(path);
    if (dirty.length > 0) problems.push({ repo: name, reason: `checkout ${path} has uncommitted changes: ${dirty.join(', ')}` });
  }
  return { outcome: problems.length === 0 ? 'pass' : 'reject', problems };
}

function parseCheckouts(entries = []) {
  return Object.fromEntries(
    entries.map((entry) => {
      const match = /^([^=]+)=(.+)$/.exec(entry);
      if (!match) throw new Error(`--checkout "${entry}" is not <repo>=<path>`);
      return [match[1], match[2]];
    }),
  );
}

async function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: { handoff: { type: 'string' }, checkout: { type: 'string', multiple: true } },
  });
  const [command] = positionals;
  try {
    if (command === 'compose') {
      process.stdout.write(compose(JSON.parse(await text(process.stdin))));
    } else if (command === 'check' && options.handoff) {
      const result = check(parseHandoff(readFileSync(options.handoff, 'utf8')), parseCheckouts(options.checkout));
      console.log(JSON.stringify(result));
      if (result.outcome !== 'pass') process.exitCode = 1;
    } else {
      console.error(USAGE);
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
