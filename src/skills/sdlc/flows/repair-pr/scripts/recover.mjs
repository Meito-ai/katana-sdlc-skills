#!/usr/bin/env node

// Recovery after a PR's head moved under a run: `inspect` reads what changed between the head the run
// expected and the head the host now holds, and where the local checkout stands against it; `align` brings
// that checkout to the new head only when nothing is lost. A checkout behind the new head fast-forwards. One
// whose only extra commits are the run's own recorded repair keeps them under
// `refs/katana/preserved/<branch>/<sha>` and moves to the new head: the saved patch is set aside, never
// replayed. Anything else (local changes, someone else's unpushed commits, a new head that dropped the
// verified commit) is left exactly as it is, with what was found. Nothing here pushes or rewrites the remote.
//
// Every command prints one JSON object. Exit 0: `inspected`, `at-head`, `fast-forwarded` or `aligned`.
// Exit 1: a refusal (`unavailable`, `wrong-branch`, `merge-in-progress`, `dirty`, `diverged`, `unpushed`,
// `failed`). Exit 2: a usage error.

import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `usage:
  recover.mjs inspect --checkout <dir> --branch <head branch> --base <base branch> --to <sha> [--from <sha>] [--remote <name>]
  recover.mjs align --checkout <dir> --branch <head branch> --to <sha> [--from <sha>] [--local <sha>] [--remote <name>]`;

const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** Where `align` keeps the run's own repair commit `sha` of `branch`; the handoff names the same ref. */
export const preservedRef = (branch, sha) => `refs/katana/preserved/${branch}/${sha.slice(0, 12)}`;

class Refusal extends Error {
  constructor(status, reason, extra = {}) {
    super(reason);
    this.result = { status, reason, ...extra };
  }
}

function git(cwd, args, { allowFail = false } = {}) {
  const result = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error) throw new Refusal('failed', `git ${args.join(' ')} failed: ${result.error.code ?? result.error.message}`);
  if (result.status !== 0 && !allowFail) {
    throw new Refusal('failed', `git ${args.join(' ')} failed: ${(result.stderr || result.stdout).trim().split('\n')[0]}`);
  }
  return { ok: result.status === 0, raw: result.stdout ?? '', out: (result.stdout ?? '').trim(), err: (result.stderr ?? '').trim() };
}

const has = (cwd, sha) => git(cwd, ['cat-file', '-e', `${sha}^{commit}`], { allowFail: true }).ok;
const isAncestor = (cwd, older, newer) => git(cwd, ['merge-base', '--is-ancestor', older, newer], { allowFail: true }).ok;
const revList = (cwd, range) => git(cwd, ['rev-list', '--reverse', range]).out.split('\n').filter(Boolean);

/** Each changed path in full: `-z` output, untrimmed, since a blank index column starts an entry with a space. */
function dirtyPaths(cwd) {
  const entries = git(cwd, ['status', '--porcelain', '-z', '--untracked-files=all']).raw.split('\0').filter(Boolean);
  const paths = [];
  for (let index = 0; index < entries.length; index += 1) {
    paths.push(entries[index].slice(3));
    // A rename or copy, staged or seen only in the work tree, is followed by the path it came from.
    if (/[RC]/.test(entries[index].slice(0, 2))) index += 1;
  }
  return paths;
}

/** Fetches the PR branch (and base) so the new head is readable; a head the remote does not hold is a refusal. */
function fetchHead(checkout, { remote, branch, base, to }) {
  if (git(checkout, ['rev-parse', '--git-dir'], { allowFail: true }).ok === false) {
    throw new Refusal('unavailable', `${checkout} is not a git checkout`, { need: 'a local checkout of the PR\'s repository', restore: 'clone the repository or name its checkout' });
  }
  // Remote-tracking refs only: nothing local moves.
  const fetched = git(checkout, ['fetch', '--quiet', remote, ...[branch, base].filter(Boolean)], { allowFail: true });
  if (!has(checkout, to)) git(checkout, ['fetch', '--quiet', remote, to], { allowFail: true });
  if (!has(checkout, to)) {
    throw new Refusal('unavailable', `the new head ${to} cannot be read from ${remote}${fetched.ok ? '' : `: ${fetched.err.split('\n')[0]}`}`, {
      need: `read access to ${remote} and its branch ${branch}`,
      restore: 'restore access to the repository (or the fork the PR comes from), then run the command again',
    });
  }
}

/** How `head` stands against `to`: at it, behind it (a fast-forward), ahead of it, or diverged. */
function relation(cwd, head, to) {
  if (head === to) return 'at';
  if (isAncestor(cwd, head, to)) return 'behind';
  if (isAncestor(cwd, to, head)) return 'ahead';
  return 'diverged';
}

