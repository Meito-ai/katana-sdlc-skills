#!/usr/bin/env node

// Keeps a draft verification pack on an isolated candidate revision until it is proved and approved:
// opens the candidate beside the active checkout, seals each draft as a pack-only commit, checks the
// proof reports against the sealed SHA and the pack's own index, and applies the proved pack and its
// `Verification:` line only when nothing it was proved against has changed. Applied either onto the
// current branch of the checkout it runs in, or, for a child repo reached from a factory repo
// (`--base` with `--branch`), as one commit on a new branch from that base, touching no checkout.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `usage:
  candidate.mjs begin --run <dir> --pack <repo-relative dir> [--repo <dir>] [--base <ref> --branch <new branch>]
  candidate.mjs seal --run <dir>
  candidate.mjs check --run <dir> --journeys <report> [--features <report>]
  candidate.mjs apply --run <dir>
  candidate.mjs discard --run <dir>`;

const OPTIONS = ['run', 'pack', 'repo', 'journeys', 'features', 'base', 'branch'];

const MAX_CORRECTIONS = 3;
const RESULTS = new Set(['evidence', 'fail', 'gap', 'not user-visible']);
const START = '<!-- katana-skills:start -->';
const END = '<!-- katana-skills:end -->';

class Blocked extends Error {}

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitRaw = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const nulSplit = (text) => text.split('\0').filter(Boolean);

/** Every path `git status` reports as changed or untracked, both sides of a rename included. */
function changedPaths(cwd) {
  const fields = nulSplit(gitRaw(cwd, 'status', '--porcelain=v1', '-z', '--untracked-files=all'));
  const paths = [];
  for (let i = 0; i < fields.length; i += 1) {
    const status = fields[i].slice(0, 2);
    paths.push(fields[i].slice(3));
    if (/[RC]/.test(status)) paths.push(fields[(i += 1)]);
  }
  return paths;
}

function currentBranch(cwd) {
  try {
    return git(cwd, 'symbolic-ref', '--quiet', '--short', 'HEAD');
  } catch {
    return null;
  }
}

const statePath = (run) => join(run, 'candidate.json');

function readState(run) {
  if (!existsSync(statePath(run))) throw new Blocked(`no candidate in ${run}; run begin first`);
  return JSON.parse(readFileSync(statePath(run), 'utf8'));
}

function writeState(run, state) {
  writeFileSync(statePath(run), `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

