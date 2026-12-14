#!/usr/bin/env node

// Binds each implementation target of a work item to its own base, branch and worktree, from the
// workspace bindings and the issue's `## Repository scope`. The home repo is never a target.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { parseScope } from './scope.mjs';

const USAGE = `usage:
  targets.mjs plan    --workspace <bindings> --scope <issue> --branch <name> [--repo <name> ...] [--base <repo>=<ref> ...]
  targets.mjs prepare --workspace <bindings> --scope <issue> --branch <name> [--repo <name> ...] [--base <repo>=<ref> ...]`;

/** Thrown for a refusal the caller reports as `blocked: <reason>`. */
class Blocked extends Error {
  constructor(reason, details = {}) {
    super(reason);
    this.details = details;
  }
}

/** Reads workspace bindings: the header's `Key: value` lines and one record per `## <name>` section. */
export function parseBindings(markdown) {
  const header = {};
  const repos = [];
  let current = null;
  for (const raw of markdown.replaceAll('\r\n', '\n').split('\n')) {
    const line = raw.trimEnd();
    const heading = /^##\s+(\S.*)$/.exec(line);
    if (heading) {
      current = { name: heading[1].trim(), commands: {} };
      repos.push(current);
      continue;
    }
    const command = /^-\s+([a-z-]+):\s+`(.+)`/.exec(line);
    if (current && command) {
      current.commands[command[1]] = command[2];
      continue;
    }
    const field = /^([A-Z][A-Za-z ]*):\s*(.*)$/.exec(line);
    if (!field) continue;
    const key = field[1].trim().toLowerCase().replace(/ (\w)/g, (_, c) => c.toUpperCase());
    if (key === 'commands') continue;
    (current ?? header)[key] = field[2].trim();
  }
  if (!header.workspace) throw new Error('bindings have no Workspace: line');
  for (const repo of repos) {
    if (!repo.role) throw new Error(`${repo.name}: no Role: line`);
  }
  return { header, repos };
}

/** The checkout path of a `Checkout:` line, dropping its `(<branch>)` and any `none (...)`. */
const checkoutPath = (line) => (line && !/^none\b/.test(line) ? line.replace(/\s+\([^()]*\)\s*$/, '') : null);

const SCOPE_ROLES = new Set(['target', 'dependency']);

/** Each repo whose recorded role differs between the issue's scope and the workspace bindings. */
function differences(scope, workspace) {
  const inScope = new Map(scope.repos.map((row) => [row.name, row.role]));
  const inWorkspace = new Map(workspace.repos.filter((repo) => repo.role !== 'home').map((repo) => [repo.name, repo.role]));
  const names = [...new Set([...inScope.keys(), ...inWorkspace.keys()])].sort();
  return names
    .map((repo) => ({ repo, scope: inScope.get(repo) ?? 'none', workspace: inWorkspace.get(repo) ?? 'none' }))
    .filter((row) => row.scope !== row.workspace && (SCOPE_ROLES.has(row.scope) || SCOPE_ROLES.has(row.workspace)));
}

export function plan({ workspace, scope, branch, repos: only = [], bases = {} }) {
  if (!scope) throw new Blocked('issue has no Repository scope');
  const changed = differences(scope, workspace);
  if (changed.length > 0) {
    throw new Blocked(`scope differs from the workspace: ${changed.map((row) => row.repo).join(', ')}`, { differences: changed });
  }
  const targets = workspace.repos.filter((repo) => repo.role === 'target');
  if (targets.length === 0) throw new Blocked('no implementation target: the home repo is not one');
  for (const repo of targets) {
    if (repo.available && !/^yes\b/.test(repo.available)) {
      const reason = /^no \((.*)\)$/.exec(repo.available)?.[1] ?? repo.available;
      throw new Blocked(`target ${repo.name} unavailable (${reason})`, { repo: repo.name });
    }
  }
  for (const name of only) {
    if (!targets.some((repo) => repo.name === name)) throw new Blocked(`${name} is not a target`, { repo: name });
  }
  const chosen = targets.filter((repo) => only.length === 0 || only.includes(repo.name));
  return { branch, targets: chosen.map((repo) => bind(repo, branch, bases[repo.name])) };
}

