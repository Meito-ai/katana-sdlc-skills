#!/usr/bin/env node

// Registers a worktree in the container's VS Code workspace file and removes a worktree after showing
// what would be lost. Also holds the git and filesystem helpers its sibling scripts import.
// Dependency-free: it runs inside the consumer's tree, on Windows, macOS and Linux.
// This file is identical in bare-clone-workflow and branch-shutdown, which install independently --
// test/skills/copies-and-licenses.spec.js fails if the copies drift apart.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `Usage:
  worktree.mjs register <dir> [--workspace <file>]
  worktree.mjs remove <dir> [--confirm <code>] [--workspace <file>]

  register   Add an existing worktree to the container's .code-workspace file
  remove     Remove a worktree and its workspace entry; the branch stays. Files that exist nowhere
             else are listed first, and nothing is removed until their <code> is passed back`;

/** A refusal or failure the operator must act on: its message is the whole report. */
export class Stop extends Error {}

/** Runs git in `cwd` and returns { status, out }. Any exit status not in `allow` stops the operation. */
export function git(cwd, args, { allow = [], show = false } = {}) {
  const env = { ...process.env };
  // Set by git around hooks; they would point every call at another repository.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX']) delete env[name];
  const result = spawnSync('git', ['-c', 'core.quotePath=false', ...args], {
    cwd,
    env,
    encoding: 'utf8',
    maxBuffer: 2 ** 30,
    stdio: ['inherit', 'pipe', show ? 'inherit' : 'pipe'],
  });
  if (result.error?.code === 'ENOENT') throw new Stop(existsSync(cwd) ? 'git is not on PATH.' : `${cwd} does not exist.`);
  if (result.error) throw result.error;
  if (result.status !== 0 && !allow.includes(result.status)) {
    throw new Stop(`git ${args.join(' ')} failed (${result.status ?? result.signal}).\n${(result.stderr ?? '').trim()}`);
  }
  return { status: result.status, out: result.stdout };
}

/** The path as the filesystem spells it: links, letter case and Windows short names resolved. */
export function real(path) {
  const full = resolve(path);
  try {
    return realpathSync.native(full);
  } catch {
    return dirname(full) === full ? full : join(real(dirname(full)), basename(full));
  }
}

export const samePath = (a, b) => real(a) === real(b);

/** True when `path` is `dir` or sits below it. */
export function isInside(dir, path) {
  const rel = relative(dir, path);
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

export const toPosix = (path) => path.split(sep).join('/');

/** True when something, a dangling link included, is at `path`. */
export const present = (path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

/** Renames, retrying briefly on Windows, where an indexer or virus scanner can hold a file for a moment. */
export function move(from, to) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (process.platform !== 'win32' || attempt === 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
}

/** Replaces a file's content in one step, so an interruption leaves the old text or the new, never half. */
export function writeWhole(file, text) {
  writeFileSync(`${file}.tmp`, text);
  move(`${file}.tmp`, file);
}

/** Every worktree git has registered, the bare entry included, from its machine-readable listing. */
export function worktrees(dir) {
  return git(dir, ['worktree', 'list', '--porcelain'])
    .out.split(/\r?\n\r?\n/)
    .filter((entry) => entry.trim())
    .map((entry) => ({
      path: entry.match(/^worktree (.+?)\r?$/m)[1],
      branch: entry.match(/^branch refs\/heads\/(.+?)\r?$/m)?.[1] ?? null,
      bare: /^bare\r?$/m.test(entry),
      locked: entry.match(/^locked ?(.*?)\r?$/m)?.[1] ?? null,
    }));
}

/** The folder holding the git database (a bare-clone container or a plain clone's root). */
export function layout(dir) {
  const common = git(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']).out.trim();
  return { container: real(dirname(common)), bare: basename(common) === '.bare' };
}

/** Lines of a text, without the empty ones. */
export const lines = (text) => text.split(/\r?\n/).filter(Boolean);

// --- workspace file ---

/** The one `.code-workspace` file of `container`, `chosen` if given, or null when there is none. */
function workspaceFile(container, chosen) {
  if (chosen) {
    if (!existsSync(chosen)) throw new Stop(`${chosen} does not exist.`);
    return resolve(chosen);
  }
  const files = readdirSync(container).filter((name) => name.endsWith('.code-workspace'));
  if (files.length > 1) throw new Stop(`Several workspace files in ${container}: ${files.join(', ')}.\nAsk which one to edit and pass it as --workspace <file>.`);
  return files.length === 1 ? join(container, files[0]) : null;
}

/** Parses a workspace file, comments and trailing commas allowed; `plain` is false when it has any. */
function readWorkspace(file) {
  const text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const drop = (source, junk) => source.replace(new RegExp(`"(?:\\\\.|[^"\\\\])*"|${junk}`, 'g'), (match) => (match[0] === '"' ? match : ''));
  const stripped = drop(drop(text, '//[^\\n]*|/\\*[\\s\\S]*?\\*/'), ',(?=\\s*[}\\]])');
  let data;
  try {
    data = JSON.parse(stripped);
  } catch (error) {
    throw new Stop(`${file} cannot be parsed (${error.message}). Fix it, then run this again.`);
  }
  if (!Array.isArray(data?.folders ?? [])) throw new Stop(`${file}: "folders" is not a list. Fix it, then run this again.`);
  return { data, text, plain: stripped === text };
}