function commitsIn(cwd, range) {
  const out = git(cwd, ['log', '--reverse', '--format=%H%x1f%an%x1f%s', range]).out;
  return out.split('\n').filter(Boolean).map((line) => {
    const [sha, author, subject] = line.split('\x1f');
    return { sha, author, subject };
  });
}

function inspect({ checkout, branch, base, from, to, remote }) {
  fetchHead(checkout, { remote, branch, base, to });
  const known = from && has(checkout, from);
  let ancestry = 'unknown';
  if (known) {
    if (from === to) ancestry = 'same';
    else if (isAncestor(checkout, from, to)) ancestry = 'descendant';
    else if (isAncestor(checkout, to, from)) ancestry = 'behind';
    else ancestry = 'diverged';
  }
  const start = known ? from : (base && git(checkout, ['rev-parse', '-q', '--verify', `${remote}/${base}`], { allowFail: true }).out) || null;
  const commits = start ? commitsIn(checkout, `${start}..${to}`) : [];
  const dropped = known ? revList(checkout, `${to}..${from}`) : [];
  const files = start ? git(checkout, ['diff', '--name-only', start, to]).out.split('\n').filter(Boolean) : [];
  const head = git(checkout, ['rev-parse', 'HEAD']).out;
  const onBranch = git(checkout, ['symbolic-ref', '--short', 'HEAD'], { allowFail: true }).out || null;
  return {
    status: 'inspected',
    from: from ?? null,
    to,
    ancestry,
    ...(from && !known ? { note: `the verified commit ${from} is not in this clone, so the changes since it cannot be read` } : {}),
    commits,
    dropped,
    files,
    checkout: {
      path: checkout,
      branch: onBranch,
      clean: dirtyPaths(checkout).length === 0,
      head,
      relation: relation(checkout, head, to),
      extra: revList(checkout, `${to}..${head}`),
    },
  };
}

function align({ checkout, branch, from, to, local, remote }) {
  fetchHead(checkout, { remote, branch, to });
  const current = git(checkout, ['symbolic-ref', '--short', 'HEAD'], { allowFail: true });
  if (!current.ok || current.out !== branch) throw new Refusal('wrong-branch', `${checkout} is not on ${branch}`, { branch: current.out || null });
  if (git(checkout, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { allowFail: true }).ok) {
    throw new Refusal('merge-in-progress', 'a merge is in progress in the checkout: it is left to whoever started it');
  }
  const dirty = dirtyPaths(checkout);
  if (dirty.length > 0) throw new Refusal('dirty', 'the checkout has local changes: it is left untouched', { paths: dirty });
  const head = git(checkout, ['rev-parse', 'HEAD']).out;
  if (head === to) return { status: 'at-head', head };
  if (isAncestor(checkout, head, to)) {
    git(checkout, ['merge', '--ff-only', '--quiet', to]);
    return { status: 'fast-forwarded', from: head, head: to };
  }
  if (from && !(has(checkout, from) && isAncestor(checkout, from, to))) {
    throw new Refusal('diverged', `the new head ${to} does not build on ${from}: its history was rewritten, so the checkout is left untouched`, {
      head, dropped: has(checkout, from) ? revList(checkout, `${to}..${from}`) : [],
    });
  }
  const extra = revList(checkout, `${to}..${head}`);
  const ours = local && head === local && from && isAncestor(checkout, from, local)
    ? new Set(revList(checkout, `${from}..${local}`))
    : null;
  if (!ours || !extra.every((sha) => ours.has(sha))) {
    throw new Refusal('unpushed', 'the checkout holds commits that are neither on the new head nor the run\'s recorded repair: it is left untouched', { head, extra });
  }
  const ref = preservedRef(branch, local);
  git(checkout, ['update-ref', ref, local]);
  // The branch moves to the new head; the saved repair stays reachable at `ref` and is never replayed.
  git(checkout, ['reset', '--keep', '--quiet', to]);
  return { status: 'aligned', from: head, head: to, preserved: { ref, head: local } };
}

function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      checkout: { type: 'string' }, branch: { type: 'string' }, base: { type: 'string' }, from: { type: 'string' },
      to: { type: 'string' }, local: { type: 'string' }, remote: { type: 'string' },
    },
  });
  const [command] = positionals;
  const given = {
    checkout: options.checkout, branch: options.branch, base: options.base, from: options.from, to: options.to,
    local: options.local, remote: options.remote ?? 'origin',
  };
  if (!given.checkout || !given.branch || !FULL_SHA.test(given.to ?? '')) throw new Error(USAGE);
  for (const key of ['from', 'local']) {
    if (given[key] != null && !FULL_SHA.test(given[key])) throw new Error(`--${key} ${given[key]} is not a full commit SHA\n${USAGE}`);
  }
  if (command === 'inspect') return inspect(given);
  if (command === 'align') return align(given);
  throw new Error(USAGE);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(main(), null, 2));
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
