import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { commitFiles, homeWorkspace, MAP } from '../helpers/product-map-fixture.js';

// The product map update of a work item across repos lands in the home repo as one map-only commit
// on the item's branch, and only when the map changed (MEI-302: AC1, AC2). `open` gives build-issue a
// detached home worktree outside every checkout; `close` names the branch only for a map change.

const HOME_MAP = fileURLToPath(new URL('../../src/skills/sdlc/flows/implement-issue/scripts/home-map.mjs', import.meta.url));
const BRANCH = 'feat-shop-12-order-total';
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function workspace(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'katana-home-map-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return homeWorkspace(join(root, 'team'), { payments: false });
}

function run(...args) {
  const res = spawnSync(process.execPath, [HOME_MAP, ...args], { encoding: 'utf8' });
  return { ...res, json: res.status === 0 ? JSON.parse(res.stdout) : null };
}

const open = (ws) => run('open', '--home', ws.home, '--branch', BRANCH);
const close = (opened) => run('close', '--dir', opened.json.dir, '--map', MAP);
const branches = (repo) => git(repo, 'for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads');
const snapshot = (ws) => ({ head: git(ws.home, 'rev-parse', 'HEAD'), branch: git(ws.home, 'branch', '--show-current'), branches: branches(ws.home), worktrees: git(ws.home, 'worktree', 'list') });

test('AC1: a map-only commit in the opened worktree becomes the item branch in the home, which keeps its own checkout', (t) => {
  const ws = workspace(t);
  const before = snapshot(ws);
  const opened = open(ws);
  assert.equal(opened.status, 0, opened.stderr);
  assert.equal(opened.json.base, ws.homeHead);
  assert.ok(!opened.json.worktree.startsWith(ws.team), 'the worktree sits outside every checkout');
  assert.equal(git(opened.json.worktree, 'rev-parse', 'HEAD'), ws.homeHead);

  const candidate = commitFiles(opened.json.worktree, { [`${MAP}/features/cli-summary.md`]: '# changed\n' }, 'docs: update verification map for order totals');
  const closed = close(opened);
  assert.equal(closed.status, 0, closed.stderr);
  assert.deepEqual(closed.json, { map: 'changed', branch: BRANCH, base: ws.homeHead, candidate });
  assert.equal(git(ws.home, 'rev-parse', BRANCH), candidate);
  assert.equal(git(ws.home, 'rev-parse', 'HEAD'), before.head);
  assert.equal(git(ws.home, 'branch', '--show-current'), before.branch);
  assert.equal(git(ws.home, 'worktree', 'list'), before.worktrees, 'the opened worktree is removed');
  assert.equal(existsSync(opened.json.dir), false);
});

test('AC2: with no map commit the home keeps its history and branches, and base and candidate are the same', (t) => {
  const ws = workspace(t);
  const before = snapshot(ws);
  const opened = open(ws);
  const closed = close(opened);
  assert.equal(closed.status, 0, closed.stderr);
  assert.deepEqual(closed.json, { map: 'unchanged', base: ws.homeHead, candidate: ws.homeHead });
  assert.deepEqual(snapshot(ws), before);
});

test('a commit outside the map is refused and names no branch', (t) => {
  const ws = workspace(t);
  const before = snapshot(ws);
  const opened = open(ws);
  commitFiles(opened.json.worktree, { [`${MAP}/features/cli-summary.md`]: '# changed\n', 'AGENTS.md': '# edited\n' }, 'docs: map and more');
  const closed = close(opened);
  assert.equal(closed.status, 1);
  assert.equal(closed.stderr.trim(), `blocked: map commit outside ${MAP}: AGENTS.md`);
  assert.deepEqual(snapshot(ws), before);
});

test('a resumed run opens at the item branch and keeps its earlier map commit', (t) => {
  const ws = workspace(t);
  const first = open(ws);
  const candidate = commitFiles(first.json.worktree, { [`${MAP}/features/cli-summary.md`]: '# changed\n' }, 'docs: map');
  close(first);

  const again = open(ws);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(again.json.base, ws.homeHead);
  assert.equal(git(again.json.worktree, 'rev-parse', 'HEAD'), candidate);
  assert.deepEqual(close(again).json, { map: 'changed', branch: BRANCH, base: ws.homeHead, candidate });
});