function editWorkspace(file, { data, text, plain }, folders, handEdit) {
  if (!plain) throw new Stop(`${file} has comments or trailing commas that a rewrite would lose. By hand, ${handEdit}`);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const indent = text.match(/\n([ \t]+)\S/)?.[1] ?? 2;
  writeWhole(file, `${JSON.stringify({ ...data, folders }, null, indent)}\n`.replaceAll('\n', eol));
}

const pointsAt = (file, folder, path) => typeof folder?.path === 'string' && samePath(resolve(dirname(file), folder.path), path);

/** Creates `<container-name>.code-workspace` listing one worktree; returns its path and text. */
export function createWorkspace(container, name) {
  const file = join(container, `${basename(container)}.code-workspace`);
  const text = `${JSON.stringify({ folders: [{ name, path: name }], settings: {} }, null, 2)}\n`;
  writeWhole(file, text);
  return { file, text };
}

/** The workspace files already in `container`. */
export const workspaceFiles = (container) => readdirSync(container).filter((name) => name.endsWith('.code-workspace'));

function register(dir, options) {
  const path = real(dir);
  const { container, bare } = layout(existsSync(dir) ? dir : '.');
  if (!bare) throw new Stop(`${container} is not a bare-clone container, so it has no workspace file to keep.`);
  if (!worktrees(container).some((worktree) => !worktree.bare && samePath(worktree.path, path))) {
    throw new Stop(`${path} is not a worktree of ${container}. Create it with \`git worktree add\` first.`);
  }
  const file = workspaceFile(container, options.workspace);
  if (!file) return `No .code-workspace file in ${container}: nothing to register.`;
  const workspace = readWorkspace(file);
  const folders = workspace.data.folders ?? [];
  if (folders.some((folder) => pointsAt(file, folder, path))) return `Already registered in ${file}.`;
  const entry = { name: toPosix(relative(container, path)), path: toPosix(relative(dirname(file), path)) };
  if (folders.some((folder) => folder.name === entry.name)) {
    throw new Stop(`${file} already has an entry named "${entry.name}" for another folder. Ask which one to keep; nothing was changed.`);
  }
  editWorkspace(file, workspace, [...folders, entry], `add ${JSON.stringify(entry)} to "folders".`);
  return `Registered ${entry.name} in ${file}.`;
}

function unregister(container, path, chosen) {
  const file = workspaceFile(container, chosen);
  if (!file) return `No .code-workspace file in ${container}: no entry to remove.`;
  const workspace = readWorkspace(file);
  const folders = workspace.data.folders ?? [];
  const kept = folders.filter((folder) => !pointsAt(file, folder, path));
  if (kept.length === folders.length) return `No entry for it in ${file}.`;
  editWorkspace(file, workspace, kept, `remove the entry for ${path} from "folders".`);
  return `Removed its entry from ${file}.`;
}

// --- removal ---

