#!/usr/bin/env node

// Brings the actual base of a PR into its head branch for a repair: fetch the base the snapshot names,
// then merge it into the checked-out feature branch, never the other way, with no rebase and no force.
// A clean merge commits at once; a conflict stays in progress for the flow to resolve mechanically, then
// `conclude` commits it after checking every path is resolved, or `abandon` aborts it and confirms the
// branch is back where it was. Nothing here pushes. The merge's starting point is kept in the checkout's
// branch's run folder (`<git-dir>/katana/<branch>/merge-base.json`), outside the working tree, and
// `abandon` aborts only a merge this script started.
//
// Every command prints one JSON object. Exit 0: `up-to-date`, `merged`, `conflict` or `abandoned`.
// Exit 1: a refusal (`forbidden`, `dirty`, `wrong-branch`, `diverged`, `merge-in-progress`, `unresolved`,
// `markers`, `unstaged`, `nothing-to-conclude`, `nothing-to-abandon`, `unclean`, `failed`). Exit 2: a usage error.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `usage:
  merge-base.mjs merge --checkout <dir> --snapshot <katana-pr-snapshot/1 file> [--remote <name>]
  merge-base.mjs conclude --checkout <dir>
  merge-base.mjs abandon --checkout <dir>`;

const MARKER = /^(?:<{7}|={7}|>{7})(?: |$)/m;

class Refusal extends Error {
  constructor(status, reason, extra = {}) {
    super(reason);
    this.result = { status, reason, ...extra };
  }
}

function git(cwd, args, { allowFail = false } = {}) {
  // A listing of a large tree outgrows Node's 1 MiB default; a buffer overflow is reported, never parsed.
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (result.error) throw new Refusal('failed', `git ${args.join(' ')} failed: ${result.error.code ?? result.error.message}`);
  if (result.status !== 0 && !allowFail) {
    throw new Refusal('failed', `git ${args.join(' ')} failed: ${(result.stderr || result.stdout).trim().split(/[\n\0]/)[0]}`);
  }
  return { ok: result.status === 0, raw: result.stdout ?? '', out: (result.stdout ?? '').trim(), err: (result.stderr ?? '').trim() };
}

/** NUL-separated path listings (`-z`), so a name git would quote is read as itself. */
const zPaths = (cwd, args) => git(cwd, args).raw.split('\0').filter(Boolean);
/** Porcelain status entries `{code, path}` read with `-z`; a rename or copy carries its source as an extra field. */
function statusEntries(cwd, args = []) {
  const fields = git(cwd, ['status', '--porcelain', '-z', ...args]).raw.split('\0');
  const entries = [];
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i];
    if (field.length < 4) continue;
    const code = field.slice(0, 2);
    entries.push({ code, path: field.slice(3) });
    if (code.includes('R') || code.includes('C')) i += 1;
  }
  return entries;
}
function statePath(cwd) {
  const branch = git(cwd, ['symbolic-ref', '--short', 'HEAD'], { allowFail: true }).out || 'detached';
  return join(git(cwd, ['rev-parse', '--path-format=absolute', '--git-dir']).out, 'katana', branch, 'merge-base.json');
}
const merging = (cwd) => git(cwd, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { allowFail: true }).ok;

/** Paths that differ from HEAD or are untracked: the local work a merge must never touch. */
function localChanges(cwd) {
  return statusEntries(cwd, ['--untracked-files=all']).map(({ path }) => path);
}

/** Each unmerged path with how both sides touched it. */
function conflicts(cwd) {
  const kinds = {
    UU: 'both modified', AA: 'both added', DD: 'both deleted', AU: 'added by us', UA: 'added by them', DU: 'deleted by us', UD: 'deleted by them',
  };
  return statusEntries(cwd)
    .filter(({ code }) => kinds[code])
    .map(({ code, path }) => ({ path, kind: kinds[code] }));
}

/** Refuses a merge that would introduce a merge commit the host's only merge method rejects. */
export function policyRefusal(snapshot) {
  const methods = (snapshot.merge?.methods ?? null)?.map((method) => String(method).toLowerCase());
  if (methods && methods.length > 0 && methods.every((method) => method === 'rebase')) {
    return 'the host allows only rebase merges, which a merge commit on the branch would block';
  }
  return null;
}

function merge({ checkout, snapshot: snapshotPath, remote }) {
  remote ??= 'origin';
  let snapshot;
  try {
    snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  } catch (error) {
    throw new Refusal('failed', `snapshot ${snapshotPath} cannot be read: ${error.message}`);
  }
  const base = snapshot.base?.ref;
  const branch = snapshot.head?.ref;
  const expected = snapshot.head?.sha;
  if (!base || !branch || !expected) throw new Refusal('failed', 'the snapshot names no base ref, head ref or head revision');
  const forbidden = policyRefusal(snapshot);
  if (forbidden) throw new Refusal('forbidden', forbidden, { base });

  const current = git(checkout, ['symbolic-ref', '--short', 'HEAD'], { allowFail: true });
  if (!current.ok || current.out !== branch) throw new Refusal('wrong-branch', `${checkout} is not on ${branch}`, { branch: current.out || null });
  if (merging(checkout)) {
    const ours = readState(checkout);
    throw new Refusal('merge-in-progress', ours
      ? 'this script\'s merge of the base is still in progress: conclude or abandon it first'
      : 'a merge this script did not start is in progress: leave it to whoever started it');
  }
  const dirty = localChanges(checkout);
  if (dirty.length > 0) throw new Refusal('dirty', 'the checkout has local changes a merge could mix in or overwrite', { paths: dirty });
  const before = git(checkout, ['rev-parse', 'HEAD']).out;
  if (!git(checkout, ['merge-base', '--is-ancestor', expected, 'HEAD'], { allowFail: true }).ok) {
    throw new Refusal('diverged', `HEAD ${before} does not build on the PR head ${expected}`, { head: before, expected });
  }

  git(checkout, ['fetch', '--no-tags', remote, `+refs/heads/${base}:refs/remotes/${remote}/${base}`]);
  const ref = `${remote}/${base}`;
  const baseSha = git(checkout, ['rev-parse', `refs/remotes/${ref}`]).out;
  if (git(checkout, ['merge-base', '--is-ancestor', baseSha, 'HEAD'], { allowFail: true }).ok) {
    return { status: 'up-to-date', base, baseSha, head: before };
  }
  // An ignored local file (a .env, a build output) that the base starts tracking would be overwritten.
  // Paths the base side added, changed or retyped since the fork (a rename counts as an addition; only a
  // deletion leaves the file alone), present here as ignored files: the merge would write over each one.
  // A path collides with an ignored one when they are equal or one lies inside the other (a file where
  // the base adds a directory, or the reverse), compared without case where the checkout ignores case.
  const fold = git(checkout, ['config', '--bool', 'core.ignorecase'], { allowFail: true }).out === 'true' ? (path) => path.toLowerCase() : (path) => path;
  // Both listings are NUL-separated, so a name git would quote (non-ASCII, special characters) is compared
  // as itself; an ignored nested repository is listed with a trailing slash, which is dropped. Every
  // ignored file is listed, so only a file actually present here blocks the merge.
  const paths = (out) => out.split('\0').filter(Boolean).map((path) => path.replace(/\/$/, ''));
  const ignored = paths(git(checkout, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard']).raw).map(fold);
  const collides = (path) => ignored.some((local) => local === path || local.startsWith(`${path}/`) || path.startsWith(`${local}/`));
  const fork = git(checkout, ['merge-base', before, baseSha]).out;
  const incoming = paths(git(checkout, ['diff', '-z', '--name-only', '--no-renames', '--diff-filter=d', fork, baseSha]).raw).filter((path) => collides(fold(path)));
  if (incoming.length > 0) {
    throw new Refusal('dirty', 'the base starts tracking paths that exist here as ignored local files, which the merge would overwrite', { paths: incoming });
  }

  const state = statePath(checkout);
  mkdirSync(dirname(state), { recursive: true });
  const attempt = git(checkout, ['merge', '--no-ff', '--no-edit', '-m', `Merge ${ref} into ${branch}`, `refs/remotes/${ref}`], { allowFail: true });
  if (attempt.ok) {
    const head = git(checkout, ['rev-parse', 'HEAD']).out;
    return { status: 'merged', base, baseSha, before, head, paths: zPaths(checkout, ['diff', '-z', '--name-only', before, head]) };
  }
  const found = conflicts(checkout);
  if (!merging(checkout) || found.length === 0) {
    if (merging(checkout)) git(checkout, ['merge', '--abort'], { allowFail: true });
    throw new Refusal('failed', `the merge did not start: ${(attempt.err || attempt.out).split('\n')[0]}`, { head: git(checkout, ['rev-parse', 'HEAD']).out });
  }
  writeFileSync(state, `${JSON.stringify({ before, base, baseSha, branch, conflicts: found }, null, 2)}\n`);
  return { status: 'conflict', base, baseSha, before, conflicts: found };
}

function readState(checkout) {
  const path = statePath(checkout);
  if (!existsSync(path)) return null;
  return { path, ...JSON.parse(readFileSync(path, 'utf8')) };
}

function conclude({ checkout }) {
  const state = readState(checkout);
  if (!state || !merging(checkout)) throw new Refusal('nothing-to-conclude', 'no merge of the base is in progress here');
  const unresolved = conflicts(checkout).map(({ path }) => path);
  if (unresolved.length > 0) throw new Refusal('unresolved', 'some paths are still unmerged', { paths: unresolved });
  const marked = state.conflicts
    .map(({ path }) => path)
    .filter((path) => existsSync(join(checkout, path)) && MARKER.test(readFileSync(join(checkout, path), 'utf8')));
  if (marked.length > 0) throw new Refusal('markers', 'conflict markers remain', { paths: marked });
  const unstaged = zPaths(checkout, ['diff', '-z', '--name-only']);
  const untracked = zPaths(checkout, ['ls-files', '-z', '--others', '--exclude-standard']);
  if (unstaged.length + untracked.length > 0) {
    throw new Refusal('unstaged', 'stage the resolution, and only the resolution, before concluding', { paths: [...unstaged, ...untracked] });
  }
  git(checkout, ['commit', '--no-edit']);
  const head = git(checkout, ['rev-parse', 'HEAD']).out;
  const parents = git(checkout, ['rev-list', '--parents', '-n', '1', head]).out.split(' ').slice(1);
  if (parents[0] !== state.before || parents[1] !== state.baseSha) {
    throw new Refusal('failed', `the merge commit ${head} does not join ${state.before} and ${state.baseSha}`, { head, parents });
  }
  rmSync(state.path, { force: true });
  return { status: 'merged', base: state.base, baseSha: state.baseSha, before: state.before, head, resolved: state.conflicts };
}

function abandon({ checkout }) {
  const state = readState(checkout);
  if (!merging(checkout)) {
    if (state) rmSync(state.path, { force: true });
    throw new Refusal('nothing-to-abandon', 'no merge is in progress here', { head: git(checkout, ['rev-parse', 'HEAD']).out });
  }
  if (!state) throw new Refusal('nothing-to-abandon', 'the merge in progress is not one this script started: it is left as it is');
  git(checkout, ['merge', '--abort']);
  const head = git(checkout, ['rev-parse', 'HEAD']).out;
  const left = localChanges(checkout);
  if ((state && head !== state.before) || left.length > 0) {
    throw new Refusal('unclean', 'the abort did not restore the branch: inspect the checkout before anything else', { head, expected: state?.before ?? null, paths: left });
  }
  if (state) rmSync(state.path, { force: true });
  return { status: 'abandoned', head, base: state?.base ?? null, baseSha: state?.baseSha ?? null, paths: (state?.conflicts ?? []).map(({ path }) => path), conflicts: state?.conflicts ?? [] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values: options, positionals } = parseArgs({
      allowPositionals: true,
      options: { checkout: { type: 'string' }, snapshot: { type: 'string' }, remote: { type: 'string' } },
    });
    const [command] = positionals;
    const checkout = options.checkout;
    if (!checkout) throw new Error(USAGE);
    try {
      execFileSync('git', ['-C', checkout, 'rev-parse', '--is-inside-work-tree'], { stdio: 'ignore' });
    } catch {
      throw new Refusal('failed', `${checkout} is not a git checkout`);
    }
    let result;
    if (command === 'merge' && options.snapshot) result = merge({ checkout, snapshot: options.snapshot, remote: options.remote });
    else if (command === 'conclude') result = conclude({ checkout });
    else if (command === 'abandon') result = abandon({ checkout });
    else throw new Error(USAGE);
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    if (error instanceof Refusal) {
      console.log(JSON.stringify(error.result, null, 2));
      process.exitCode = 1;
    } else {
      console.error(error.message);
      process.exitCode = 2;
    }
  }
}