const gitIn = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function tryGit(cwd, ...args) {
  try {
    return gitIn(cwd, ...args);
  } catch {
    return null;
  }
}

/** The worktree that has `refs/heads/<branch>` checked out, if any. */
function worktreeOn(repoPath, branch) {
  const blocks = gitIn(repoPath, 'worktree', 'list', '--porcelain').split('\n\n');
  const found = blocks.find((block) => block.split('\n').includes(`branch refs/heads/${branch}`));
  return found ? /^worktree (.+)$/m.exec(found)[1] : null;
}

function dirtyFiles(path) {
  const status = execFileSync('git', ['-C', path, 'status', '--porcelain'], { encoding: 'utf8' });
  return status.split('\n').filter(Boolean).map((line) => line.slice(3));
}

/** One target's base, branch and worktree, read from disk without changing it. */
function bind(repo, branch, baseOverride) {
  const layout = repo.layout ?? 'plain';
  const path = repo.path ?? checkoutPath(repo.checkout);
  if (!path) throw new Blocked(`target ${repo.name} has no Path or Checkout`, { repo: repo.name });
  const base = baseOverride ?? repo.defaultBranch ?? tryGit(path, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD');
  if (!base) throw new Blocked(`target ${repo.name} has no Default branch: pass --base ${repo.name}=<ref>`, { repo: repo.name });
  const baseSha = tryGit(path, 'rev-parse', '--verify', '--quiet', `${base}^{commit}`);
  if (!baseSha) throw new Blocked(`target ${repo.name}: base ${base} does not resolve`, { repo: repo.name });
  // A bare-clone container keeps its worktrees inside; a plain clone gets a linked worktree beside it,
  // so the user's own checkout keeps its branch and any uncommitted work.
  const worktree = worktreeOn(path, branch) ?? (layout === 'bare-clone' ? join(path, branch) : `${path}.worktrees/${branch}`);
  if (tryGit(worktree, 'rev-parse', '--is-inside-work-tree') === 'true') {
    const dirty = dirtyFiles(worktree);
    if (dirty.length > 0) throw new Blocked(`target ${repo.name} has uncommitted changes: ${dirty.join(', ')}`, { repo: repo.name });
  }
  return { repo: repo.name, layout, base, baseSha, branch, worktree, path };
}

const branchExists = (path, branch) => tryGit(path, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`) !== null;

/** Creates or reuses each planned target's branch and worktree. */
export function prepare(planned) {
  for (const target of planned.targets) {
    const { path, branch, baseSha, worktree } = target;
    if (worktreeOn(path, branch)) continue;
    if (branchExists(path, branch)) gitIn(path, 'worktree', 'add', '--quiet', worktree, branch);
    else gitIn(path, 'worktree', 'add', '--quiet', '-b', branch, worktree, baseSha);
  }
  return planned;
}

const publicView = (planned) => ({ ...planned, targets: planned.targets.map(({ path, ...target }) => target) });

function parseBases(entries = []) {
  return Object.fromEntries(
    entries.map((entry) => {
      const match = /^([^=]+)=(.+)$/.exec(entry);
      if (!match) throw new Error(`--base "${entry}" is not <repo>=<ref>`);
      return [match[1], match[2]];
    }),
  );
}

function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      workspace: { type: 'string' },
      scope: { type: 'string' },
      branch: { type: 'string' },
      repo: { type: 'string', multiple: true },
      base: { type: 'string', multiple: true },
    },
  });
  const [command] = positionals;
  if (!['plan', 'prepare'].includes(command) || !options.workspace || !options.scope || !options.branch) {
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  try {
    const workspace = parseBindings(readFileSync(options.workspace, 'utf8'));
    const scope = parseScope(readFileSync(options.scope, 'utf8'));
    const planned = plan({ workspace, scope, branch: options.branch, repos: options.repo ?? [], bases: parseBases(options.base) });
    console.log(JSON.stringify(publicView(command === 'prepare' ? prepare(planned) : planned), null, 2));
  } catch (error) {
    if (error instanceof Blocked) {
      console.log(JSON.stringify({ blocked: error.message, ...error.details }, null, 2));
      process.exitCode = 1;
      return;
    }
    console.error(error.message);
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
