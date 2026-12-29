#!/usr/bin/env node

// Reports every git repo in a team's folder, as JSON on stdout, each remote written back to its real
// host. Read-only: it never writes a file. Dependency-free on purpose, since it runs inside the consumer's tree.
// This file is identical in every skill that ships scripts/inventory.mjs (setup-factory-repo,
// clone-code-repos, setup-katana-skills, resolve-workspace) -- test/skills/copies-and-licenses.spec.js
// fails if the copies drift apart.
//
// Usage: node inventory.mjs [dir]   (defaults to the current directory)
// Scans the team folder found from <dir> (see teamFolder) and prints { teamFolder, home, repos }: home is
// the registry of <dir> (see homeRegistry), or, from the team folder, of the one repo carrying the
// factory-repo marker; null when there is none.

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, delimiter, dirname, isAbsolute, join, resolve, sep } from 'node:path';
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

/** What to start for `name`. Windows tries the current folder before PATH, where a repository could ship a git.exe of its own. */
function program(name) {
  if (process.platform !== 'win32') return name;
  const folders = (process.env.PATH ?? '').split(delimiter).map((folder) => folder.replaceAll('"', '')).filter(isAbsolute);
  const found = folders.map((folder) => join(folder, `${name}.exe`)).find((path) => existsSync(path));
  return found ?? join(process.execPath, name); // nothing is below a file, so starting it fails as not found
}

