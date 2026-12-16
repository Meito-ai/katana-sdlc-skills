import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { advanceOrigin, driveProductMap, homeWorkspace, participantLines, renderProductReport } from '../helpers/product-map-fixture.js';

// A product map in a home repo, verified in `features-only` mode against pinned revisions of the
// code repos it spans (MEI-300: AC2, AC3, AC8).

const featurePlan = fileURLToPath(new URL('../../src/skills/sdlc/atomic/verify-behavior/scripts/feature-plan.mjs', import.meta.url));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function workspace(t, options) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'katana-participants-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const ws = homeWorkspace(join(root, 'team'), options);
  return { ...ws, io: root };
}

function run(cwd, ...args) {
  const res = spawnSync(process.execPath, [featurePlan, ...args], { cwd, encoding: 'utf8' });
  let json = null;
  try {
    json = JSON.parse(res.stdout);
  } catch {
    // not JSON
  }
  return { ...res, json };
}

const featuresOnly = (ws, participants, features = 'all') => [
  'plan', '--mode', 'features-only', '--features', features,
  '--output', join(ws.io, 'report.md'), '--evidence', join(ws.io, 'evidence'),
  ...(participants === undefined ? [] : ['--participants', participants]),
];

const worktreeCount = (repo) => git(repo, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length;

test('AC3: plan pins each participant at the full revision of its ref and lists the map repositories left unpinned', (t) => {
  const ws = workspace(t);
  const res = run(ws.home, ...featuresOnly(ws, participantLines([ws.shop])));
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.json.head, ws.homeHead, 'the map revision is the home commit');
  assert.deepEqual(res.json.participants.pinned, [{ name: 'shop', ref: 'origin/main', revision: ws.shop.head, repo: ws.shop.path }]);
  assert.deepEqual(res.json.participants.unpinned, [{ name: 'payments', reason: 'no participants line' }]);
});

test('AC3: a participants file works like inline text, and list markers are allowed', (t) => {
  const ws = workspace(t);
  const file = join(ws.io, 'participants.md');
  writeFileSync(file, `- ${participantLines([ws.shop])}\n- ${participantLines([ws.payments])}\n`);
  const res = run(ws.home, ...featuresOnly(ws, file));
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.json.participants.pinned.map((p) => [p.name, p.revision]), [['shop', ws.shop.head], ['payments', ws.payments.head]]);
  assert.deepEqual(res.json.participants.unpinned, []);
});

test('AC8: a participant that is not on disk or whose revision does not resolve is unpinned with its reason, not blocked', (t) => {
  const ws = workspace(t);
  const lines = [`shop@no-such-ref: ${ws.shop.path}`, `payments@origin/main: ${join(ws.team, 'payments-missing')}`].join('\n');
  const res = run(ws.home, ...featuresOnly(ws, lines));
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.json.participants.pinned, []);
  assert.deepEqual(res.json.participants.unpinned, [
    { name: 'shop', reason: 'revision no-such-ref not found' },
    { name: 'payments', reason: `not on disk: ${join(ws.team, 'payments-missing')}` },
  ]);
});

test('participants block when malformed, naming a repository the map does not list, or outside features-only', (t) => {
  const ws = workspace(t);
  const firstLine = (res) => res.stderr.trim().split('\n')[0];
  assert.equal(firstLine(run(ws.home, ...featuresOnly(ws, `shop ${ws.shop.path}`))), 'blocked: participants is malformed');
  assert.equal(firstLine(run(ws.home, ...featuresOnly(ws, `billing@main: ${ws.shop.path}`))), 'blocked: unknown participant billing');
  assert.equal(
    firstLine(run(ws.home, ...featuresOnly(ws, `shop@main: ${ws.shop.path}\nshop@main: ${ws.shop.path}`))),
    'blocked: participants is malformed',
  );
  const combined = run(ws.home, 'plan', '--mode', 'combined', '--output', join(ws.io, 'r.md'), '--participants', participantLines([ws.shop]));
  assert.equal(firstLine(combined), 'blocked: invalid mode');
});

test('AC3: pin opens a clean detached worktree per participant outside every checkout, and release removes them', (t) => {
  const ws = workspace(t);
  const res = run(ws.home, 'pin', '--participants', participantLines([ws.shop, ws.payments]));
  assert.equal(res.status, 0, res.stderr);
  const { dir, pins } = res.json;
  assert.deepEqual(pins.map((p) => p.name), ['shop', 'payments']);
  for (const pin of pins) {
    assert.ok(pin.worktree.startsWith(dir), 'pins live in the run directory');
    assert.equal(git(pin.worktree, 'rev-parse', 'HEAD'), pin.revision);
    assert.equal(git(pin.worktree, 'status', '--porcelain'), '');
  }
  assert.equal(git(ws.shop.path, 'branch', '--show-current'), 'main', 'the code checkout is not moved');
  assert.equal(worktreeCount(ws.shop.path), 2);

  const released = run(ws.home, 'release', '--pins', dir);
  assert.equal(released.status, 0, released.stderr);
  assert.equal(worktreeCount(ws.shop.path), 1);
  assert.equal(worktreeCount(ws.payments.path), 1);
  assert.equal(existsSync(dir), false);
});