/** Normalises a repo-relative pack directory, refusing absolute paths and escapes. */
function normalisePack(pack) {
  const raw = String(pack ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
  if (!raw) throw new Blocked('missing pack');
  const normal = posix.normalize(raw);
  if (posix.isAbsolute(normal) || normal === '.' || normal === '..' || normal.startsWith('../')) {
    throw new Blocked(`pack must be a directory inside the repository: ${pack}`);
  }
  return normal;
}

const inPack = (pack, path) => path === pack || path.startsWith(`${pack}/`);

const branchExists = (repo, name) => {
  try {
    git(repo, 'rev-parse', '--verify', '--quiet', `refs/heads/${name}`);
    return true;
  } catch {
    return false;
  }
};

/** Resolves a new branch from `base` in a child repo; no checkout of it is read or changed. */
function targetOf(repo, base, branch) {
  if (!base) throw new Blocked('missing base');
  try {
    git(repo, 'check-ref-format', '--branch', branch);
  } catch {
    throw new Blocked(`invalid branch name ${branch}`);
  }
  if (branchExists(repo, branch)) throw new Blocked(`branch ${branch} already exists`);
  let head;
  try {
    head = git(repo, 'rev-parse', '--verify', '--quiet', `${base}^{commit}`);
  } catch {
    throw new Blocked(`invalid base ${base}`);
  }
  return { head, target: { base, branch } };
}

const packAt = (repo, rev, pack) => {
  try {
    git(repo, 'cat-file', '-e', `${rev}:${pack}/README.md`);
    return true;
  } catch {
    return false;
  }
};

/** Moves a closed run's files into `<run>/closed-<n>/`, so a new run neither overwrites nor reuses them. */
function setAsideClosedRun(run) {
  const entries = readdirSync(run).filter((name) => !/^closed-\d+$/.test(name));
  const n = readdirSync(run).filter((name) => /^closed-\d+$/.test(name)).length + 1;
  const kept = join(run, `closed-${n}`);
  mkdirSync(kept);
  for (const name of entries) renameSync(join(run, name), join(kept, name));
}

export function begin({ repo, run, pack, base, branch }) {
  const packDir = normalisePack(pack);
  const closed = existsSync(statePath(run));
  if (closed) {
    const open = readState(run);
    if (!open.applied && !open.discarded) throw new Blocked(`a candidate is already open in ${run}; seal, apply or discard it`);
  }
  let top;
  let head;
  let target = null;
  if (branch) {
    top = resolve(repo);
    ({ head, target } = targetOf(top, base, branch));
    if (packAt(top, head, packDir)) throw new Blocked(`a pack already exists at ${packDir}`);
  } else {
    if (base) throw new Blocked('base needs branch');
    top = git(repo, 'rev-parse', '--show-toplevel');
    if (existsSync(join(top, packDir, 'README.md'))) throw new Blocked(`a pack already exists at ${packDir}`);
    const dirty = changedPaths(top);
    if (dirty.length > 0) throw new Blocked(`uncommitted changes: ${dirty.join(', ')}`);
    head = git(top, 'rev-parse', 'HEAD');
  }

  if (closed) setAsideClosedRun(run);
  mkdirSync(run, { recursive: true });
  const candidateDir = join(resolve(run), 'candidate');
  git(top, 'worktree', 'add', '--quiet', '--detach', candidateDir, head);

  const state = {
    repo: top,
    branch: target ? null : currentBranch(top),
    target,
    originalHead: head,
    pack: packDir,
    candidate: candidateDir,
    seals: [],
    proved: null,
  };
  writeState(run, state);
  return state;
}

/** Commits the draft as a pack-only commit on the candidate: the first draft, then up to three corrections. */
export function seal({ run }) {
  const state = readState(run);
  if (state.applied || state.discarded) throw new Blocked('candidate is closed');
  if (state.seals.length > MAX_CORRECTIONS) {
    throw new Blocked(`correction budget exhausted: the first draft and ${MAX_CORRECTIONS} corrections were sealed`);
  }
  if (changedPaths(state.candidate).length === 0) throw new Blocked('nothing to seal: the candidate has no draft changes');

  // Everything the candidate differs by from the original HEAD, committed or not.
  const drafted = new Set([
    ...nulSplit(gitRaw(state.candidate, 'diff', '--name-only', '-z', '--no-renames', state.originalHead)),
    ...nulSplit(gitRaw(state.candidate, 'ls-files', '--others', '--exclude-standard', '-z')),
  ]);
  const escapes = [...drafted].filter((path) => !inPack(state.pack, path));
  if (escapes.length > 0) throw new Blocked(`draft escapes the pack: ${escapes.join(', ')}`);

  const correction = state.seals.length;
  git(state.candidate, 'add', '--all', '--', state.pack);
  git(state.candidate, 'commit', '--quiet', '--no-verify', '-m',
    correction === 0 ? 'docs(verification): draft verification pack' : `docs(verification): correction ${correction}`);
  const sha = git(state.candidate, 'rev-parse', 'HEAD');
  const tree = git(state.candidate, 'rev-parse', `HEAD:${state.pack}`);
  state.seals.push({ sha, tree });
  state.proved = null;
  writeState(run, state);
  return { sha, tree, correction, remaining: MAX_CORRECTIONS - correction };
}

/** Splits a Markdown table row on unescaped pipes. */
const cells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
const isHeaderOrRule = (first, header) => /^:?-+:?$/.test(first.replace(/\s/g, '')) || first.toLowerCase() === header;

/** Table rows under one `## <heading>` section. */
function tableRows(text, heading) {
  const rows = [];
  let inside = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^##\s+/.test(line)) inside = new RegExp(`^##\\s+${heading}\\s*$`).test(line);
    if (inside && line.trim().startsWith('|')) rows.push(cells(line));
  }
  return rows;
}

/** Reads a verify-change report: its commit stamp and its `## Evidence` rows. */
export function readProof(path) {
  if (!existsSync(path)) throw new Blocked(`missing report ${path}`);
  const text = readFileSync(path, 'utf8');
  const commit = /^Commit:\s*([0-9a-f]{40,64})\s*$/im.exec(text)?.[1] ?? null;
  const rows = tableRows(text, 'Evidence')
    .filter(([criterion]) => !isHeaderOrRule(criterion, 'criterion'))
    .map(([criterion, result = '', where = '']) => ({
      case: criterion.replace(/^Feature:\s*/, ''),
      feature: criterion.replace(/^Feature:\s*/, '').split('/')[0],
      result: result.toLowerCase(),
      where,
    }));
  return { path, commit, rows };
}

