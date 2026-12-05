#!/usr/bin/env node

// Reports every git repo under a directory that holds a team's repos, as JSON on stdout. Read-only:
// it never writes a file. Dependency-free on purpose, since it runs inside the consumer's tree.
// This file is identical in both setup-factory-repo/scripts/ and clone-code-repos/scripts/ --
// see test/skills/factory-repo-contract.spec.js, which fails if the two copies drift apart.
//
// Usage: node inventory.mjs [root]   (defaults to the current directory)

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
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

function describeRepo(dir, run) {
  const bare = isBareContainer(dir);
  const remote = run('git', ['remote', 'get-url', 'origin'], dir);
  const parsed = parseRemote(remote);
  return {
    path: toPosix(dir),
    name: parsed?.name ?? basename(dir),
    owner: parsed?.owner ?? null,
    remote: remote ?? null,
    visibility: 'unknown',
    lastCommitDate: run('git', ['log', '-1', '--format=%cI'], dir),
    layout: bare ? 'bare-clone' : 'plain',
    worktrees: bare ? worktreeNames(dir, run) : null,
  };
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
  process.stdout.write(`${JSON.stringify(scanRepos(process.argv[2] ?? process.cwd()), null, 2)}\n`);
}
