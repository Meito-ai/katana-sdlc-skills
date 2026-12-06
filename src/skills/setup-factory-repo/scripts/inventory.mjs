#!/usr/bin/env node

// Reports every git repo in a team's folder, as JSON on stdout, each remote written back to its real
// host. Read-only: it never writes a file. Dependency-free on purpose, since it runs inside the consumer's tree.
// This file is identical in both setup-factory-repo/scripts/ and clone-code-repos/scripts/ --
// see test/skills/factory-repo-contract.spec.js, which fails if the two copies drift apart.
//
// Usage: node inventory.mjs [dir]   (defaults to the current directory)
// Scans the team folder found from <dir> (see teamFolder) and prints { teamFolder, repos }.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

// Directories never worth descending into: dependencies, build output, VCS and agent tooling.
const SKIP_DIRS = new Set([
  '.agents',
  '.bare',
  '.claude',
  '.git',
  '.next',
  '.nx',
  '.turbo',
  '.venv',
  'apm_modules',
  'build',
  'coverage',
  'dist',
  'node_modules',
  'out',
  'sdks',
  'target',
  'vendor',
  'venv',
]);
const MAX_DEPTH = 6;

function defaultRun(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', timeout: 15000 });
  if (result.error || result.status !== 0) return null;
  return result.stdout.trim();
}

function readText(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

function toPosix(path) {
  return path.split(sep).join('/');
}

function subdirectories(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIP_DIRS.has(entry.name))
      .map((entry) => join(dir, entry.name));
  } catch {
    return [];
  }
}

function isGitRoot(dir) {
  return existsSync(join(dir, '.git'));
}

// A bare-clone container: its `.git` is a FILE (not a directory) pointing at a sibling `.bare/`.
function isBareContainer(dir) {
  const gitPath = join(dir, '.git');
  if (!existsSync(gitPath) || statSync(gitPath).isDirectory()) return false;
  const content = readText(gitPath) ?? '';
  const target = content.match(/^gitdir:\s*(.+?)\s*$/m)?.[1];
  return target !== undefined && basename(target) === '.bare';
}

function worktreeNames(dir, run) {
  const list = run('git', ['worktree', 'list'], dir) ?? '';
  return list
    .split('\n')
    .filter((line) => line && !/\(bare\)\s*$/.test(line))
    .map((line) => basename(line.split(/\s+/)[0]))
    .sort();
}

/** Parses an `owner/name` pair out of a git remote URL, `.git` suffix and all. Null when it can't. */
export function parseRemote(url) {
  if (!url) return null;
  const stripped = url.trim().replace(/\.git$/, '');
  const match = stripped.match(/[:/]([^/:]+)\/([^/]+)$/);
  if (!match) return null;
  return { owner: match[1], name: match[2] };
}

/** The `url.<base>.insteadOf <original>` rules git applies in `dir`, as `{ base, original }` pairs. */
function insteadOfRules(dir, run) {
  const lines = run('git', ['config', '--get-regexp', '^url\\..*\\.insteadof$'], dir) ?? '';
  return lines
    .split('\n')
    .map((line) => line.match(/^url\.(.+)\.insteadof\s+(.+)$/i))
    .filter(Boolean)
    .map(([, base, original]) => ({ base, original: original.trim() }));
}

/**
 * True when an `insteadOf` original names a host: `scheme://...`, or scp-like `user@host:` or
 * `host.tld:`. A shorthand such as `gh:` names none, so reversing into it would make a URL that
 * works only where that rule is configured.
 */
function namesHost(original) {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(original) || /^(?:[^@:/]+@[^:/]+|[^@:/]*\.[^@:/]*):/.test(original);
}

/**
 * Undoes the user's `insteadOf` rewrites: the longest rule base the URL starts with is replaced by
 * its original, preferring a `git@github.com:` original when several map to the same base. Rules
 * whose original names no host are left out.
 */
