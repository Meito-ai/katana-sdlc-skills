#!/usr/bin/env node

// Clones a repository into a bare-clone worktree layout:
//   <container>/.bare/                  the git object database
//   <container>/.git                    a file containing "gitdir: ./.bare"
//   <container>/<branch>/               one worktree per branch
//   <container>/<name>.code-workspace   VS Code multi-root file (unless --no-workspace)
// Every step checks what is already there, so running it again finishes an interrupted run and leaves
// a finished one alone.

import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import {
  Stop, createWorkspace, git, list, main, move, nulls, real, register, requireWhole, samePath, windowsLimits, workspaceFiles, worktrees,
} from './worktree.mjs';

const USAGE = `Usage: bare-clone-init.mjs [--no-workspace] <repo-url> <container-dir> [initial-branch]

  repo-url         Git remote URL (SSH or HTTPS) or local path
  container-dir    Directory to create as the bare-clone container
  initial-branch   First worktree branch (default: the remote's default branch)

  --no-workspace   Do not create <container-basename>.code-workspace`;

const REFSPEC = '+refs/heads/*:refs/remotes/origin/*';
const say = (text) => process.stdout.write(`==> ${text}\n`);

/** Clones into `.bare`, or accepts the one an earlier run of the same command left there. */
function ensureClone(url, container) {
  const bare = join(container, '.bare');
  const pointer = join(container, '.git');
  if (existsSync(pointer) && (lstatSync(pointer).isDirectory() || !/^gitdir:\s*(?:\.[\\/])?\.bare\s*$/.test(readFileSync(pointer, 'utf8')))) {
    throw new Stop(`Error: ${container} already holds another git repository. Aborting.`);
  }
  if (existsSync(bare)) {
    const origin = git(container, ['config', '--file', join(bare, 'config'), 'remote.origin.url'], { allow: [1, 128] }).out.trim();
    const same = origin === url || (origin && existsSync(origin) && existsSync(url) && samePath(origin, url));
    if (!same) throw new Stop(`Error: ${bare} already exists. Aborting.\nIt is ${origin ? `a clone of ${origin}` : 'no clone this script made'}; nothing was changed.`);
    say(`Continuing with the existing clone in ${bare}`);
  } else {
    // Cloned under another name first, so a `.bare` that exists is always a whole one.
    const partial = join(container, '.bare-cloning');
    if (existsSync(partial)) throw new Stop(`Error: ${partial} is left from a clone that did not finish. If no clone is running, delete it and run this again.`);
    say(`Cloning bare repository into ${bare}`);
    mkdirSync(container, { recursive: true });
    git('.', ['clone', '--bare', '--', url, partial], { show: true });
    move(partial, bare);
  }
  if (!existsSync(pointer)) writeFileSync(pointer, 'gitdir: ./.bare\n');
}

main(import.meta.url, (args) => {
  const { values: options, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { 'no-workspace': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
  });
  if (options.help) return USAGE;
  const [url, dir, requested, ...extra] = positionals;
  if (!url || !dir || extra.length > 0) throw new Stop(USAGE);
  const container = real(dir);

  ensureClone(url, container);

  say('Fetching remote branches');
  // `git clone --bare` sets no refspec, so without this a fetch updates no remote-tracking branch.
  if (!git(container, ['config', '--get-all', 'remote.origin.fetch'], { allow: [1] }).out.split(/\r?\n/).includes(REFSPEC)) {
    git(container, ['config', '--add', 'remote.origin.fetch', REFSPEC]);
  }
  git(container, ['fetch', 'origin'], { show: true });

  // origin/HEAD records the remote's default branch; branch-shutdown reads it. A remote may have none.
  git(container, ['remote', 'set-head', 'origin', '--auto'], { allow: [1, 128] });
  const head = git(container, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], { allow: [1, 128] }).out.trim();
  const branch = requested ?? head.replace(/^origin\//, '');
  if (!branch) throw new Stop('Error: could not determine the remote default branch. Pass it as the third argument.');

  const isRef = (ref) => git(container, ['show-ref', '--verify', '--quiet', ref], { allow: [1] }).status === 0;
  if (!isRef(`refs/heads/${branch}`) && !isRef(`refs/remotes/origin/${branch}`)) throw new Stop(`Error: the remote has no branch named ${branch}. The clone is complete; run this again with one it has.`);

  const worktree = join(container, branch);
  const existing = worktrees(container).find((entry) => entry.branch === branch);
  if (existing) {
    requireWhole(existing, container);
    say(`Keeping the existing worktree for '${branch}': ${existing.path}`);
  } else {
    const tracked = nulls(git(container, ['ls-tree', '-r', '-z', '--name-only', `refs/heads/${branch}`], { allow: [128] }).out);
    const [limit] = windowsLimits(container, worktree, tracked);
    if (limit) throw new Stop(`The clone is complete, but its worktree cannot be created. ${limit.reason}\n${list(limit.items)}\nThen run this again.`);
    say(`Creating the worktree for '${branch}'`);
    git(container, ['worktree', 'add', worktree, branch], { show: true });
  }
  if (
    isRef(`refs/remotes/origin/${branch}`) &&
    git(container, ['config', `branch.${branch}.merge`], { allow: [1] }).status !== 0
  ) {
    git(container, ['branch', '--quiet', `--set-upstream-to=origin/${branch}`, branch]);
  }

  if (!options['no-workspace']) {
    const [kept] = workspaceFiles(container);
    if (kept) say(existing ? `Keeping the existing workspace file: ${join(container, kept)}` : register(worktree, {}));
    else say(`Created ${createWorkspace(container, branch).file}`);
  }

  return `
Done. Bare-clone layout at: ${container}
  Worktree: ${existing?.path ?? worktree}

Next: open that worktree, run this repo's install command there and add any untracked files it needs.`;
});
