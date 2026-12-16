import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildWorker, rebuild, UPDATED_SUMMARY, verifierWorker } from '../helpers/integrated-fixture.js';
import { MAP, MAP_FILES } from '../helpers/product-map-fixture.js';

// Integrated verification of one work item across repos on an independent worker: verify-change's
// plan reads the map at its own base and candidate in the home, selects affected journeys from both
// versions with the code diffs of every changed repo, and pins every participant at its handed-off
// revision (MEI-302: AC3, AC4, AC6, AC7).

const SCRIPTS = new URL('../../src/skills/sdlc/atomic/verify-behavior/scripts/', import.meta.url);
const FEATURE_PLAN = fileURLToPath(new URL('feature-plan.mjs', SCRIPTS));
const HANDOFF = fileURLToPath(new URL('handoff.mjs', SCRIPTS));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const CHARGE = `${MAP}/features/checkout-charge.md`;

function root(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'katana-integrated-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Worker B: resolves the handoff, and checks the home out detached at the map candidate. */
function verifier(dir, built, options) {
  const worker = verifierWorker(dir, built, options);
  const resolved = JSON.parse(spawnSync(process.execPath, [HANDOFF, 'resolve', '--handoff', built.handoff, '--workspace', worker.bindings], { encoding: 'utf8' }).stdout);
  const home = join(worker.dir, 'verify-home');
  git(worker.home, 'worktree', 'add', '-q', '--detach', home, resolved.map?.candidate ?? 'HEAD');
  const io = join(worker.dir, 'io');
  mkdirSync(io, { recursive: true });
  return { ...worker, resolved, verifyHome: home, io };
}

function plan(cwd, args) {
  const res = spawnSync(process.execPath, [FEATURE_PLAN, 'plan', ...args], { cwd, encoding: 'utf8' });
  return { ...res, json: res.status === 0 ? JSON.parse(res.stdout) : null, blocked: res.stderr.trim().split('\n')[0] };
}

const integrated = (w, built, extra = []) =>
  plan(w.verifyHome, [
    '--mode', 'e2e-only', '--handoff', built.handoff, '--participants', w.resolved.participants,
    '--output', join(w.io, 'report.md'), '--evidence', join(w.io, 'evidence'), ...extra,
  ]);

const reasons = (res) => Object.fromEntries(res.json.affected.map((f) => [f.id, f.reasons]));

test('AC3: with an unchanged map, the plan compares it at the handed-off base and selects journeys by the qualified code diff', (t) => {
  const dir = root(t);
  const built = buildWorker(dir);
  const w = verifier(dir, built);
  const res = integrated(w, built);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.json.head, built.map.candidate);
  assert.equal(res.json.baseSha, built.map.base);
  assert.deepEqual(res.json.changedFiles, ['shop:src/cli.mjs']);
  assert.equal(res.json.mapComparison.baseline, 'compared');
  assert.deepEqual(res.json.mapComparison.changes, []);
  assert.deepEqual(reasons(res), {
    'cli-summary': ['source path shop:src/cli.mjs changed', 'entry point shop:src/cli.mjs changed'],
  });
  assert.deepEqual(res.json.participants, {
    pinned: [
      { name: 'shop', ref: built.shopHead, revision: built.shopHead, repo: w.shop },
      { name: 'payments', ref: built.ws.payments.head, revision: built.ws.payments.head, repo: w.payments },
    ],
    unpinned: [],
  });
});

test('AC3, AC4: a map update in its own history is compared with its base, and journeys come from both versions', (t) => {
  const dir = root(t);
  const built = buildWorker(dir, {
    shopFiles: { 'src/seed.mjs': '// seeds a refunded order\n' },
    mapFiles: { [`${MAP}/features/cli-summary.md`]: UPDATED_SUMMARY },
  });
  const w = verifier(dir, built);
  const res = integrated(w, built);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.json.baseSha, built.map.base);
  assert.notEqual(res.json.head, res.json.baseSha);
  assert.deepEqual(res.json.changedFiles, [`${MAP}/features/cli-summary.md`, 'shop:src/seed.mjs']);
  const changed = res.json.mapComparison.changes.find((c) => c.kind === 'assertion-changed');
  assert.equal(changed.requiresAuthorization, true);
  assert.equal(changed.base.assertions, 'Process exits 0 and stdout equals `Orders: 2 | Paid: 1`.');
  assert.deepEqual(reasons(res), {
    'cli-summary': ['feature file features/cli-summary.md changed', 'shared dependency shop:src/seed.mjs changed', 'expectation changed: assertion-changed summary-counts'],
    'checkout-charge': ['shared dependency shop:src/seed.mjs changed'],
  });
});