export function canonicalRemote(url, rules) {
  if (!url) return null;
  const matching = rules.filter((rule) => url.startsWith(rule.base) && namesHost(rule.original));
  if (matching.length === 0) return url;
  const longest = Math.max(...matching.map((rule) => rule.base.length));
  const candidates = matching.filter((rule) => rule.base.length === longest);
  const chosen = candidates.find((rule) => rule.original.startsWith('git@github.com:')) ?? candidates[0];
  return chosen.original + url.slice(chosen.base.length);
}

// Hosts that resolve as written, so a remote on one is never an alias.
const PUBLIC_GIT_HOSTS = new Set(['github.com', 'gitlab.com', 'bitbucket.org', 'codeberg.org', 'ssh.dev.azure.com']);

/** The host of an SSH remote (`[user@]host:path` or `ssh://[user@]host[:port]/path`); null for any other. */
function sshHost(url) {
  const ssh = url.match(/^ssh:\/\/(?:[^@/]+@)?([^:/]+)/);
  if (ssh) return ssh[1];
  if (url.includes('://')) return null;
  return url.match(/^(?:[^@:/]+@)?([^:/]+):/)?.[1] ?? null;
}

/**
 * True when an SSH remote's host is a name only the user's ~/.ssh/config gives meaning to: `ssh -G`
 * resolves it to a different hostname, or cannot say. Such a URL works on this machine alone.
 */
function isUnresolvedAlias(url, run) {
  const host = url ? sshHost(url) : null;
  if (!host || PUBLIC_GIT_HOSTS.has(host.toLowerCase())) return false;
  const resolved = (run('ssh', ['-G', host], process.cwd()) ?? '').match(/^hostname\s+(\S+)/m)?.[1];
  return resolved?.toLowerCase() !== host.toLowerCase();
}

function describeRepo(dir, run) {
  const bare = isBareContainer(dir);
  const rawRemote = run('git', ['remote', 'get-url', 'origin'], dir);
  const remote = canonicalRemote(rawRemote, insteadOfRules(dir, run));
  const parsed = parseRemote(remote);
  return {
    path: toPosix(dir),
    name: parsed?.name ?? basename(dir),
    owner: parsed?.owner ?? null,
    remote: remote ?? null,
    rawRemote: rawRemote ?? null,
    unresolvedAlias: isUnresolvedAlias(remote, run),
    visibility: 'unknown',
    lastCommitDate: run('git', ['log', '-1', '--format=%cI'], dir),
    layout: bare ? 'bare-clone' : 'plain',
    worktrees: bare ? worktreeNames(dir, run) : null,
  };
}

/**
 * The folder holding a team's repos, found from `startDir`: a plain clone's parent, or, from a
 * bare-clone container or any of its worktrees, the container's parent. A `startDir` that is no
 * repo root (no `.git` of its own) is the team folder itself, as on a first run: a repo's
 * subdirectory is never walked up from, since a team folder may sit inside an unrelated repo.
 */
export function teamFolder(startDir, { run = defaultRun } = {}) {
  const start = realpathSync(resolve(startDir));
  if (!existsSync(join(start, '.git'))) return start;
  const commonDir = run('git', ['rev-parse', '--git-common-dir'], start);
  if (!commonDir) return start;
  // `<container>/.bare` in the bare-clone layout, `<repo>/.git` in a plain clone: either way the repo
  // is the common dir's parent, and the team folder is the repo's parent.
  return dirname(dirname(realpathSync(resolve(start, commonDir))));
}

export function scanRepos(rootDir, { run = defaultRun } = {}) {
  const root = resolve(rootDir);
  const results = [];
  const stack = [[root, 0]];
  while (stack.length > 0) {
    const [dir, depth] = stack.pop();
    if (dir !== root && isGitRoot(dir)) {
      results.push(describeRepo(dir, run));
      continue;
    }
    if (depth < MAX_DEPTH) for (const child of subdirectories(dir)) stack.push([child, depth + 1]);
  }
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const folder = teamFolder(process.argv[2] ?? process.cwd());
  process.stdout.write(`${JSON.stringify({ teamFolder: toPosix(folder), repos: scanRepos(folder) }, null, 2)}\n`);
}
