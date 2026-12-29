#!/usr/bin/env node

// Turns a plain clone into a bare-clone container in place, and back.
//
// Everything the conversion needs to continue or undo itself is in <root>/.bare-conversion/ until
// `finish`, so a new session can pick it up from there:
//   state.json      what was agreed at the start, and the phase (converting, restored, rolling-back, finishing)
//   files/          the original working tree, moved here by rename: the backup
//   convert.mjs     this script (with worktree.mjs), since the skill folder moves with the working tree
//
// `run` moves the working tree into the backup, turns .git into .bare, adds the default branch's
// worktree and copies back every file git does not have. Each step looks at the disk first, so an
// interrupted run continues where it stopped. A file that is neither the original nor what the
// conversion wrote belongs to somebody else: the operation stops and names it.

import {
  chmodSync, closeSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync,
  readdirSync, readlinkSync, rmSync, rmdirSync, statSync, statfsSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  Stop, createWorkspace, explain, git, isInside, lines, main, move, present, real, samePath, toPosix, workspaceFiles, worktrees, writeWhole,
} from './worktree.mjs';

const USAGE = `Usage:
  convert.mjs status [dir] [--default <branch>] [--carry <path>]
  convert.mjs run [dir] [--default <branch>] [--carry <path>] [--no-workspace]
  convert.mjs rollback [dir] [--set-aside]
  convert.mjs finish [dir]

  status     Report, as JSON, what blocks a conversion or where a started one stands; changes nothing
  run        Convert, or continue an interrupted conversion; the backup stays
  rollback   Put the plain clone back as it was
  finish     Delete the backup, once the new worktree is bootstrapped and verified

  --default      The default branch, when refs/remotes/origin/HEAD does not name it
  --carry        A changed tracked file to carry over uncommitted; repeat it for each file
  --set-aside    Keep a worktree changed since the conversion in the git folder instead of refusing`;

const HOLD = '.bare-conversion';
const IN_PROGRESS = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG', 'rebase-merge', 'rebase-apply', 'index.lock'];
const LISTED = 20;

const posixIn = (dir, path) => toPosix(relative(dir, path));
const nulls = (text) => text.split('\0').filter(Boolean);
const list = (items) => `${items.slice(0, LISTED).map((item) => `  ${item}`).join('\n')}${items.length > LISTED ? `\n  … and ${items.length - LISTED} more` : ''}`;

/** The paths one conversion works with. */
function paths(root, state) {
  const hold = join(root, HOLD);
  return {
    hold,
    files: join(hold, 'files'),
    journal: join(hold, 'state.json'),
    git: join(root, '.git'),
    bare: join(root, '.bare'),
    worktree: state && join(root, state.branch),
  };
}

function readState(root) {
  const { journal } = paths(root);
  if (!existsSync(journal)) return null;
  try {
    return JSON.parse(readFileSync(journal, 'utf8'));
  } catch (error) {
    throw new Stop(`${journal} cannot be read (${error.message}). The original files are in ${dirname(journal)}; nothing was changed.`);
  }
}

function saveState(root, state, change) {
  Object.assign(state, change);
  writeWhole(paths(root).journal, `${JSON.stringify(state, null, 2)}\n`);
}

const isPlain = (root) => lstatSync(join(root, '.git'), { throwIfNoEntry: false })?.isDirectory() ?? false;

/** Every file, link and folder below `dir`, as { rel, stat }, parents first. Links are never followed. */
function* walk(dir, base = dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = lstatSync(path);
    yield { rel: posixIn(base, path), stat };
    if (stat.isDirectory()) yield* walk(path, base);
  }
}

const trackedAt = (root, commit) => new Set(nulls(git(root, ['ls-tree', '-r', '-z', '--name-only', commit]).out));

// --- before anything moves ---

