#!/usr/bin/env node

// The build handoff of one work item across repos: each changed repo's base, head and scripted
// check outcomes, each unchanged participating repo's revision, and the product map's base and
// candidate in the home. `compose` writes it from the per-repo verification reports; `check` is the
// receiving worker's gate, rejecting it as proof of a clean passing build and naming the repo at
// fault; `resolve` maps it onto another worker's checkouts and commands.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `usage:
  handoff.mjs compose < <json: {item, changed: [{repo, worktree, base, report, mutation?}], unchanged: [{repo, checkout} | {repo, unavailable}], map?: {repo, checkout, path, base, candidate}}>
  handoff.mjs check --handoff <file> [--checkout <repo>=<path> ...]
  handoff.mjs resolve --handoff <file> --workspace <bindings>`;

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

/** The fields of a check-change report the handoff needs. */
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

/** The map row: both revisions resolved to full SHAs in the home checkout. */
function mapRow({ repo, checkout, path, base, candidate }) {
  return { repo, path, base: gitIn(checkout, 'rev-parse', `${base}^{commit}`), candidate: gitIn(checkout, 'rev-parse', `${candidate}^{commit}`) };
}

export function compose({ item, changed = [], unchanged = [], map = null }) {
  if (changed.length === 0) throw new Error('compose needs at least one changed repo');
  const repos = changed.map(changedRepo);
  const mapSection = map ? (({ repo, path, base, candidate }) => [
    '## Map',
    '',
    '| Repo | Path | Base | Candidate |',
    '|---|---|---|---|',
    `| ${repo} | ${path} | ${base} | ${candidate} |`,
    '',
  ])(mapRow(map)) : [];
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
    ...mapSection,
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

function tableRows(markdown, heading, { optional = false } = {}) {
  const section = markdown.split(/^## /m).find((part) => part.startsWith(`${heading}\n`));
  if (section === undefined && optional) return [];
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
  const [map = null] = tableRows(normalized, 'Map', { optional: true }).map(([repo, path, base, candidate]) => ({ repo, path, base, candidate }));
  return {
    outcome,
    map,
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
    const home = handoff.map?.repo === name ? handoff.map : null;
    const expected = changed?.head ?? unchanged?.revision ?? home?.candidate;
    if (!expected) {
      problems.push({ repo: name, reason: 'not in the handoff' });
      continue;
    }
    const head = gitIn(path, 'rev-parse', 'HEAD');
    const what = changed ? 'head' : unchanged ? 'revision' : 'candidate';
    if (head !== expected) problems.push({ repo: name, reason: `checkout ${path} at ${head}, handoff ${what} ${expected}` });
    const dirty = dirtyFiles(path);
    if (dirty.length > 0) problems.push({ repo: name, reason: `checkout ${path} has uncommitted changes: ${dirty.join(', ')}` });
  }
  return { outcome: problems.length === 0 ? 'pass' : 'reject', problems };
}

/** Each `## <name>` section of workspace bindings: its `Path:`, availability and `Commands:` by kind. */
export function parseBindings(markdown) {
  const repos = new Map();
  let current = null;
  let inCommands = false;
  for (const line of markdown.replaceAll('\r\n', '\n').split('\n')) {
    const heading = /^## (\S+)\s*$/.exec(line);
    if (heading) {
      current = { name: heading[1], path: null, available: null, commands: [] };
      repos.set(current.name, current);
      inCommands = false;
      continue;
    }
    if (!current) continue;
    const command = /^-\s+([a-z-]+):\s+`([^`]+)`/.exec(line);
    if (inCommands && command) {
      current.commands.push({ kind: command[1], command: command[2] });
      continue;
    }
    inCommands = /^Commands:\s*$/.test(line);
    const field = /^(Path|Available):\s*(.+?)\s*$/.exec(line);
    if (field?.[1] === 'Path') current.path = field[2];
    if (field?.[1] === 'Available') current.available = field[2];
  }
  return repos;
}

/** The kinds a handoff's checks stand for; a single-test file run and mutation are recorded apart. */
const CHECK_KINDS = new Set(['lint', 'typecheck', 'build', 'test']);

const unavailableReason = (binding) => {
  if (!binding) return 'not in the workspace bindings';
  const declared = /^no\s*\((.+)\)$/.exec(binding.available ?? '');
  if (declared || /^no$/.test(binding.available ?? '')) return declared?.[1] ?? 'unavailable';
  if (!binding.path || !existsSync(binding.path)) return `not on disk: ${binding.path ?? 'no Path'}`;
  return null;
};

const hasCommit = (path, sha) => {
  try {
    gitIn(path, 'cat-file', '-e', `${sha}^{commit}`);
    return true;
  } catch {
    return false;
  }
};

/**
 * Maps a handoff onto this worker: each repo's local path from `bindings`, every handed-off revision
 * present there, and each changed repo's recorded commands equal to the ones this worker finds for it.
 * Returns `participants` lines for verify-behavior and the map's home checkout. A target this worker
 * lacks rejects the handoff; an unavailable dependency is only listed, so its journeys become gaps.
 */
export function resolveHandoff(handoff, bindings) {
  const problems = [];
  const participants = [];
  const unavailable = [];
  const locate = (repo, revision, required) => {
    const binding = bindings.get(repo);
    const why = unavailableReason(binding);
    if (why) {
      if (required) problems.push({ repo, reason: why });
      else unavailable.push({ repo, reason: why });
      return null;
    }
    if (!hasCommit(binding.path, revision)) {
      problems.push({ repo, reason: `revision ${revision} not in ${binding.path}: fetch it` });
      return null;
    }
    return binding;
  };

  for (const repo of handoff.changed) {
    const binding = locate(repo.repo, repo.head, true);
    if (!binding) continue;
    participants.push(`${repo.repo}@${repo.head}: ${binding.path}`);
    const ran = new Set(handoff.checks.filter((row) => row.repo === repo.repo).map((row) => row.command));
    const expected = binding.commands.filter((c) => CHECK_KINDS.has(c.kind)).map((c) => c.command);
    const notRun = expected.filter((command) => !ran.has(command));
    const extra = [...ran].filter((command) => !expected.includes(command));
    if (notRun.length > 0 || extra.length > 0) {
      const parts = [...notRun.map((c) => `\`${c}\` not run`), ...extra.map((c) => `\`${c}\` not among its commands`)];
      problems.push({ repo: repo.repo, reason: `commands differ: ${parts.join(', ')}; rerun its checks` });
    }
  }
  for (const repo of handoff.unchanged) {
    const handed = /^unavailable: (.+)$/.exec(repo.revision);
    if (handed) {
      unavailable.push({ repo: repo.repo, reason: handed[1] });
      continue;
    }
    const binding = locate(repo.repo, repo.revision, false);
    if (binding) participants.push(`${repo.repo}@${repo.revision}: ${binding.path}`);
  }
  let map = null;
  if (handoff.map) {
    const binding = locate(handoff.map.repo, handoff.map.candidate, true);
    if (binding && !hasCommit(binding.path, handoff.map.base)) {
      problems.push({ repo: handoff.map.repo, reason: `revision ${handoff.map.base} not in ${binding.path}: fetch it` });
    }
    if (binding) map = { ...handoff.map, checkout: binding.path };
  }
  return { outcome: problems.length === 0 ? 'pass' : 'reject', problems, participants: participants.join('\n'), unavailable, map };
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
    options: { handoff: { type: 'string' }, checkout: { type: 'string', multiple: true }, workspace: { type: 'string' } },
  });
  const [command] = positionals;
  try {
    if (command === 'compose') {
      process.stdout.write(compose(JSON.parse(await text(process.stdin))));
    } else if (command === 'check' && options.handoff) {
      const result = check(parseHandoff(readFileSync(options.handoff, 'utf8')), parseCheckouts(options.checkout));
      console.log(JSON.stringify(result));
      if (result.outcome !== 'pass') process.exitCode = 1;
    } else if (command === 'resolve' && options.handoff && options.workspace) {
      const result = resolveHandoff(parseHandoff(readFileSync(options.handoff, 'utf8')), parseBindings(readFileSync(options.workspace, 'utf8')));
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