function defaultRun(command, args, cwd) {
  const result = spawnSync(program(command), args, { cwd, encoding: 'utf8', timeout: 15000 });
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

// The native call also settles letter case and Windows short names, which git and the shell may spell differently.
const realPath = realpathSync.native;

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

/** Each worktree's directory name, or its whole path where two share a name. */
function worktreeNames(dir, run) {
  const paths = worktreeEntries(dir, run).map(({ path }) => path);
  const names = paths.map((path) => basename(path));
  return names.map((name, index) => (names.indexOf(name) === names.lastIndexOf(name) ? name : paths[index])).sort();
}

/** A local path (`/srv/x.git`, `../x.git`, `C:\x.git`, `\\server\share\x.git`, `file://...`), never an SSH host. */
function isLocalRemote(url) {
  return /^(?:[/\\.~]|file:)/.test(url) || /^[A-Za-z]:[\\/]/.test(url);
}

/** A Windows path (drive letter or UNC) with forward slashes, so both spellings compare equal; anything else unchanged. */
function withSlashes(url) {
  return /^(?:[A-Za-z]:|\\\\)/.test(url) ? url.replaceAll('\\', '/') : url;
}

/** Parses an `owner/name` pair out of a git remote URL, `.git` suffix and all. Null when it can't. */
export function parseRemote(url) {
  if (!url) return null;
  const stripped = withSlashes(url.trim()).replace(/\.git$/, '');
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
  if (isLocalRemote(url)) return null;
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

/** Why a folder with a `.git` has no facts: git refuses it (ownership, permissions, a broken link). Absent otherwise. */
const unreadable = (dir) => `git cannot read this repository; \`git -C "${toPosix(dir)}" status\` says why`;

function describeRepo(dir, run) {
  const bare = isBareContainer(dir);
  const readable = run('git', ['rev-parse', '--git-dir'], dir) !== null;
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
    factoryRepo: managedBlock(repoReader(dir, run).read('AGENTS.md')) !== null,
    ...(readable ? {} : { error: unreadable(dir) }),
  };
}

/**
 * The folder holding a team's repos, found from `startDir`: a plain clone's parent, or, from a
 * bare-clone container or any of its worktrees, the container's parent. A `startDir` that is no
 * repo root (no `.git` of its own) is the team folder itself, as on a first run: a repo's
 * subdirectory is never walked up from, since a team folder may sit inside an unrelated repo.
 */
export function teamFolder(startDir, { run = defaultRun } = {}) {
  const start = realPath(resolve(startDir));
  if (!existsSync(join(start, '.git'))) return start;
  const commonDir = run('git', ['rev-parse', '--git-common-dir'], start);
  if (!commonDir) return start;
  // `<container>/.bare` in the bare-clone layout, `<repo>/.git` in a plain clone: either way the repo
  // is the common dir's parent, and the team folder is the repo's parent.
  return dirname(dirname(realPath(resolve(start, commonDir))));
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

const MARKER_START = '<!-- factory-repo:start -->';
const MARKER_END = '<!-- factory-repo:end -->';

// `<name> (<what>): ../<dir>. Clone from <remote> if missing.`, as setup-factory-repo writes it. A name,
// directory or local remote may have spaces and dots; the directory ends at the first dot before a space or the end.
const POINTER = /^\s*(?:[-*]\s+)?`?([^\s(`](?:[^(`]*[^\s(`])?)`?\s*\(([^)]*)\):\s*`?\.\.\/([^`]+?)`?\.(?=\s|$)(?:\s+Clone from\s+(.+?)\s+if missing\.)?/;

/** Lines of `markdown` outside fenced code blocks. */
function linesOutsideFences(markdown) {
  const out = [];
  let inFence = false;
  for (const line of markdown.replaceAll('\r\n', '\n').split('\n')) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    else if (!inFence) out.push(line);
  }
  return out;
}

/** Lines under every `## Other Repos` heading of `markdown`, up to the next `##` heading. */
function otherReposLines(markdown) {
  const out = [];
  let inside = false;
  for (const line of linesOutsideFences(markdown)) {
    if (/^##\s+/.test(line)) inside = /^##\s+Other Repos\s*$/i.test(line);
    else if (inside) out.push(line);
  }
  return out;
}

/** The managed block of an `AGENTS.md` text, or null when it has no marker. */
function managedBlock(agents) {
  const start = agents?.indexOf(MARKER_START) ?? -1;
  if (start === -1) return null;
  const end = agents.indexOf(MARKER_END, start);
  return agents.slice(start, end === -1 ? undefined : end);
}

/**
 * Reads files of the repo rooted at `dir` (a `.git` of its own): from the working tree when `dir` has
 * one, else, in a bare-clone container, at the container's HEAD.
 */
function repoReader(dir, run) {
  const top = run('git', ['rev-parse', '--show-toplevel'], dir);
  if (top) return { worktree: toPosix(realPath(top)), read: (file) => readText(join(top, file)) };
  return { worktree: null, read: (file) => run('git', ['show', `HEAD:${file}`], dir) };
}

/** Pointer lines of a managed block and of the area files it links, each with the file it came from. */
function recordedPointers(block, read) {
  const found = otherReposLines(block).map((line) => ({ line, source: 'AGENTS.md' }));
  for (const { line } of found.slice()) {
    for (const [, target] of line.matchAll(/\[[^\]]*\]\(([^)\s#]+\.md)\)/g)) {
      const area = read(target);
      if (area) found.push(...otherReposLines(area).map((areaLine) => ({ line: areaLine, source: target })));
    }
  }
  return found
    .map(({ line, source }) => ({ match: POINTER.exec(line), line, source }))
    .filter(({ match }) => match)
    .map(({ match: [, name, what, dir, remote], line, source }) => ({
      name,
      what,
      dir,
      remote: remote ?? null,
      bareHint: /\bBare-clone layout\./.test(line),
      staleHint: /\bLikely stale\./.test(line),
      source,
    }));
}

/** True when two remotes name the same repository; null when either is unknown. */
function sameRepository(a, b) {
  if (!a || !b) return null;
  if (isLocalRemote(a) || isLocalRemote(b)) {
    // A local path names no owner, only a repository.
    const repoName = (url) => basename(withSlashes(url.trim()).replace(/\/+$/, '')).replace(/\.git$/, '').toLowerCase();
    return repoName(a) === repoName(b);
  }
  const [left, right] = [parseRemote(a), parseRemote(b)];
  if (!left || !right) return a.trim() === b.trim();
  return left.owner.toLowerCase() === right.owner.toLowerCase() && left.name.toLowerCase() === right.name.toLowerCase();
}

/** Every worktree on disk of the repo at `dir` with its branch (null when detached), the bare entry left out. */
function worktreeEntries(dir, run) {
  const porcelain = run('git', ['worktree', 'list', '--porcelain'], dir) ?? '';
  return porcelain
    .split(/\r?\n\r?\n/)
    .map((entry) => ({
      path: entry.match(/^worktree (.+?)\r?$/m)?.[1],
      branch: entry.match(/^branch refs\/heads\/(.+?)\r?$/m)?.[1] ?? null,
      bare: /^bare\r?$/m.test(entry),
    }))
    // git lists a worktree whose folder was deleted until it is pruned.
    .filter(({ path, bare }) => path && !bare && existsSync(path))
    .map(({ path, branch }) => ({ path: toPosix(realPath(path)), branch }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Where a pointer's repo is on disk: its layout, its default branch (`origin/<name>`, else a bare
 * container's own HEAD), the checkout to read it at (the worktree on the default branch, in a
 * container or a plain clone alike, else null), a plain clone's current `branch`, and whether its
 * remote is the one the pointer names. A plain clone whose default branch is unknown is read as it is.
 */
function pointerOnDisk(pointer, team, repos, run) {
  const path = join(team, pointer.dir);
  const base = { path: toPosix(path), exists: false, layout: null, worktrees: null, defaultBranch: null, checkout: null, branch: null, foundRemote: null, remoteMatches: null, foundAt: null };
  if (!existsSync(join(path, '.git')) || !run('git', ['rev-parse', '--git-common-dir'], path)) {
    const found = repos.find((repo) => sameRepository(repo.remote, pointer.remote) && resolve(repo.path) !== path);
    const taken = existsSync(join(path, '.git')) ? { error: unreadable(path) } : {};
    return { ...base, foundAt: found ? toPosix(realPath(found.path)) : null, ...taken };
  }
  const bare = isBareContainer(path);
  const defaultBranch =
    run('git', ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], path) ??
    (bare ? run('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], path) : null);
  const worktrees = bare ? worktreeEntries(path, run) : null;
  const defaultName = defaultBranch?.replace(/^origin\//, '');
  const branch = bare ? null : run('git', ['branch', '--show-current'], path) || null;
  const checkout = bare
    ? (worktrees.find((worktree) => worktree.branch === defaultName) ?? null)
    : !defaultName || branch === defaultName
      ? { path: toPosix(realPath(path)), branch }
      : null;
  const foundRemote = canonicalRemote(run('git', ['remote', 'get-url', 'origin'], path), insteadOfRules(path, run)) ?? null;
  return {
    ...base,
    path: toPosix(realPath(path)),
    exists: true,
    layout: bare ? 'bare-clone' : 'plain',
    worktrees,
    defaultBranch,
    checkout,
    branch,
    foundRemote,
    remoteMatches: sameRepository(foundRemote, pointer.remote),
  };
}

/**
 * The home a workspace is resolved from, starting at `dir`: a plain clone, a bare-clone container or
 * any of its worktrees. `workspace` is `factory` when its `AGENTS.md` carries the managed marker, else
 * `single`; the directory name is never read. Null when `dir` is no repo root. Pointer paths resolve
 * against the home's own folder, so the team folder; `repos` (from scanRepos) lets a missing repo be
 * found elsewhere by its remote.
 */
export function homeRegistry(dir, { run = defaultRun, repos = [] } = {}) {
  const start = resolve(dir);
  if (!existsSync(join(start, '.git'))) return null;
  const commonDir = run('git', ['rev-parse', '--git-common-dir'], start);
  if (!commonDir) return null;
  const path = dirname(realPath(resolve(start, commonDir)));
  const { worktree, read } = repoReader(start, run);
  const block = managedBlock(read('AGENTS.md'));
  const remote = canonicalRemote(run('git', ['remote', 'get-url', 'origin'], path), insteadOfRules(path, run));
  return {
    path: toPosix(path),
    worktree,
    layout: isBareContainer(path) ? 'bare-clone' : 'plain',
    name: parseRemote(remote)?.name ?? basename(path),
    remote: remote ?? null,
    workspace: block === null ? 'single' : 'factory',
    pointers: block === null ? [] : recordedPointers(block, read).map((pointer) => ({ ...pointer, ...pointerOnDisk(pointer, dirname(path), repos, run) })),
  };
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  if (defaultRun('git', ['--version'], process.cwd()) === null) {
    process.stderr.write('git is not on PATH. Install it, or open a new terminal, then run this again.\n');
    process.exit(1);
  }
  const start = process.argv[2] ?? process.cwd();
  if (existsSync(join(resolve(start), '.git')) && defaultRun('git', ['rev-parse', '--git-dir'], resolve(start)) === null) {
    process.stderr.write(`${resolve(start)}: ${unreadable(resolve(start))}.\n`);
    process.exit(1);
  }
  const folder = teamFolder(start);
  const repos = scanRepos(folder);
  // Started from the team folder itself, the home is the one repo carrying the marker, if exactly one does.
  const marked = repos.filter((repo) => repo.factoryRepo);
  const homeDir = existsSync(join(resolve(start), '.git')) ? start : marked.length === 1 ? marked[0].path : null;
  const home = homeDir === null ? null : homeRegistry(homeDir, { repos });
  process.stdout.write(`${JSON.stringify({ teamFolder: toPosix(folder), home, repos }, null, 2)}\n`);
}