/** The sealed pack's Feature Index: each feature ID with its surface. */
function sealedIndex(state, sha) {
  const readme = gitRaw(state.candidate, 'show', `${sha}:${state.pack}/README.md`);
  return tableRows(readme, 'Feature Index')
    .filter(([id]) => !isHeaderOrRule(id, 'feature id'))
    .map(([id, surface = '']) => ({ id: id.replace(/`/g, ''), surface: surface.replace(/`/g, '') }));
}

/** A gap's `Where` with any trailing commit stamp removed: what is left must name the obstacle. */
const obstacleOf = (where) => where.replace(/(?:^|·)\s*commit\s+[0-9a-f]{7,64}\s*$/i, '').replace(/[·\s]+$/, '').trim();

/**
 * Accepts the proof of the sealed candidate: one journey per indexed surface, a journey with evidence,
 * every indexed feature exercised, no reachable case failed, and every gap naming its obstacle.
 */
export function check({ run, journeys, features }) {
  const state = readState(run);
  const sealed = state.seals.at(-1);
  if (!sealed) throw new Blocked('nothing sealed to check');
  if (!journeys) throw new Blocked('missing journeys');
  const journeyProof = readProof(journeys);
  const reports = [journeyProof, ...(features ? [readProof(features)] : [])];
  state.proved = null;
  writeState(run, state);

  for (const report of reports) {
    if (report.commit !== sealed.sha) {
      throw new Blocked(`${report.path} verifies ${report.commit ?? 'no commit'}, not the candidate ${sealed.sha}`);
    }
  }
  const rows = reports.flatMap((r) => r.rows);
  const odd = rows.find((r) => !RESULTS.has(r.result));
  if (odd) throw new Blocked(`unknown result ${odd.result || '(empty)'} for ${odd.case}`);
  if (!journeyProof.rows.some((r) => r.result === 'evidence')) throw new Blocked('no journey succeeded');
  const failed = rows.filter((r) => r.result === 'fail');
  if (failed.length > 0) throw new Blocked(`a reachable case failed: ${failed.map((r) => r.case).join(', ')}`);
  const gaps = rows.filter((r) => r.result === 'gap').map((r) => ({ case: r.case, where: r.where }));
  const bare = gaps.filter((g) => !obstacleOf(g.where));
  if (bare.length > 0) throw new Blocked(`gap without its obstacle: ${bare.map((g) => g.case).join(', ')}`);

  const index = sealedIndex(state, sealed.sha);
  const journeyFeatures = new Set(journeyProof.rows.map((r) => r.feature));
  const surfaces = [...new Set(index.map((f) => f.surface))];
  const unjourneyed = surfaces.filter((s) => !index.some((f) => f.surface === s && journeyFeatures.has(f.id)));
  if (unjourneyed.length > 0) throw new Blocked(`no journey for surface ${unjourneyed.join(', ')}`);
  const exercised = new Set(rows.map((r) => r.feature));
  const unexercised = index.filter((f) => !exercised.has(f.id)).map((f) => f.id);
  if (unexercised.length > 0) throw new Blocked(`features never exercised: ${unexercised.join(', ')}`);

  state.proved = { sha: sealed.sha, tree: sealed.tree, reports: reports.map((r) => r.path) };
  writeState(run, state);
  return {
    sha: sealed.sha,
    evidence: rows.filter((r) => r.result === 'evidence').length,
    fail: 0,
    gaps,
  };
}

/** Sets `Verification: <value>` under `### Implementation` in the katana block, adding what is missing. */
export function withVerificationLine(text, value) {
  const line = `Verification: ${value}`;
  if (text === null || !text.includes(START) || !text.includes(END)) {
    const block = [START, '## Katana skills', '', '### Implementation', '', line, END, ''].join('\n');
    if (text === null || text.trim() === '') return block;
    return `${text.replace(/\n*$/, '\n\n')}${block}`;
  }
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l.includes(START));
  const end = lines.findIndex((l, i) => i > start && l.includes(END));
  let impl = -1;
  let implEnd = end;
  for (let i = start + 1; i < end; i += 1) {
    if (impl === -1 && /^###\s+Implementation\s*$/.test(lines[i])) impl = i;
    else if (impl !== -1 && /^#{1,3}\s+/.test(lines[i])) {
      implEnd = i;
      break;
    }
  }
  if (impl === -1) {
    lines.splice(end, 0, ...(lines[end - 1]?.trim() === '' ? [] : ['']), '### Implementation', '', line);
    return lines.join('\n');
  }
  const existing = lines.findIndex((l, i) => i > impl && i < implEnd && /^Verification:/.test(l));
  if (existing !== -1) {
    lines[existing] = line;
    return lines.join('\n');
  }
  let at = implEnd;
  while (at > impl + 1 && lines[at - 1].trim() === '') at -= 1;
  lines.splice(at, 0, line);
  return lines.join('\n');
}