test('AC4: a feature the candidate map drops keeps its base cases, selected from the base map by the code diff', (t) => {
  const dir = root(t);
  const readme = MAP_FILES[`${MAP}/README.md`].replace(/^\| checkout-charge .*\n/m, '');
  const built = buildWorker(dir, { shopFiles: { 'src/seed.mjs': '// changed\n' }, mapFiles: { [CHARGE]: null, [`${MAP}/README.md`]: readme } });
  const w = verifier(dir, built);
  const res = integrated(w, built);
  assert.equal(res.status, 0, res.stderr);
  const removed = res.json.mapComparison.changes.find((c) => c.kind === 'feature-removed');
  assert.deepEqual(removed, { kind: 'feature-removed', feature: 'checkout-charge', base: { file: 'features/checkout-charge.md', cases: ['charge-pending'] }, requiresAuthorization: true });
  const charge = res.json.affected.find((f) => f.id === 'checkout-charge');
  assert.deepEqual(charge.cases, ['charge-pending']);
  assert.deepEqual(charge.reasons, [
    'feature file features/checkout-charge.md changed (base map)',
    'shared dependency shop:src/seed.mjs changed (base map)',
    'expectation changed: feature-removed',
  ]);
});

test('AC7: with no map configured, the plan pins every participant and selects no journey', (t) => {
  const dir = root(t);
  const built = buildWorker(dir, { withMap: false });
  const w = verifier(dir, built);
  const res = integrated(w, built);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.json.pack.status, 'none');
  assert.deepEqual(res.json.affected, []);
  assert.deepEqual(res.json.participants.pinned.map((p) => p.name), ['shop', 'payments']);
});

test('R4: a dependency this worker lacks is unpinned, so its journeys can be recorded as gaps', (t) => {
  const dir = root(t);
  const built = buildWorker(dir);
  const w = verifier(dir, built, { payments: false });
  const res = integrated(w, built);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.json.participants.unpinned, [{ name: 'payments', reason: 'no participants line' }]);
});

test('R4: a dependency the build worker lacked stays unpinned with its handed-off reason, even given a line', (t) => {
  const dir = root(t);
  const built = buildWorker(dir, { payments: false });
  const w = verifier(dir, built, { payments: false });
  const elsewhere = join(dir, 'payments-here');
  git(dir, 'init', '-q', elsewhere);
  const res = integrated({ ...w, resolved: { participants: `${w.resolved.participants}\npayments@HEAD: ${elsewhere}` } }, built);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.json.participants.unpinned, [{ name: 'payments', reason: 'not on disk' }]);
  assert.deepEqual(res.json.participants.pinned.map((p) => p.name), ['shop']);
});

test('AC5: the plan refuses a home or a participant that is not at the handed-off revision', (t) => {
  const dir = root(t);
  const built = buildWorker(dir, { mapFiles: { [`${MAP}/features/cli-summary.md`]: UPDATED_SUMMARY } });
  const w = verifier(dir, built);
  git(w.verifyHome, 'checkout', '-q', '--detach', built.map.base);
  assert.equal(integrated(w, built).blocked, `blocked: handoff mismatch: home at ${built.map.base}, map candidate ${built.map.candidate}`);
  git(w.verifyHome, 'checkout', '-q', '--detach', built.map.candidate);

  const stale = w.resolved.participants.replace(`shop@${built.shopHead}`, `shop@${built.shopBase}`);
  assert.equal(integrated({ ...w, resolved: { participants: stale } }, built).blocked, `blocked: handoff mismatch: shop pinned at ${built.shopBase}, handoff head ${built.shopHead}`);
  const noShop = w.resolved.participants.split('\n').filter((l) => !l.startsWith('shop@')).join('\n');
  assert.equal(integrated({ ...w, resolved: { participants: noShop } }, built).blocked, 'blocked: handoff mismatch: shop not pinned');
});

test('a handoff only drives an e2e-only plan', (t) => {
  const dir = root(t);
  const built = buildWorker(dir);
  const w = verifier(dir, built);
  for (const mode of ['combined', 'features-only']) {
    const res = plan(w.verifyHome, ['--mode', mode, '--handoff', built.handoff, '--participants', w.resolved.participants, '--features', 'all', '--output', join(w.io, 'r.md'), '--evidence', join(w.io, 'e')]);
    assert.equal(res.blocked, 'blocked: invalid mode');
  }
});

