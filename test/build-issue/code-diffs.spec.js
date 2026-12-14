import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { commitFiles, homeWorkspace, MAP } from '../helpers/product-map-fixture.js';

// build-issue reconciles a home product map against the code diffs of every changed repo at once
// (MEI-302: AC1). The script turns `<repo>@<base>..<head>: <path>` lines into repo-qualified changed
// files and the map features they touch.

const CODE_DIFFS = fileURLToPath(new URL('../../src/skills/sdlc/atomic/build-issue/scripts/code-diffs.mjs', import.meta.url));

function workspace(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'katana-code-diffs-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { ...homeWorkspace(join(root, 'team')), io: root };
}

/** Commits `files` on a new branch of a linked repo's clone; returns `<repo>@<base>..<head>: <path>`. */
function change(repo, files) {
  const head = commitFiles(repo.path, files, 'feat: change');
  return `${repo.name}@${repo.head}..${head}: ${repo.path}`;
}

const run = (...args) => {
  const res = spawnSync(process.execPath, [CODE_DIFFS, ...args], { encoding: 'utf8' });
  return { ...res, json: res.status === 0 ? JSON.parse(res.stdout) : null };
};

test('AC1: a code diff in one repo touches the map features that name its changed files, qualified by repo', (t) => {
  const ws = workspace(t);
  const line = change(ws.shop, { 'src/cli.mjs': '// changed\n' });
  const res = run('--map', join(ws.home, MAP), '--diffs', line);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.json.changed, ['shop:src/cli.mjs']);
  assert.deepEqual(res.json.touched, [
    { id: 'cli-summary', file: 'features/cli-summary.md', reasons: ['entry point shop:src/cli.mjs changed', 'source path shop:src/cli.mjs changed'] },
  ]);
});

test('AC1: diffs across repos are reconciled together, a shared dependency touching features on other surfaces', (t) => {
  const ws = workspace(t);
  const file = join(ws.io, 'diffs.md');
  writeFileSync(file, [`- ${change(ws.shop, { 'src/seed.mjs': '// changed\n' })}`, `- ${change(ws.payments, { 'src/charge.mjs': '// changed\n' })}`].join('\n'));
  const res = run('--map', join(ws.home, MAP), '--diffs', file);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.json.changed, ['shop:src/seed.mjs', 'payments:src/charge.mjs']);
  assert.deepEqual(
    res.json.touched.map((f) => [f.id, f.reasons]),
    [
      ['cli-summary', ['shared dependency shop:src/seed.mjs changed']],
      ['checkout-charge', ['shared dependency shop:src/seed.mjs changed', 'entry point payments:src/charge.mjs changed', 'source path payments:src/charge.mjs changed']],
    ],
  );
});

test('AC2: a diff that names no mapped file touches no feature', (t) => {
  const ws = workspace(t);
  const res = run('--map', join(ws.home, MAP), '--diffs', change(ws.shop, { 'docs/notes.md': 'notes\n' }));
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.json.changed, ['shop:docs/notes.md']);
  assert.deepEqual(res.json.touched, []);
});

test('code-diffs blocks when malformed, naming a repo the map does not list, or at a revision the path lacks', (t) => {
  const ws = workspace(t);
  const map = join(ws.home, MAP);
  assert.equal(run('--map', map, '--diffs', `shop ${ws.shop.path}`).stderr.trim(), 'blocked: code-diffs is malformed');
  assert.equal(run('--map', map, '--diffs', `shop@${ws.shop.head}: ${ws.shop.path}`).stderr.trim(), 'blocked: code-diffs is malformed');
  assert.equal(run('--map', map, '--diffs', `billing@a..b: ${ws.shop.path}`).stderr.trim(), 'blocked: unknown repository billing');
  assert.equal(
    run('--map', map, '--diffs', `shop@${ws.shop.head}..no-such-ref: ${ws.shop.path}`).stderr.trim(),
    'blocked: missing code diff shop: revision no-such-ref not found',
  );
  assert.equal(
    run('--map', map, '--diffs', `shop@${ws.shop.head}..${ws.shop.head}: ${join(ws.team, 'nowhere')}`).stderr.trim(),
    `blocked: missing code diff shop: not on disk: ${join(ws.team, 'nowhere')}`,
  );
});
