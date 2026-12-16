import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';

// One round history per work item across repos (MEI-303 AC4-AC6): every round pins the head of each
// changed repo, the initial round and three fix cycles are shared by all repos, a resumed run continues
// the active cycle, and the route is one decision for the whole item with each failure's owning repo.

const script = fileURLToPath(new URL('../../src/skills/sdlc/flows/implement-issue/scripts/rounds.mjs', import.meta.url));
const WEB = ['a', 'c', 'e', '1', '3'].map((c) => c.repeat(40));
const API = ['b', 'd', 'f', '2', '4'].map((c) => c.repeat(40));
const CANDIDATE = '9'.repeat(40);

function harness(t) {
  const run = mkdtempSync(join(tmpdir(), 'katana-item-rounds-'));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  const call = (command, ...args) => spawnSync(process.execPath, [script, command, run, ...args], { encoding: 'utf8' });
  const read = (command, ...args) => {
    const result = call(command, ...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const file = (name, text) => {
    writeFileSync(join(run, name), text);
    return join(run, name);
  };
  return { run, call, read, file };
}

const heads = (n) => [`shop-web=${WEB[n]}`, `orders-api=${API[n]}`];

/** An integrated verify-change report: the handoff's checks by repo, then the journeys driven. */
const integrated = ({ checks = 'pass', handoff = 'pass', evidence = '| AC1 | evidence | cart total · commit x |' } = {}) => [
  '# Verification report', '', `Commit: ${CANDIDATE}`, 'Handoff: /run/handoff-0.md', '',
  '## Checks', `Handoff checks: ${handoff}`, '| Repo | Command | Exit | Result |', '|---|---|---|---|',
  '| shop-web | `node --test` | 0 | pass |',
  `| orders-api | \`sh test.sh\` | ${checks === 'pass' ? 0 : 1} | ${checks} |`, '',
  '## Participants', '| Repository | Role | Base | Revision | Checkout |', '|---|---|---|---|---|',
  `| shop-web | changed | ${'5'.repeat(40)} | ${WEB[0]} | pinned |`, '',
  '## Evidence', '| Criterion | Result | Where |', '|---|---|---|', evidence, '',
].join('\n');

const finding = (id, repo, revision, severity = 'Important') => ({
  id, axis: 'Correctness', severity, decisionNeeded: false, repo, revision, location: 'src/api.mjs:3',
  summary: 'Reads the old field.', evidence: 'Provider sends amount.', status: 'none', reason: '', verdict: 'open', round: 1,
});

test('AC4: one initial round and three fix cycles are shared by every repo, and a resumed run continues the active cycle', (t) => {
  const { call, read } = harness(t);
  assert.deepEqual(read('begin', '0', ...heads(0)).active, { round: 0, commits: { 'shop-web': WEB[0], 'orders-api': API[0] } });
  read('complete', '0', ...heads(0));
  read('begin', '1', ...heads(1));

  // The run is interrupted here and resumes: the cycle in progress is still the active one, with both heads.
  assert.deepEqual(read('status'), {
    completed: { round: 0, commits: { 'shop-web': WEB[0], 'orders-api': API[0] } },
    active: { round: 1, commits: { 'shop-web': WEB[1], 'orders-api': API[1] } },
    remaining: 2,
  });
  assert.match(call('begin', '1', ...heads(1)).stderr, /resume the active round/);
  assert.match(call('begin', '2', ...heads(2)).stderr, /resume the active round/);

  // A cycle completes only with a verified head for every repo it began with.
  assert.match(call('complete', '1', `shop-web=${WEB[2]}`).stderr, /orders-api: no verified head/);
  read('complete', '1', `shop-web=${WEB[2]}`, `orders-api=${API[2]}`);
  for (const n of [2, 3]) {
    read('begin', String(n), ...heads(n));
    read('complete', String(n), ...heads(n));
  }
  assert.equal(read('status').remaining, 0);
  assert.match(call('begin', '4', ...heads(4)).stderr, /limit/);
});

test('AC4: a round pins one plain commit or named repo heads, never both', (t) => {
  const { call } = harness(t);
  assert.match(call('begin', '0', WEB[0], `orders-api=${API[0]}`).stderr, /named repo heads or one commit/);
  assert.match(call('begin', '0', 'orders-api=abc').stderr, /full commit SHA/);
  assert.match(call('begin', '0').stderr, /expected a round number and its pinned commits/);
});

test('AC5: a failed check in one repo, an observed regression or an open finding is one fix cycle for the item, naming each owner', (t) => {
  const { read, file } = harness(t);
  read('begin', '0', ...heads(0));
  read('complete', '0', ...heads(0));
  const ledger = file('review-change-0.md', renderLedger([finding('F1', 'shop-web', WEB[0]), finding('F2', 'orders-api', API[0], 'Nit')]));

  const failedCheck = read('route', '--verification', file('integrated-0.md', integrated({ checks: 'fail' })), '--ledger', ledger);
  assert.equal(failedCheck.action, 'fix-cycle');
  assert.equal(failedCheck.nextRound, 1);
  assert.deepEqual(failedCheck.owners, {
    'orders-api': { checks: ['check failed: sh test.sh (exit 1)'], findings: [] },
    'shop-web': { checks: [], findings: ['F1: Reads the old field.'] },
  });

  const regression = read('route', '--verification', file('regressed.md', integrated({ evidence: '| Feature: cart/total | fail | Paid: 2 · commit x |' })));
  assert.deepEqual(regression.failures, ['Feature: cart/total: Paid: 2 · commit x']);
  assert.deepEqual(regression.unattributed, ['Feature: cart/total: Paid: 2 · commit x']);

  const rejected = read('route', '--verification', file('rejected.md', integrated({ handoff: 'rejected: orders-api' })));
  assert.ok(rejected.failures.includes('handoff checks: rejected: orders-api'));
});

test('AC5: at the cap a remaining failure in any repo withholds publication for the whole item', (t) => {
  const { read, file } = harness(t);
  for (const n of [0, 1, 2, 3]) {
    read('begin', String(n), ...heads(n));
    read('complete', String(n), ...heads(n));
  }
  const route = read('route', '--verification', file('integrated-3.md', integrated({ checks: 'fail' })));
  assert.equal(route.action, 'stop-before-publish');
  assert.equal(route.remaining, 0);
  assert.deepEqual(route.owners, { 'orders-api': { checks: ['check failed: sh test.sh (exit 1)'], findings: [] } });
});

test('every failure is routed: changes left by checks are unattributed', (t) => {
  const { read, file } = harness(t);
  read('begin', '0', ...heads(0));
  read('complete', '0', ...heads(0));
  const dirty = integrated().replace('Handoff checks: pass', 'Handoff checks: pass\nChecks left changes: dist/');
  const route = read('route', '--verification', file('dirty.md', dirty));
  assert.deepEqual(route.unattributed, ['checks left changes: dist/']);
});

test('AC6: evidence gaps alone open every PR of the item as a draft, with each gap named', (t) => {
  const { read, file } = harness(t);
  read('begin', '0', ...heads(0));
  read('complete', '0', ...heads(0));
  const accepted = file('accepted.md', renderLedger([{ ...finding('F1', 'shop-web', WEB[0], 'Nit') }]));
  const route = read('route', '--verification', file('gap.md', integrated({ evidence: '| Feature: checkout/charge | gap | payments not on disk · commit x |' })), '--ledger', accepted);
  assert.deepEqual([route.action, route.draft], ['open-pr', 'yes']);
  assert.deepEqual(route.gaps, ['Feature: checkout/charge: payments not on disk · commit x']);
  assert.deepEqual(route.owners, {});
});