const readOrNull = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : null);
const hasBlock = (text) => text !== null && text.includes(START) && text.includes(END);

/**
 * The instruction files that get the pointer: those already holding a katana block among `AGENTS.md`
 * and a `CLAUDE.md` that does not defer to it, else `AGENTS.md` alone.
 */
function pointerFiles(repo) {
  const claude = readOrNull(join(repo, 'CLAUDE.md'));
  const readers = ['AGENTS.md', ...(claude !== null && !/@?AGENTS\.md\b/.test(claude) ? ['CLAUDE.md'] : [])];
  const withBlock = readers.filter((file) => hasBlock(readOrNull(join(repo, file))));
  return withBlock.length > 0 ? withBlock : ['AGENTS.md'];
}

/** What changed since the proof, in the original checkout or the candidate; empty when nothing did. */
function changesSinceProof(state) {
  const changes = [];
  if (state.target) {
    const { base, branch } = state.target;
    let now = null;
    try {
      now = git(state.repo, 'rev-parse', '--verify', '--quiet', `${base}^{commit}`);
    } catch {
      now = null;
    }
    if (now !== state.originalHead) changes.push(`base ${base} moved from ${state.originalHead} to ${now ?? 'nothing'}`);
    if (branchExists(state.repo, branch)) changes.push(`branch ${branch} already exists`);
  } else {
    const head = git(state.repo, 'rev-parse', 'HEAD');
    if (head !== state.originalHead) changes.push(`HEAD moved from ${state.originalHead} to ${head}`);
    const branch = currentBranch(state.repo);
    if (branch !== state.branch) changes.push(`branch changed from ${state.branch ?? 'detached'} to ${branch ?? 'detached'}`);
    const dirty = changedPaths(state.repo);
    if (dirty.length > 0) changes.push(`checkout has uncommitted changes: ${dirty.join(', ')}`);
  }
  if (!existsSync(state.candidate)) return [...changes, 'the candidate worktree is gone'];
  const candidateHead = git(state.candidate, 'rev-parse', 'HEAD');
  if (candidateHead !== state.proved.sha) changes.push(`the candidate moved from ${state.proved.sha} to ${candidateHead}`);
  else if (git(state.candidate, 'rev-parse', `HEAD:${state.pack}`) !== state.proved.tree) changes.push('the proved pack content changed');
  const unsealed = changedPaths(state.candidate);
  if (unsealed.length > 0) changes.push(`the candidate has unsealed edits: ${unsealed.join(', ')}`);
  return changes;
}

/** Restores `files` to the original HEAD after a failed install, returning any step that failed. */
function rollback(repo, files) {
  const failures = [];
  const attempt = (...args) => {
    try {
      git(repo, ...args);
    } catch (error) {
      failures.push(`git ${args.join(' ')}: ${(error.stderr?.toString() || error.message).trim()}`);
    }
  };
  attempt('reset', '--quiet', '--', ...files);
  const tracked = files.filter((f) => git(repo, 'ls-tree', '--name-only', 'HEAD', '--', f) !== '');
  if (tracked.length > 0) attempt('checkout', 'HEAD', '--', ...tracked);
  attempt('clean', '-fdq', '--', ...files);
  return failures;
}

/** Rechecks the original checkout and the proved candidate, then records the pack and its pointer. */
export function apply({ run }) {
  const state = readState(run);
  if (state.applied || state.discarded) throw new Blocked('candidate is closed');
  const sealed = state.seals.at(-1);
  if (!state.proved || !sealed || state.proved.sha !== sealed.sha) throw new Blocked('the candidate has no accepted proof');
  const changes = changesSinceProof(state);
  if (changes.length > 0) throw new Blocked(`nothing installed: ${changes.join('; ')}`);
  return state.target ? applyToBranch(run, state) : applyToCheckout(run, state);
}