/** A previous integrated report on `head`, its participants and one evidence row per mapped case. */
function previousReport(w, built, { participants }) {
  const evidence = join(w.io, 'evidence-0');
  mkdirSync(evidence, { recursive: true });
  const row = (feature, kase) => {
    const artifact = join(evidence, `${feature}--${kase}.txt`);
    writeFileSync(artifact, 'exit=0\n');
    return `| Feature: ${feature}/${kase} | evidence | ${feature}/${kase} · held · \`${artifact}\` · commit ${built.map.candidate} |`;
  };
  const file = join(w.io, 'previous.md');
  writeFileSync(file, [
    '# Verification report', '', `Commit: ${built.map.candidate}`, `Map: ${MAP} at ${built.map.candidate}`, '',
    '## Participants', '| Repository | Role | Base | Revision | Checkout |', '|---|---|---|---|---|',
    ...participants.map(([name, revision, checkout]) => `| ${name} | ${name === 'shop' ? 'changed' : 'unchanged'} | | ${revision} | ${checkout} |`),
    `| home | map | ${built.map.base} | ${built.map.candidate} | checkout |`, '',
    '## Evidence', `Evidence: ${evidence}`, '| Criterion | Result | Where |', '|---|---|---|',
    row('cli-summary', 'summary-counts'), row('checkout-charge', 'charge-pending'), '| AC1 | evidence | fallback · held · `' + join(evidence, 'cli-summary--summary-counts.txt') + '` |',
    '| AC3 | not user-visible | internal |', '',
  ].join('\n'));
  return file;
}

const recheck = (res) => Object.fromEntries(res.json.recheck.cases.map((c) => [c.criterion, [c.action, c.reason]]));

test('AC6: a changed code revision reruns the journeys its diff touches and carries the rest forward', (t) => {
  const dir = root(t);
  const built = buildWorker(dir);
  const first = verifier(dir, built);
  const previous = previousReport(first, built, { participants: [['shop', built.shopHead, 'pinned'], ['payments', built.ws.payments.head, 'pinned']] });
  const before = built.shopHead;
  rebuild(built, { shopFiles: { 'src/cli.mjs': '// paid total, fixed\n' } });
  git(first.shop, 'fetch', '-q');
  const w = { ...first, resolved: { participants: `shop@${built.shopHead}: ${first.shop}\npayments@${built.ws.payments.head}: ${first.payments}` } };
  const res = integrated(w, built, ['--previous-evidence', previous]);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(recheck(res), {
    'Feature: cli-summary/summary-counts': ['rerun', 'source path shop:src/cli.mjs changed; entry point shop:src/cli.mjs changed'],
    'Feature: checkout-charge/charge-pending': ['carry-forward', `expectation, recipe, source paths, shared dependencies, environment, and artifact unchanged since ${built.map.candidate}`],
    AC1: ['rerun', `cannot confirm unmapped criterion unaffected by changes since ${built.map.candidate}`],
    AC3: ['rerun', `code changed since ${built.map.candidate}; confirm criterion remains internal-only`],
  });
  assert.ok(before !== built.shopHead);
});

test('AC6: a moved dependency revision, or one that was not pinned before, reruns the journeys that need it', (t) => {
  const dir = root(t);
  const built = buildWorker(dir);
  const first = verifier(dir, built);
  const previous = previousReport(first, built, { participants: [['shop', built.shopHead, 'pinned'], ['payments', built.ws.payments.head, 'pinned']] });
  rebuild(built, { paymentsFiles: { 'src/charge.mjs': '// charges twice\n' } });
  git(first.payments, 'fetch', '-q');
  const w = { ...first, resolved: { participants: `shop@${built.shopHead}: ${first.shop}\npayments@${built.paymentsHead}: ${first.payments}` } };
  const res = integrated(w, built, ['--previous-evidence', previous]);
  assert.equal(res.status, 0, res.stderr);
  const cases = recheck(res);
  assert.deepEqual(cases['Feature: checkout-charge/charge-pending'], ['rerun', 'source path payments:src/charge.mjs changed; entry point payments:src/charge.mjs changed']);
  assert.equal(cases['Feature: cli-summary/summary-counts'][0], 'carry-forward');

  const unpinnedBefore = previousReport(first, built, { participants: [['shop', built.shopHead, 'pinned'], ['payments', 'unavailable', 'not on disk']] });
  const again = recheck(integrated(w, built, ['--previous-evidence', unpinnedBefore]));
  assert.deepEqual(again['Feature: checkout-charge/charge-pending'], ['rerun', 'participant payments cannot be confirmed: unavailable before']);
  assert.equal(again['Feature: cli-summary/summary-counts'][0], 'carry-forward');

  const sameRevisions = previousReport(first, built, { participants: [['shop', built.shopHead, 'pinned']] });
  const missing = recheck(integrated(w, built, ['--previous-evidence', sameRevisions]));
  assert.equal(missing.AC3[0], 'rerun', 'a participant the previous report does not list leaves no internal-only result confirmed');
});
