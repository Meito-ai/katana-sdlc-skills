#!/usr/bin/env node

// The home side of a work item across repos: the product map update. `open` gives build-issue a
// detached worktree of the home outside every checkout, at the item branch when a resumed run made
// one, else at the base. `close` removes it and points the item branch at its map-only commits, so
// the home gains a branch only when the map changed.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `usage:
  home-map.mjs open --home <checkout> --branch <name> [--base <ref>]
  home-map.mjs close --dir <dir> --map <pack path in the home>`;

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitOk = (cwd, ...args) => {
  const res = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : null;
};

function defaultBase(home) {
  const originHead = gitOk(home, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD');
  return [originHead, 'main', 'master'].find((ref) => ref && gitOk(home, 'rev-parse', '--verify', '--quiet', `${ref}^{commit}`));
}

export function open({ home, branch, base }) {
  const ref = base ?? defaultBase(home);
  if (!ref) throw new Error('blocked: no base: pass --base');
  const existing = gitOk(home, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`);
  const start = existing ?? git(home, 'rev-parse', `${ref}^{commit}`);
  const baseSha = git(home, 'merge-base', ref, start);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'katana-home-map-')));
  const worktree = join(dir, 'home');
  git(home, 'worktree', 'add', '--quiet', '--detach', worktree, start);
  const state = { home: realpathSync(home), branch, existing, start, base: baseSha, worktree, dir };
  writeFileSync(join(dir, 'home-map.json'), `${JSON.stringify(state, null, 2)}\n`);
  return { worktree, dir, base: baseSha, start };
}

function release(state) {
  spawnSync('git', ['-C', state.home, 'worktree', 'remove', '--force', state.worktree]);
  rmSync(state.dir, { recursive: true, force: true });
  spawnSync('git', ['-C', state.home, 'worktree', 'prune']);
}

export function close({ dir, map }) {
  const state = JSON.parse(readFileSync(join(dir, 'home-map.json'), 'utf8'));
  try {
    if (git(state.worktree, 'status', '--porcelain') !== '') throw new Error('blocked: uncommitted changes');
    const candidate = git(state.worktree, 'rev-parse', 'HEAD');
    const prefix = `${map.replace(/\/+$/, '')}/`;
    const outside = git(state.worktree, 'diff', '--name-only', state.base, candidate)
      .split('\n')
      .filter((file) => file && !file.startsWith(prefix));
    if (outside.length > 0) throw new Error(`blocked: map commit outside ${map}: ${outside.join(', ')}`);
    if (candidate === state.base) return { map: 'unchanged', base: state.base, candidate };
    if (candidate !== state.existing) {
      git(state.home, 'update-ref', `refs/heads/${state.branch}`, candidate, state.existing ?? '');
    }
    return { map: 'changed', branch: state.branch, base: state.base, candidate };
  } finally {
    release(state);
  }
}

function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: { home: { type: 'string' }, branch: { type: 'string' }, base: { type: 'string' }, dir: { type: 'string' }, map: { type: 'string' } },
  });
  const [command] = positionals;
  try {
    if (command === 'open' && options.home && options.branch) {
      console.log(JSON.stringify(open({ home: options.home, branch: options.branch, base: options.base }), null, 2));
    } else if (command === 'close' && options.dir && options.map) {
      console.log(JSON.stringify(close({ dir: options.dir, map: options.map }), null, 2));
    } else {
      console.error(USAGE);
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();