test('pin leaves nothing behind when a worktree cannot be added', (t) => {
  const ws = workspace(t);
  const lockedDir = join(ws.payments.path, '.git', 'worktrees');
  writeFileSync(lockedDir, 'not a directory');
  const res = run(ws.home, 'pin', '--participants', participantLines([ws.shop, ws.payments]));
  assert.notEqual(res.status, 0);
  assert.equal(worktreeCount(ws.shop.path), 1, 'the shop worktree opened first is removed again');
});

test('confirm blocks when a pinned participant changed during the run', (t) => {
  const ws = workspace(t);
  const { dir, pins } = run(ws.home, 'pin', '--participants', participantLines([ws.shop])).json;
  t.after(() => run(ws.home, 'release', '--pins', dir));
  const confirm = () => run(ws.home, 'confirm', '--head', ws.homeHead, '--output', join(ws.io, 'report.md'), '--pins', dir);
  assert.equal(confirm().status, 0, confirm().stderr);
  writeFileSync(join(pins[0].worktree, 'src/cli.mjs'), '// changed during the run\n');
  const res = confirm();
  assert.equal(res.status, 1);
  assert.equal(res.stderr.trim().split('\n')[0], 'blocked: uncommitted changes');
  assert.match(res.stderr, /participant shop changed/);
});

test('AC8: a pinned dependency that cannot start leaves its case a gap naming the obstacle, and its pin is released', (t) => {
  const ws = workspace(t);
  const broken = advanceOrigin(ws.payments, {
    'src/charge.mjs': "console.error('payments doctor failed: ledger unavailable');\nprocess.exit(1);\n",
  }, 'chore: break payments');
  git(ws.payments.path, 'fetch', '-q', 'origin');
  const lines = participantLines([ws.shop, ws.payments]);
  const plan = run(ws.home, ...featuresOnly(ws, lines)).json;
  assert.equal(plan.participants.pinned.find((p) => p.name === 'payments').revision, broken);

  const pinned = run(ws.home, 'pin', '--participants', lines).json;
  const { rows, dataDir } = driveProductMap({
    features: plan.features,
    pins: Object.fromEntries(pinned.pins.map((p) => [p.name, p.worktree])),
    evidenceDir: join(ws.io, 'evidence'),
  });
  assert.equal(run(ws.home, 'release', '--pins', pinned.dir).status, 0);

  assert.ok(rows.some((r) => /^\| Feature: cli-summary\/summary-counts \| evidence \|/.test(r)));
  assert.ok(rows.some((r) => /^\| Feature: checkout-charge\/charge-pending \| gap \| repository payments cannot start: payments doctor failed: ledger unavailable/.test(r)), rows.join('\n'));
  assert.equal(existsSync(dataDir), false);
  assert.equal(worktreeCount(ws.payments.path), 1);
});

test('AC2, AC3, AC8: a journey across repos runs at the pinned revisions; an unavailable dependency is a named gap, and the run tears down what it created', (t) => {
  const ws = workspace(t, { payments: false });
  const lines = participantLines([ws.shop]);
  const plan = run(ws.home, ...featuresOnly(ws, lines));
  assert.equal(plan.status, 0, plan.stderr);
  assert.deepEqual(plan.json.participants.unpinned, [{ name: 'payments', reason: 'no participants line' }]);

  const pinned = run(ws.home, 'pin', '--participants', lines).json;
  const pins = Object.fromEntries(pinned.pins.map((p) => [p.name, p.worktree]));
  const evidenceDir = join(ws.io, 'evidence');
  const { rows, dataDir } = driveProductMap({ features: plan.json.features, pins, evidenceDir });
  const confirmed = run(ws.home, 'confirm', '--head', plan.json.head, '--output', join(ws.io, 'report.md'), '--evidence', evidenceDir, '--pins', pinned.dir);
  assert.equal(confirmed.status, 0, confirmed.stderr);
  assert.equal(run(ws.home, 'release', '--pins', pinned.dir).status, 0);

  const report = renderProductReport({
    head: plan.json.head,
    evidenceDir,
    rows,
    participants: [
      ...plan.json.participants.pinned.map((p) => ({ name: p.name, revision: p.revision })),
      ...plan.json.participants.unpinned.map((p) => ({ name: p.name, revision: 'unavailable', checkout: p.reason })),
    ],
  });
  assert.match(report, new RegExp(`^Map: docs/verification at ${ws.homeHead}$`, 'm'), 'the report names the map revision');
  assert.match(report, new RegExp(`^\\| shop \\| ${ws.shop.head} \\|`, 'm'), 'and every participating code revision');
  assert.match(report, /^\| Feature: cli-summary\/summary-counts \| evidence \|/m);
  assert.match(report, /^\| Feature: checkout-charge\/charge-pending \| gap \| repository payments unavailable/m, 'the gap names its case and obstacle');
  assert.equal(existsSync(dataDir), false, 'the isolated data is removed');
  assert.equal(worktreeCount(ws.shop.path), 1, 'the pinned worktree is removed');
  assert.ok(existsSync(join(evidenceDir, 'cli-summary--summary-counts.txt')), 'evidence stays readable');
  assert.match(readFileSync(join(evidenceDir, 'cli-summary--summary-counts.txt'), 'utf8'), /Orders: 2 \| Paid: 1/);
});
