#!/usr/bin/env node

// Keeps a draft verification pack on an isolated candidate revision until it is proved and approved:
// opens the candidate beside the active checkout, seals each draft as a pack-only commit, checks the
// proof reports against the sealed SHA, and applies the proved pack and its `Verification:` line only
// when the original checkout and the candidate are both unchanged.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `usage:
  candidate.mjs begin --run <dir> --pack <repo-relative dir> [--repo <dir>]
  candidate.mjs seal --run <dir>
  candidate.mjs check --run <dir> --journeys <report> [--features <report>]
  candidate.mjs apply --run <dir>
  candidate.mjs discard --run <dir>`;

const OPTIONS = ['run', 'pack', 'repo', 'journeys', 'features'];

class Blocked extends Error {}

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const porcelain = (cwd) => execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd, encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);

const statePath = (run) => join(run, 'candidate.json');

const MAX_CORRECTIONS = 3;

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

export function begin({ repo, run, pack }) {
  const top = git(repo, 'rev-parse', '--show-toplevel');
  const packDir = normalisePack(pack);
  if (existsSync(statePath(run))) {
    const open = JSON.parse(readFileSync(statePath(run), 'utf8'));
    if (!open.applied && !open.discarded) throw new Blocked(`a candidate is already open in ${run}; seal, apply or discard it`);
  }
  if (existsSync(join(top, packDir, 'README.md'))) throw new Blocked(`a pack already exists at ${packDir}`);
  const dirty = porcelain(top);
  if (dirty.length > 0) throw new Blocked(`uncommitted changes: ${dirty.map((l) => l.slice(3)).join(', ')}`);

  const head = git(top, 'rev-parse', 'HEAD');
  let branch = null;
  try {
    branch = git(top, 'symbolic-ref', '--quiet', '--short', 'HEAD');
  } catch {
    branch = null;
  }

  mkdirSync(run, { recursive: true });
  const candidateDir = join(resolve(run), 'candidate');
  git(top, 'worktree', 'add', '--quiet', '--detach', candidateDir, head);

  const state = { repo: top, branch, originalHead: head, pack: packDir, candidate: candidateDir, seals: [], proved: null };
  writeState(run, state);
  return state;
}

const inPack = (pack, path) => path === pack || path.startsWith(`${pack}/`);

/** Paths a porcelain line names (both sides of a rename). */
const porcelainPaths = (line) => line.slice(3).split(' -> ').map((p) => p.replace(/^"|"$/g, ''));

/** Commits the draft as a pack-only commit on the candidate: the first draft, then up to three corrections. */
export function seal({ run }) {
  const state = readState(run);
  if (state.applied || state.discarded) throw new Blocked('candidate is closed');
  const changed = porcelain(state.candidate);
  if (changed.length === 0) throw new Blocked('nothing to seal: the candidate has no draft changes');
  const escapes = changed.flatMap(porcelainPaths).filter((path) => !inPack(state.pack, path));
  if (escapes.length > 0) throw new Blocked(`draft escapes the pack: ${escapes.join(', ')}`);
  if (state.seals.length > MAX_CORRECTIONS) {
    throw new Blocked(`correction budget exhausted: the first draft and ${MAX_CORRECTIONS} corrections were sealed`);
  }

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

/** Reads a verify-change report: its commit stamp and its `## Evidence` rows. */
export function readProof(path) {
  if (!existsSync(path)) throw new Blocked(`missing report ${path}`);
  const text = readFileSync(path, 'utf8');
  const commit = /^Commit:\s*([0-9a-f]{40,64})\s*$/im.exec(text)?.[1] ?? null;
  const rows = [];
  let inEvidence = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^##\s+/.test(line)) inEvidence = /^##\s+Evidence\s*$/.test(line);
    if (!inEvidence || !line.trim().startsWith('|')) continue;
    const [criterion, result, where = ''] = cells(line);
    if (/^-+$/.test(criterion.replace(/[:\s]/g, '')) || /^Criterion$/i.test(criterion)) continue;
    rows.push({ case: criterion.replace(/^Feature:\s*/, ''), result: result.toLowerCase(), where });
  }
  return { path, commit, rows };
}

/** Accepts the proof of the sealed candidate: one journey proved, no reachable case failed. */
export function check({ run, journeys, features }) {
  const state = readState(run);
  const sealed = state.seals.at(-1);
  if (!sealed) throw new Blocked('nothing sealed to check');
  if (!journeys) throw new Blocked('missing journeys');
  const reports = [readProof(journeys), ...(features ? [readProof(features)] : [])];

  for (const report of reports) {
    if (report.commit !== sealed.sha) {
      throw new Blocked(`${report.path} verifies ${report.commit ?? 'no commit'}, not the candidate ${sealed.sha}`);
    }
  }
  const rows = reports.flatMap((r) => r.rows);
  const failed = rows.filter((r) => r.result === 'fail');
  const summary = {
    sha: sealed.sha,
    evidence: rows.filter((r) => r.result === 'evidence').length,
    fail: failed.length,
    gaps: rows.filter((r) => r.result === 'gap').map(({ case: id, where }) => ({ case: id, where })),
  };

  state.proved = null;
  writeState(run, state);
  if (!reports[0].rows.some((r) => r.result === 'evidence')) throw new Blocked('no journey succeeded');
  if (failed.length > 0) throw new Blocked(`a reachable case failed: ${failed.map((r) => r.case).join(', ')}`);
  const bare = summary.gaps.filter((g) => !g.where);
  if (bare.length > 0) throw new Blocked(`gap without its obstacle: ${bare.map((g) => g.case).join(', ')}`);

  state.proved = { sha: sealed.sha, tree: sealed.tree, reports: reports.map((r) => r.path) };
  writeState(run, state);
  return summary;
}