/** Writes `Verification: <pack>` into each of `files` under `dir`. */
function writePointers(dir, pack, files) {
  for (const file of files) {
    const path = join(dir, file);
    writeFileSync(path, withVerificationLine(readOrNull(path), pack), 'utf8');
  }
}

/** Commits the proved pack and its pointer onto the current branch of the original checkout. */
function applyToCheckout(run, state) {
  const pointers = pointerFiles(state.repo);
  const files = [state.pack, ...pointers];
  try {
    git(state.repo, 'rm', '-r', '-q', '--ignore-unmatch', '--', state.pack);
    git(state.repo, 'checkout', state.proved.sha, '--', state.pack);
    writePointers(state.repo, state.pack, pointers);
    git(state.repo, 'add', '--all', '--', ...files);
    git(state.repo, 'commit', '--quiet', '-m', 'docs(verification): add verification pack');
  } catch (error) {
    const reason = (error.stderr?.toString() || error.message).trim();
    const failures = rollback(state.repo, files);
    const rest = failures.length > 0 ? `; rollback incomplete: ${failures.join('; ')}` : '';
    throw new Blocked(`commit failed, nothing installed: ${reason}${rest}`);
  }

  return close(run, state, { commit: git(state.repo, 'rev-parse', 'HEAD'), pack: state.pack, files });
}

/**
 * Squashes the proved pack and its pointer into one commit on the base inside the candidate, then
 * creates the target branch at it. No checkout of the repo is read or changed.
 */
function applyToBranch(run, state) {
  const dir = state.candidate;
  const pointers = pointerFiles(dir);
  const files = [state.pack, ...pointers];
  try {
    git(dir, 'reset', '--quiet', '--soft', state.originalHead);
    writePointers(dir, state.pack, pointers);
    git(dir, 'add', '--all', '--', ...files);
    git(dir, 'commit', '--quiet', '-m', 'docs(verification): add verification pack');
  } catch (error) {
    const reason = (error.stderr?.toString() || error.message).trim();
    git(dir, 'reset', '--quiet', '--hard', state.proved.sha);
    git(dir, 'clean', '-fdq');
    throw new Blocked(`commit failed, nothing installed: ${reason}`);
  }
  const commit = git(dir, 'rev-parse', 'HEAD');
  git(state.repo, 'branch', state.target.branch, commit);
  return close(run, state, { commit, branch: state.target.branch, pack: state.pack, files });
}

/** Records the install, then removes the candidate worktree, reporting it when it stays. */
function close(run, state, result) {
  state.applied = { commit: result.commit, ...(result.branch ? { branch: result.branch } : {}) };
  writeState(run, state);
  try {
    git(state.repo, 'worktree', 'remove', state.candidate);
  } catch {
    result.candidateKept = state.candidate;
  }
  return result;
}

/** Closes a rejected or exhausted candidate: saves the whole draft as a patch, then removes the worktree. */
export function discard({ run }) {
  const state = readState(run);
  if (state.applied) throw new Blocked('candidate was applied');
  const draft = join(run, 'draft.patch');
  if (existsSync(state.candidate)) {
    git(state.candidate, 'add', '--all');
    writeFileSync(draft, gitRaw(state.candidate, 'diff', '--cached', '--binary', state.originalHead), 'utf8');
    git(state.repo, 'worktree', 'remove', '--force', state.candidate);
  }
  state.discarded = true;
  state.proved = null;
  writeState(run, state);
  return { draft, run };
}

function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(OPTIONS.map((name) => [name, { type: 'string' }])),
  });
  const command = positionals[0];
  const repo = resolve(options.repo ?? process.cwd());
  try {
    if (!options.run) throw new Blocked('missing run');
    const run = resolve(options.run);
    let result;
    if (command === 'begin') result = begin({ repo, run, pack: options.pack, base: options.base, branch: options.branch });
    else if (command === 'seal') result = seal({ run });
    else if (command === 'check') result = check({ run, journeys: options.journeys, features: options.features });
    else if (command === 'apply') result = apply({ run });
    else if (command === 'discard') result = discard({ run });
    else {
      console.error(USAGE);
      process.exitCode = 2;
      return;
    }
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    if (error instanceof Blocked) {
      console.log(`blocked: ${error.message}`);
      process.exitCode = 1;
    } else {
      console.error(error.stderr?.toString() || error.message);
      process.exitCode = 2;
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