/** What removing the worktree at `path` destroys, one line each. */
function losses(path) {
  const hidden = lines(git(path, ['ls-files', '-v']).out)
    // Lower case is assume-unchanged, S is skip-worktree: git status says nothing about either.
    .filter((line) => /^[a-zS] /.test(line) && existsSync(join(path, line.slice(2))))
    .map((line) => `hidden from git status: ${line.slice(2)}`);
  return [
    ...lines(git(path, ['status', '--porcelain', '--untracked-files=all']).out).map((line) => `uncommitted: ${line}`),
    ...hidden,
    ...lines(git(path, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory']).out).map((line) => `ignored: ${line}`),
  ];
}

function remove(dir, options) {
  const path = real(dir);
  const { container, bare } = layout('.');
  if (isInside(path, real('.'))) throw new Stop(`This session stands in ${path}. Run this from another worktree; nothing was removed.`);
  if (bare) workspaceFile(container, options.workspace); // an ambiguous choice stops here, before anything goes
  const worktree = worktrees(container).find((entry) => !entry.bare && samePath(entry.path, path));
  if (!worktree && existsSync(path)) {
    throw new Stop(`${path} exists but is not a worktree of ${container}. Nothing was removed.\nIf an earlier removal was cut short, show the user what is left in it and delete it once they agree.`);
  }
  const done = [];
  if (!worktree) done.push(`${path} is already gone.`);
  else {
    let force = [];
    if (existsSync(path)) {
      const head = git(path, ['rev-parse', '--verify', 'HEAD'], { allow: [128] });
      if (!worktree.branch && head.status === 0 && !git(path, ['for-each-ref', '--count=1', '--contains', 'HEAD']).out.trim()) {
        throw new Stop(`${path} has a detached HEAD at ${head.out.trim()} that no branch contains. Create a branch there first; nothing was removed.`);
      }
      const lost = losses(path);
      const code = createHash('sha256').update([path, head.out, ...lost].join('\n')).digest('hex').slice(0, 8);
      if (lost.length > 0 && options.confirm !== code) {
        throw new Stop(`${options.confirm ? 'The list changed since it was confirmed. ' : ''}Removing ${path} deletes these files for good:\n${lost.map((line) => `  ${line}`).join('\n')}\nNothing was removed. Show the user this list; once they agree, run this again with --confirm ${code}`);
      }
      if (lost.length > 0) force = ['--force'];
      if (process.platform === 'win32') {
        // Windows refuses to rename a folder with an open file or shell in it: find out before deleting any of it.
        move(path, `${path}.removing`);
        move(`${path}.removing`, path);
      }
    }
    git(container, ['worktree', 'remove', ...force, path]);
    done.push(`Removed ${path}. ${worktree.branch ? `Branch ${worktree.branch} is kept.` : ''}`.trim());
  }
  if (bare) {
    try {
      done.push(unregister(container, path, options.workspace));
    } catch (error) {
      throw new Stop([...done, `Still to do: ${error.message}`].join('\n'));
    }
  }
  return done.join('\n');
}

/** Runs a script's body when it is the entry point, printing what it returns or why it stopped. */
export function main(url, body) {
  if (!process.argv[1] || !existsSync(process.argv[1]) || url !== pathToFileURL(realpathSync(process.argv[1])).href) return;
  try {
    const text = body(process.argv.slice(2));
    if (text) process.stdout.write(`${text}\n`);
  } catch (error) {
    process.stderr.write(`${explain(error)}\n`);
    process.exitCode = 1;
  }
}

/** The reason an operation stopped, with a next step for filesystem refusals. */
export function explain(error) {
  if (error instanceof Stop || error.code?.startsWith('ERR_PARSE_ARGS')) return error.message;
  if (['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(error.code)) {
    return `${error.message}\nThe path is in use or not writable. Close the editors, terminals and servers using it, or fix its permissions, then run this again. It needs no administrator rights.`;
  }
  return error.code ? error.message : error.stack;
}

main(import.meta.url, (args) => {
  const { values: options, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { workspace: { type: 'string' }, confirm: { type: 'string' } },
  });
  const [command, dir, ...extra] = positionals;
  if (!dir || extra.length > 0) throw new Stop(USAGE);
  if (command === 'register') return register(dir, options);
  if (command === 'remove') return remove(dir, options);
  throw new Stop(USAGE);
});