function linksWork(root) {
  const probe = join(root, '.git', 'bare-conversion-link-probe');
  try {
    rmSync(probe, { force: true });
    symlinkSync('HEAD', probe, 'file');
    unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

/** A link that can be made again on Windows without the right to create symbolic links. */
const isJunction = (path) => isAbsolute(readlinkSync(path)) && (statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false);

/** Names Windows cannot store, as a path segment. */
const RESERVED = /[<>:"|?*\\]|[. ]$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\..*)?$/i;

/** What the conversion would do to the plain clone at `root`, and every reason not to start. */
function inspect(root, { carry = [], default: chosen }) {
  const blockers = [];
  const block = (reason, items = []) => blockers.push(items.length > 0 ? `${reason}\n${list(items)}` : reason);
  const at = (...args) => git(root, args, { allow: [1, 128] }).out.trim();

  const top = git(root, ['rev-parse', '--show-toplevel']).out.trim();
  if (!samePath(top, root)) block(`git reads this folder as part of ${top}: core.worktree is set.`);

  const branch = at('symbolic-ref', '--quiet', '--short', 'HEAD');
  const head = at('rev-parse', '--verify', '--quiet', 'HEAD');
  const defaultBranch = chosen ?? at('symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD').replace(/^origin\//, '');
  if (!head) block('The repository has no commit yet.');
  if (!defaultBranch) block('The default branch is unknown. Run `git remote set-head origin --auto`, or name it with --default <branch>.');
  else if (branch !== defaultBranch) block(`The checkout is on ${branch || 'a detached HEAD'}. Switch to ${defaultBranch} first: \`git switch ${defaultBranch}\`.`);

  const busy = IN_PROGRESS.filter((name) => existsSync(join(root, '.git', name)));
  if (busy.length > 0) block(`A git operation is unfinished (${busy.join(', ')}). Finish or abort it first.`);
  const linked = worktrees(root).slice(1).map(({ path }) => path);
  if (linked.length > 0) block('Linked worktrees would lose their repository. Remove them first:', linked);

  const index = nulls(git(root, ['ls-files', '-s', '-z']).out);
  if (index.some((entry) => entry.startsWith('160000 '))) block('Submodules are not supported in place. Make a fresh bare clone and copy the local files over.');
  const hidden = nulls(git(root, ['ls-files', '-v', '-z']).out).filter((entry) => /^[a-zS] /.test(entry)).map((entry) => entry.slice(2));
  if (hidden.length > 0) block('git status hides changes in these files (assume-unchanged, skip-worktree or sparse checkout). Clear the flags first:', hidden);

  const changed = [];
  const status = nulls(git(root, ['status', '--porcelain', '-z', '--untracked-files=no']).out);
  while (status.length > 0) {
    const entry = status.shift();
    const [code, path] = [entry.slice(0, 2), entry.slice(3)];
    if (/[RC]/.test(code)) status.shift(); // the old name follows
    changed.push({ path, whole: /^(?:[MAT] | [MT])$/.test(code) });
  }
  const loose = changed.filter(({ path }) => !carry.includes(path)).map(({ path }) => path);
  if (loose.length > 0) block('Tracked files have uncommitted changes. Commit or discard them, or name each with --carry <path>:', loose);
  const mixed = changed.filter(({ path, whole }) => carry.includes(path) && !whole).map(({ path }) => path);
  if (mixed.length > 0) block('These changes cannot be carried (deleted, renamed, or staged and then changed again). Commit them first:', mixed);

  if (present(join(root, '.bare'))) block(`${join(root, '.bare')} already exists.`);

  const tracked = head ? trackedAt(root, 'HEAD') : new Set();
  let bytes = 0;
  let links = git(root, ['config', '--type=bool', 'core.symlinks'], { allow: [1] }).out.trim() !== 'false' && index.some((entry) => entry.startsWith('120000 '));
  const special = [];
  for (const name of readdirSync(root).filter((entry) => entry !== '.git' && entry !== HOLD)) {
    const path = join(root, name);
    const stat = lstatSync(path);
    const entries = [{ rel: name, stat }, ...(stat.isDirectory() ? walk(path, root) : [])];
    for (const { rel, stat: found } of entries) {
      if (tracked.has(rel) || found.isDirectory()) continue;
      if (found.isSymbolicLink()) links ||= !(process.platform === 'win32' && isJunction(join(root, rel)));
      else if (found.isFile()) bytes += found.size;
      else special.push(rel);
    }
  }
  if (special.length > 0) block('Sockets and pipes cannot be copied. Stop what created them:', special);
  if (links && !linksWork(root)) block('This repository uses symbolic links and this account cannot create them. Turn on Windows Developer Mode, or replace the links.');
  const free = statfsSync(root);
  if (bytes > free.bavail * free.bsize) block(`The local files take ${Math.ceil(bytes / 2 ** 20)} MiB and the disk has less free. Free some space, or delete what an install rebuilds.`);

  if (process.platform === 'win32' && defaultBranch) {
    if (defaultBranch.split('/').some((part) => RESERVED.test(part))) block(`Windows cannot store a folder named ${defaultBranch}.`);
    const base = join(root, defaultBranch).length + 1;
    const long = [...tracked].filter((path) => base + path.length > 259);
    if (long.length > 0 && at('config', '--type=bool', 'core.longpaths') !== 'true') {
      block('These paths would pass the Windows limit of 260 characters. Move the repository to a shorter path, or set `git config core.longpaths true`:', long);
    }
  }

  const local = [
    ...lines(git(root, ['ls-files', '--others', '--exclude-standard', '--directory']).out),
    ...lines(git(root, ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory']).out),
  ].filter((path) => path !== `${HOLD}/`);
  return { branch: defaultBranch || null, head, blockers, changed: changed.map(({ path }) => path), local };
}

// --- files ---

function sameContent(a, b) {
  const [left, right] = [openSync(a, 'r'), openSync(b, 'r')];
  try {
    const [one, two] = [Buffer.alloc(2 ** 20), Buffer.alloc(2 ** 20)];
    for (;;) {
      const size = readSync(left, one);
      let got = 0;
      while (got < size) {
        const more = readSync(right, two, got, size - got, null);
        if (more === 0) return false;
        got += more;
      }
      if (size === 0) return true;
      if (!one.subarray(0, size).equals(two.subarray(0, size))) return false;
    }
  } finally {
    closeSync(left);
    closeSync(right);
  }
}

/** Where the copy of a backed-up link points: at the same file, now that its folder is one level deeper. */
function linkTarget(root, files, worktree, rel) {
  const target = readlinkSync(join(files, rel));
  const meant = resolve(dirname(join(root, rel)), target);
  if (isInside(root, meant)) return isAbsolute(target) ? join(worktree, relative(root, meant)) : target;
  return isAbsolute(target) ? target : relative(dirname(join(worktree, rel)), meant);
}

/** True when `path` holds what the conversion puts there for the backed-up `rel`. */
function matchesBackup(root, files, worktree, rel) {
  const [source, copy] = [join(files, rel), join(worktree, rel)];
  const [from, to] = [lstatSync(source, { throwIfNoEntry: false }), lstatSync(copy, { throwIfNoEntry: false })];
  if (!from || !to) return false;
  if (from.isSymbolicLink()) {
    const spell = (target) => (isAbsolute(target) ? resolve(target) : target);
    return to.isSymbolicLink() && spell(readlinkSync(copy)) === spell(linkTarget(root, files, worktree, rel));
  }
  return from.isFile() && to.isFile() && from.size === to.size && sameContent(source, copy);
}

function copyFromBackup(root, files, worktree, rel, stat) {
  const [source, copy] = [join(files, rel), join(worktree, rel)];
  const part = `${copy}${HOLD}`; // renamed once whole, so an interrupted copy is never taken for somebody's file
  rmSync(part, { force: true });
  if (stat.isSymbolicLink()) {
    const target = linkTarget(root, files, worktree, rel);
    const meant = resolve(dirname(join(root, rel)), readlinkSync(source));
    const now = isInside(root, meant) ? join(files, relative(root, meant)) : meant;
    const folder = statSync(now, { throwIfNoEntry: false })?.isDirectory();
    // A junction needs no privilege on Windows, and only takes an absolute folder. Elsewhere the type is ignored.
    symlinkSync(target, part, folder ? (isAbsolute(target) ? 'junction' : 'dir') : 'file');
  } else {
    copyFileSync(source, part, constants.COPYFILE_FICLONE);
  }
  move(part, copy);
}

/** Copies every file git does not have, and each carried change, from the backup into the worktree. */
function restoreLocalFiles(root, state) {
  const { files, worktree } = paths(root, state);
  const tracked = trackedAt(root, state.head);
  const conflicts = [];
  const folders = [];
  for (const { rel, stat } of walk(files)) {
    const copy = join(worktree, rel);
    if (stat.isDirectory()) {
      if (!present(copy)) {
        mkdirSync(copy, { mode: stat.mode | 0o700 });
        if ((stat.mode & 0o700) !== 0o700) folders.push([copy, stat.mode]);
      }
      continue;
    }
    const carried = state.carry.includes(rel);
    if ((tracked.has(rel) && !carried) || matchesBackup(root, files, worktree, rel)) continue;
    const untouched = carried && tracked.has(rel) && git(worktree, ['diff', '--quiet', state.head, '--', `:(literal)${rel}`], { allow: [1] }).status === 0;
    if (present(copy) && !untouched) conflicts.push(rel);
    else copyFromBackup(root, files, worktree, rel, stat);
  }
  // Last and deepest first, so a read-only folder does not refuse its own files.
  for (const [folder, mode] of folders.reverse()) chmodSync(folder, mode & 0o777);
  if (conflicts.length > 0) {
    throw new Stop(`These files in ${worktree} differ from the originals in ${files}, and neither was changed:\n${list(conflicts)}\nAsk which version to keep, move the other one out of the worktree, then run this again.`);
  }
}

/** Files in the worktree that the conversion did not put there: later edits, new files, install output. */
function laterEdits(root, state) {
  const { files, worktree } = paths(root, state);
  if (!worktrees(root).some((entry) => samePath(entry.path, worktree))) return [`${state.branch}/ (not a worktree git knows)`];
  const tracked = trackedAt(root, state.head);
  const modified = [[], ['--cached']].flatMap((side) => nulls(git(worktree, ['diff', ...side, '--name-only', '-z', '--no-renames', '--diff-filter=d', state.head]).out));
  const added = [...walk(worktree)].filter(({ rel, stat }) => rel !== '.git' && !stat.isDirectory() && !tracked.has(rel)).map(({ rel }) => rel);
  return [...new Set([...modified, ...added])].filter((rel) => !matchesBackup(root, files, worktree, rel));
}

/** Deletes a folder, clearing the read-only marks that make Windows, or a read-only folder, refuse. */
function removeTree(path) {
  const attempt = () => rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  try {
    attempt();
  } catch (error) {
    if (!['EPERM', 'EACCES', 'ENOTEMPTY'].includes(error.code)) throw error;
    const unlock = (dir) => {
      chmodSync(dir, 0o700);
      for (const name of readdirSync(dir)) {
        const stat = lstatSync(join(dir, name));
        if (stat.isDirectory()) unlock(join(dir, name));
        else if (process.platform === 'win32' && !stat.isSymbolicLink()) chmodSync(join(dir, name), 0o600);
      }
    };
    unlock(path);
    attempt();
  }
}

/** Deletes the conversion's own folder, its journal last, so an interrupted deletion can be repeated. */
function removeHold(hold) {
  process.chdir(dirname(hold));
  for (const name of readdirSync(hold).filter((entry) => entry !== 'state.json')) removeTree(join(hold, name));
  removeTree(hold);
}

// --- commands ---

function start(root, options) {
  const plan = inspect(root, options);
  if (plan.blockers.length > 0) throw new Stop(`Nothing was changed. The conversion cannot start:\n\n${plan.blockers.join('\n\n')}`);
  const { hold, files } = paths(root);
  if (existsSync(hold)) {
    // Without a journal nothing was moved yet, unless the folder is not ours at all.
    const strange = readdirSync(hold).filter((name) => !['convert.mjs', 'worktree.mjs', 'files', 'state.json.tmp'].includes(name));
    if (strange.length > 0 || (existsSync(files) && readdirSync(files).length > 0)) throw new Stop(`${hold} already exists and holds files this conversion did not put there. Move it elsewhere first; nothing was changed.`);
  }
  const folder = dirname(fileURLToPath(import.meta.url));
  const scripts = ['convert.mjs', 'worktree.mjs'].map((name) => [name, readFileSync(join(folder, name))]);
  mkdirSync(files, { recursive: true });
  for (const [name, text] of scripts) writeFileSync(join(hold, name), text);
  const state = {
    phase: 'converting',
    branch: plan.branch,
    head: plan.head,
    carry: options.carry ?? [],
    workspace: !options['no-workspace'],
    entries: readdirSync(root).filter((name) => name !== '.git' && name !== HOLD),
  };
  saveState(root, state);
  return state;
}

function moveAll(names, from, to) {
  const both = names.filter((name) => present(join(from, name)) && present(join(to, name)));
  if (both.length > 0) throw new Stop(`These are in both ${from} and ${to}. Ask which to keep and move the other one elsewhere, then run this again:\n${list(both)}`);
  for (const name of names) if (present(join(from, name))) move(join(from, name), join(to, name));
}

function convert(root, state, options) {
  const { files, bare, git: pointer, worktree } = paths(root, state);
  const branchTip = () => git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${state.branch}`], { allow: [1] }).out.trim();

  if (isPlain(root)) {
    const at = git(root, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { allow: [1] }).out.trim();
    if (at !== state.branch || branchTip() !== state.head) throw new Stop(`The repository left ${state.branch} at ${state.head} after the conversion started. Go back to that commit, or roll back.`);
    if (options.carry) saveState(root, state, { carry: [...new Set([...state.carry, ...options.carry])] });
    moveAll(state.entries, root, files);
    const gone = state.entries.filter((name) => !present(join(files, name)));
    if (gone.length > 0) throw new Stop(`These were here when the conversion started and are gone now:\n${list(gone)}\nPut them back in ${files}, or roll back.`);
    const changed = nulls(git(root, ['--git-dir', pointer, '--work-tree', files, 'diff', '--name-only', '-z', '--no-renames', state.head]).out);
    const loose = changed.filter((path) => !state.carry.includes(path));
    if (loose.length > 0) throw new Stop(`Tracked files changed after the conversion started:\n${list(loose)}\nName each with --carry <path> to carry it over, or roll back and commit first.`);
    move(pointer, bare);
  }
  if (!existsSync(pointer)) writeFileSync(pointer, 'gitdir: ./.bare\n');
  git(root, ['config', '--file', join(bare, 'config'), 'core.bare', 'true']);

  const known = worktrees(root).find((entry) => samePath(entry.path, worktree));
  if (known?.locked === 'initializing') {
    throw new Stop(`git was interrupted while it created ${worktree}. Check that nobody worked in it, run \`git worktree remove --force --force "${worktree}"\` from ${root}, then run this again.`);
  }
  if (!known || !existsSync(worktree)) {
    if (present(worktree)) throw new Stop(`${worktree} appeared after the conversion started. Move it elsewhere, then run this again.`);
    if (branchTip() !== state.head) throw new Stop(`${state.branch} moved away from ${state.head} after the conversion started. Point it back there, or roll back.`);
    git(root, ['worktree', 'prune']);
    git(root, ['worktree', 'add', worktree, state.branch], { show: true });
  }
  restoreLocalFiles(root, state);

  const origin = git(root, ['remote'], { allow: [1] }).out.split(/\r?\n/).includes('origin');
  if (origin && git(root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'], { allow: [1] }).status !== 0) {
    git(root, ['remote', 'set-head', 'origin', '--auto'], { allow: [1, 128] });
  }
  // The text is recorded first: rollback deletes the file only while it still reads the same.
  if (state.workspace && workspaceFiles(root).length === 0) saveState(root, state, { workspaceText: createWorkspace(root, state.branch).text });
  saveState(root, state, { phase: 'restored' });
}

function run(root, options) {
  let state = readState(root);
  if (!state && !isPlain(root)) return `${root} is already a bare-clone container. Nothing to do.`;
  if (state?.phase === 'rolling-back') throw new Stop('A rollback was started here. Finish it with rollback.');
  if (state?.phase === 'finishing') throw new Stop('The conversion is done and its backup is being deleted. Finish it with finish.');
  if (state?.phase !== 'restored') {
    state ??= start(root, options);
    convert(root, state, options);
  }
  const { worktree, files } = paths(root, state);
  return `Converted. The working tree is now ${worktree}
Backup: ${files}
Next: bootstrap and verify that worktree. When it works, run finish to delete the backup; rollback undoes everything until then.
  ${nextCommand(root, 'finish')}
  ${nextCommand(root, 'rollback')}`;
}

const nextCommand = (root, name) => `node "${join(root, HOLD, 'convert.mjs')}" ${name} "${root}"`;

function rollback(root, options) {
  const state = readState(root);
  if (!state) {
    if (isPlain(root)) return `${root} is a plain clone and no conversion is in progress. Nothing to roll back.`;
    throw new Stop(`No conversion is in progress in ${root}: its backup was deleted when it finished. Nothing was changed.`);
  }
  if (state.phase === 'finishing') throw new Stop('Part of the backup is already deleted, so there is nothing whole to go back to. Finish it with finish.');
  const { hold, files, git: pointer, bare, worktree } = paths(root, state);
  const notes = [];

  if (!isPlain(root)) {
    git(root, ['config', '--file', join(bare, 'config'), 'core.bare', 'true']);
    if (!existsSync(pointer)) writeFileSync(pointer, 'gitdir: ./.bare\n');
    const tip = git(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${state.branch}`], { allow: [1] }).out.trim();
    if (tip !== state.head) throw new Stop(`${state.branch} has moved from ${state.head} to ${tip || 'nothing'} since the conversion, so the original files no longer match it. Nothing was changed.\nTo go back anyway, keep the new commits on another branch, reset ${state.branch} to ${state.head} in ${worktree}, then run this again.`);
    const others = worktrees(root).filter((entry) => !entry.bare && !samePath(entry.path, worktree)).map(({ path }) => path);
    if (others.length > 0) throw new Stop(`Worktrees added since the conversion would lose their repository. Remove them first; nothing was changed:\n${list(others)}`);
    const edits = present(worktree) ? laterEdits(root, state) : [];
    if (edits.length > 0 && !options['set-aside']) {
      throw new Stop(`${worktree} has files the conversion did not put there. Nothing was changed:\n${list(edits)}\nCopy out what is needed, then roll back with --set-aside: it keeps this worktree in the git folder instead of deleting it.`);
    }
    const top = state.branch.split('/')[0];
    const taken = state.entries.filter((name) => name !== top && present(join(root, name)) && present(join(files, name)));
    if (taken.length > 0) throw new Stop(`These appeared in ${root} since the conversion and are also in the backup. Move them elsewhere, then run this again; nothing was changed:\n${list(taken)}`);

    saveState(root, state, { phase: 'rolling-back' });
    if (present(worktree)) {
      let to = join(hold, 'removed-worktree');
      if (edits.length > 0) {
        to = join(bare, `conversion-set-aside-${Date.now()}`);
        notes.push(`The changed worktree is kept in ${join(pointer, basename(to))}`);
      }
      move(worktree, to);
      rmSync(join(to, '.git'), { force: true });
    }
    for (let dir = dirname(worktree); dir !== root && existsSync(dir) && readdirSync(dir).length === 0; dir = dirname(dir)) rmdirSync(dir);
    git(root, ['worktree', 'unlock', worktree], { allow: [1, 128] });
    git(root, ['worktree', 'prune']);
    for (const name of workspaceFiles(root).filter((file) => !state.entries.includes(file))) {
      if (readFileSync(join(root, name), 'utf8') === state.workspaceText) rmSync(join(root, name));
      else notes.push(`${join(root, name)} was not written by the conversion, or changed since. It is left in place.`);
    }
    git(root, ['config', '--file', join(bare, 'config'), 'core.bare', 'false']);
    rmSync(pointer);
    move(bare, pointer);
  }
  saveState(root, state, { phase: 'rolling-back' });
  moveAll(state.entries, files, root);
  const extra = readdirSync(files);
  if (extra.length > 0) throw new Stop(`Everything is back in place, but ${files} holds files the conversion did not put there:\n${list(extra)}\nMove them out, then run this again.`);
  removeHold(hold);
  return [`Rolled back: ${root} is a plain clone again, on ${state.branch}.`, ...notes].join('\n');
}

function finish(root) {
  const state = readState(root);
  if (!state) return `No conversion is in progress in ${root}. Nothing to finish.`;
  if (state.phase !== 'restored' && state.phase !== 'finishing') throw new Stop(`The conversion is not complete (phase: ${state.phase}), so its backup is still needed. Nothing was deleted.`);
  const { hold, files, worktree } = paths(root, state);
  if (!worktrees(root).some((entry) => samePath(entry.path, worktree)) || !existsSync(worktree)) throw new Stop(`${worktree} is gone, so ${files} may be the only copy of its local files. Nothing was deleted.`);
  saveState(root, state, { phase: 'finishing' });
  removeHold(hold);
  return `Finished: the backup is deleted. The working tree is ${worktree}`;
}

/** Where a started conversion stands, read from the disk. */
function progress(root, state) {
  const { files, worktree } = paths(root, state);
  const moved = state.entries.filter((name) => existsSync(files) && present(join(files, name))).length;
  const added = !isPlain(root) && existsSync(join(root, '.git')) && existsSync(worktree) && worktrees(root).some((entry) => samePath(entry.path, worktree));
  const later = state.phase === 'restored' && added ? laterEdits(root, state) : [];
  return {
    state: state.phase,
    branch: state.branch,
    head: state.head,
    originalsInBackup: `${moved} of ${state.entries.length}`,
    gitFolder: isPlain(root) ? '.git' : '.bare',
    worktree: added ? worktree : null,
    backup: files,
    changedSinceRestore: later.length > LISTED ? [...later.slice(0, LISTED), `… and ${later.length - LISTED} more`] : later,
    next: { converting: ['run', 'rollback'], restored: ['finish', 'rollback'], 'rolling-back': ['rollback'], finishing: ['finish'] }[state.phase].map((name) => nextCommand(root, name)),
  };
}

function status(root, options) {
  const state = readState(root);
  const report = state ? progress(root, state) : isPlain(root) ? { state: 'plain', ...inspect(root, options) } : { state: 'bare-clone' };
  return JSON.stringify(report, null, 2);
}

/** Runs one command; when it stops midway, adds where things stand and how to go on. */
function guarded(root, body) {
  try {
    return body();
  } catch (error) {
    let where;
    try {
      const state = readState(root);
      where = state && progress(root, state);
    } catch {
      // The reason it stopped matters more than a position that cannot be read.
    }
    if (!where) throw error;
    const { state: phase, originalsInBackup, gitFolder, worktree, backup, next } = where;
    throw new Stop(`${explain(error)}

Where it stands: ${phase}; ${originalsInBackup} original entries in the backup, git folder ${gitFolder}, ${worktree ? `worktree ${worktree}` : 'no worktree yet'}.
Backup: ${backup}
To go on from any session:
${next.map((line) => `  ${line}`).join('\n')}`);
  }
}

main(import.meta.url, (args) => {
  const { values: options, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      default: { type: 'string' },
      carry: { type: 'string', multiple: true },
      'no-workspace': { type: 'boolean' },
      'set-aside': { type: 'boolean' },
    },
  });
  const [command, dir = '.', ...extra] = positionals;
  if (extra.length > 0) throw new Stop(USAGE);
  const root = real(dir);
  if (!present(join(root, '.git')) && !existsSync(join(root, HOLD))) throw new Stop(`${root} is not the root of a git repository.`);
  if (!isPlain(root) && !existsSync(join(root, '.bare'))) throw new Stop(`${root} is a linked worktree or a submodule, not a plain clone or a container.`);
  if (command === 'status') return status(root, options);
  if (command === 'run') return guarded(root, () => run(root, options));
  if (command === 'rollback') return guarded(root, () => rollback(root, options));
  if (command === 'finish') return guarded(root, () => finish(root));
  throw new Stop(USAGE);
});