const START = '<!-- katana-skills:start -->';
const END = '<!-- katana-skills:end -->';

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

/** Rechecks the original checkout and the proved candidate, then records the pack and its pointer. */
export function apply({ run }) {
  const state = readState(run);
  if (state.applied || state.discarded) throw new Blocked('candidate is closed');
  const sealed = state.seals.at(-1);
  if (!state.proved || !sealed || state.proved.sha !== sealed.sha) throw new Blocked('the candidate has no accepted proof');

  const changes = [];
  const head = git(state.repo, 'rev-parse', 'HEAD');
  if (head !== state.originalHead) changes.push(`HEAD moved from ${state.originalHead} to ${head}`);
  let branch = null;
  try {
    branch = git(state.repo, 'symbolic-ref', '--quiet', '--short', 'HEAD');
  } catch {
    branch = null;
  }
  if (branch !== state.branch) changes.push(`branch changed from ${state.branch ?? 'detached'} to ${branch ?? 'detached'}`);
  const dirty = porcelain(state.repo);
  if (dirty.length > 0) changes.push(`checkout has uncommitted changes: ${dirty.map((l) => l.slice(3)).join(', ')}`);
  if (!existsSync(state.candidate)) {
    changes.push('the candidate worktree is gone');
  } else {
    const candidateHead = git(state.candidate, 'rev-parse', 'HEAD');
    if (candidateHead !== state.proved.sha) changes.push(`the candidate moved from ${state.proved.sha} to ${candidateHead}`);
    else if (git(state.candidate, 'rev-parse', `HEAD:${state.pack}`) !== state.proved.tree) changes.push('the proved pack content changed');
    const draftDirty = porcelain(state.candidate);
    if (draftDirty.length > 0) changes.push(`the candidate has unsealed edits: ${draftDirty.map((l) => l.slice(3)).join(', ')}`);
  }
  if (changes.length > 0) throw new Blocked(`nothing installed: ${changes.join('; ')}`);

  const files = [state.pack, 'AGENTS.md'];
  const claude = readOrNull(join(state.repo, 'CLAUDE.md'));
  if (claude !== null && !/@?AGENTS\.md\b/.test(claude)) files.push('CLAUDE.md');
  try {
    git(state.repo, 'checkout', state.proved.sha, '--', state.pack);
    for (const file of files.slice(1)) {
      const path = join(state.repo, file);
      writeFileSync(path, withVerificationLine(readOrNull(path), state.pack), 'utf8');
    }
    git(state.repo, 'add', '--all', '--', ...files);
    git(state.repo, 'commit', '--quiet', '-m', 'docs(verification): add verification pack');
  } catch (error) {
    git(state.repo, 'reset', '--quiet', '--', ...files);
    const tracked = files.filter((f) => git(state.repo, 'ls-tree', '--name-only', 'HEAD', '--', f) !== '');
    if (tracked.length > 0) git(state.repo, 'checkout', 'HEAD', '--', ...tracked);
    git(state.repo, 'clean', '-fdq', '--', ...files);
    throw new Blocked(`commit failed, nothing installed: ${(error.stderr?.toString() || error.message).trim()}`);
  }

  const commit = git(state.repo, 'rev-parse', 'HEAD');
  git(state.repo, 'worktree', 'remove', state.candidate);
  state.applied = { commit };
  writeState(run, state);
  return { commit, pack: state.pack, files };
}

/** Closes a rejected or exhausted candidate: saves the whole draft as a patch, then removes the worktree. */
export function discard({ run }) {
  const state = readState(run);
  if (state.applied) throw new Blocked('candidate was applied');
  const draft = join(run, 'draft.patch');
  if (existsSync(state.candidate)) {
    git(state.candidate, 'add', '--all');
    const patch = execFileSync('git', ['diff', '--cached', '--binary', state.originalHead], { cwd: state.candidate, encoding: 'utf8' });
    writeFileSync(draft, patch, 'utf8');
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
    if (command === 'begin') result = begin({ repo, run, pack: options.pack });
    else if (command === 'seal') result = seal({ run });
    else if (command === 'apply') result = apply({ run });
    else if (command === 'discard') result = discard({ run });
    else if (command === 'check') result = check({ run, journeys: options.journeys, features: options.features });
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
