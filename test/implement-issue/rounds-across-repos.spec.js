import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { allowCycle } from '../helpers/decisions.js';

// One round history per work item across repos (MEI-303 AC4-AC6, MEI-334 AC1-AC6): every round
// pins the head of each changed repo, the initial round and three fix cycles are shared by all
// repos, a resumed run continues the active cycle, completion validates attempts.md against
// multi-repo pins and reports, and the route is one decision for the whole item.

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
  const seed = (round, pins, { findings = [], closed = 'none', remaining = 'none', origins = 'none', checks = 'pass', reviewSkipped = false } = {}) => {
    const attemptsPath = join(run, 'attempts.md');
    const existing = existsSync(attemptsPath) ? readFileSync(attemptsPath, 'utf8') : '# Review attempts\n';
    const [webPin, apiPin] = pins.map((p) => p.split('=')[1]);
    const hasOpenBlocker = findings.some((f) => f.verdict === 'open' && (f.severity === 'Important' || f.decisionNeeded));
    const outcome = reviewSkipped ? 'failed-before-review' : (checks !== 'pass' || hasOpenBlocker ? 'fix-cycle' : 'open-pr');
    const section = [
      '',
      `## Round ${round}`,
      `- Schedule: ${reviewSkipped ? 'skipped' : 'serial'}`,
      '- Worker limit: 1',
      `- Reviewed commits: ${pins.join(', ')}`,
      '- Verification: #1 dispatch=2026-12-17T10:00:00Z return=2026-12-17T10:01:00Z',
      `- Review: ${reviewSkipped ? 'skipped (checks failed before review)' : '#1 dispatch=2026-12-17T10:01:05Z return=2026-12-17T10:02:00Z'}`,
      `- Validation: ${reviewSkipped ? 'skipped (review skipped)' : '#1 dispatch=2026-12-17T10:02:05Z return=2026-12-17T10:02:30Z count=0'}`,
      `- Fixes: ${round === 0 ? 'skipped (initial round)' : '#1 dispatch=2026-12-17T09:50:00Z return=2026-12-17T09:59:00Z'}`,
      `- Closed IDs: ${closed}`,
      `- Remaining IDs: ${remaining}`,
      Array.isArray(origins)
        ? ['- New finding origins:', ...origins.map((line) => `  - ${line}`)].join('\n')
        : `- New finding origins: ${origins}`,
      '- Attempts: 0',
      '- Recurrences: 0',
      '- Duration: measured 120000ms',
      '- Tokens: unavailable (harness does not expose token usage)',
      `- Outcome: ${outcome}`,
      '',
    ].join('\n');
    writeFileSync(attemptsPath, existing + section, 'utf8');
    const verificationPath = file(`integrated-${round}.md`, integrated({ checks, web: webPin, api: apiPin }));
    const ledgerPath = file(`review-change-${round}.md`, renderLedger(findings));
    return { verificationPath, ledgerPath };
  };
  const completeRound = (round, pins, opts = {}) => {
    const { verificationPath, ledgerPath } = seed(round, pins, opts);
    const priorArgs = round > 0 && !opts.reviewSkipped ? ['--prior-ledger', join(run, `review-change-${round - 1}.md`)] : [];
    const ledgerArgs = opts.reviewSkipped ? [] : ['--ledger', ledgerPath];
    return read('complete', String(round), ...pins, '--verification', verificationPath, ...ledgerArgs, ...priorArgs);
  };
  return { run, call, read, file, seed, completeRound };
}

const heads = (n) => [`shop-web=${WEB[n]}`, `orders-api=${API[n]}`];

/** An integrated verify-change report: the handoff's checks by repo, then the journeys driven. */
const integrated = ({ checks = 'pass', handoff = 'pass', evidence = '| AC1 | evidence | cart total · commit x |', web = WEB[0], api = API[0] } = {}) => [
  '# Verification report', '', `Commit: ${CANDIDATE}`, 'Handoff: /run/handoff-0.md', '',
  '## Checks', `Handoff checks: ${handoff}`, '| Repo | Command | Exit | Result |', '|---|---|---|---|',
  '| shop-web | `node --test` | 0 | pass |',
  `| orders-api | \`sh test.sh\` | ${checks === 'pass' ? 0 : 1} | ${checks} |`, '',
  '## Participants', '| Repository | Role | Base | Revision | Checkout |', '|---|---|---|---|---|',
  `| shop-web | changed | ${'5'.repeat(40)} | ${web} | pinned |`,
  `| orders-api | changed | ${'6'.repeat(40)} | ${api} | pinned |`, '',
  '## Evidence', '| Criterion | Result | Where |', '|---|---|---|', evidence, '',
].join('\n');

const finding = (id, repo, revision, severity = 'Important') => ({
  id, axis: 'Correctness', severity, decisionNeeded: false, repo, revision, location: 'src/api.mjs:3',
  summary: 'Reads the old field.', evidence: 'Provider sends amount.', status: 'none', reason: '', verdict: 'open', round: 1,
});

test('AC4: one initial round and three fix cycles are shared by every repo, and a resumed run continues the active cycle', (t) => {
  const { run, call, read, completeRound } = harness(t);
  assert.deepEqual(read('begin', '0', ...heads(0)).active, { round: 0, commits: { 'shop-web': WEB[0], 'orders-api': API[0] } });
  completeRound(0, heads(0));
  allowCycle(run, 1, ...heads(1));
  read('begin', '1', ...heads(1));

  // The run is interrupted here and resumes: the cycle in progress is still the active one, with both heads.
  assert.deepEqual(read('status'), {
    completed: { round: 0, commits: { 'shop-web': WEB[0], 'orders-api': API[0] } },
    active: { round: 1, commits: { 'shop-web': WEB[1], 'orders-api': API[1] } },
    remaining: 2,
    pending: [],
  });
  assert.match(call('begin', '1', ...heads(1)).stderr, /resume the active round/);
  assert.match(call('begin', '2', ...heads(2)).stderr, /resume the active round/);

  // A cycle completes only with a verified head for every repo it began with.
  assert.match(call('complete', '1', `shop-web=${WEB[2]}`).stderr, /orders-api: no verified head/);
  completeRound(1, [`shop-web=${WEB[2]}`, `orders-api=${API[2]}`]);
  for (const n of [2, 3]) {
    allowCycle(run, n, ...heads(n));
    read('begin', String(n), ...heads(n));
    completeRound(n, heads(n));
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
  const { read, file, completeRound } = harness(t);
  read('begin', '0', ...heads(0));
  completeRound(0, heads(0));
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
  const { run, read, file, completeRound } = harness(t);
  for (const n of [0, 1, 2, 3]) {
    if (n > 0) allowCycle(run, n, ...heads(n));
    read('begin', String(n), ...heads(n));
    completeRound(n, heads(n));
  }
  const route = read('route', '--verification', file('integrated-3.md', integrated({ checks: 'fail' })));
  assert.equal(route.action, 'stop-before-publish');
  assert.equal(route.remaining, 0);
  assert.deepEqual(route.owners, { 'orders-api': { checks: ['check failed: sh test.sh (exit 1)'], findings: [] } });
});

test('every failure is routed: changes left by checks are unattributed', (t) => {
  const { read, file, completeRound } = harness(t);
  read('begin', '0', ...heads(0));
  completeRound(0, heads(0));
  const dirty = integrated().replace('Handoff checks: pass', 'Handoff checks: pass\nChecks left changes: dist/');
  const route = read('route', '--verification', file('dirty.md', dirty));
  assert.deepEqual(route.unattributed, ['checks left changes: dist/']);
});

test('AC6: evidence gaps alone open every PR of the item as a draft, with each gap named', (t) => {
  const { read, file, completeRound } = harness(t);
  read('begin', '0', ...heads(0));
  completeRound(0, heads(0));
  const accepted = file('accepted.md', renderLedger([{ ...finding('F1', 'shop-web', WEB[0], 'Nit') }]));
  const route = read('route', '--verification', file('gap.md', integrated({ evidence: '| Feature: checkout/charge | gap | payments not on disk · commit x |' })), '--ledger', accepted);
  assert.deepEqual([route.action, route.draft], ['open-pr', 'yes']);
  assert.deepEqual(route.gaps, ['Feature: checkout/charge: payments not on disk · commit x']);
  assert.deepEqual(route.owners, {});
});

test('MEI-334 AC1, AC3, AC4, AC5: multi-repo completion reconciles every repo pin against participants and reassessment matches across repo changes', (t) => {
  const { run, call, read, file, seed } = harness(t);
  read('begin', '0', ...heads(0));
  const f1 = finding('F1', 'shop-web', WEB[0]);
  const { verificationPath, ledgerPath } = seed(0, heads(0), {
    findings: [f1],
    remaining: 'F1',
    origins: ['F1: initial (review-change-0.md)'],
  });

  // Mismatched participant revision in integrated report must withhold round-0.complete
  const staleReport = file('stale-integrated.md', integrated({ web: WEB[1], api: API[0] }));
  const bad = call('complete', '0', ...heads(0), '--verification', staleReport, '--ledger', ledgerPath);
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /shop-web.*revision|pin/i);
  assert.equal(existsSync(join(run, 'round-0.complete')), false);

  // Missing ## Participants on multi-repo integrated report must also withhold round-0.complete
  const noParts = file('no-parts.md', integrated({ web: WEB[0], api: API[0] }).split('## Participants')[0] + '## Evidence\n| Criterion | Result | Where |\n|---|---|---|\n| AC1 | evidence | ok |\n');
  const badNoParts = call('complete', '0', ...heads(0), '--verification', noParts, '--ledger', ledgerPath);
  assert.notEqual(badNoParts.status, 0);
  assert.match(badNoParts.stderr, /Participants/i);
  assert.equal(existsSync(join(run, 'round-0.complete')), false);

  // Matching pins pass
  const ok = call('complete', '0', ...heads(0), '--verification', verificationPath, '--ledger', ledgerPath);
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(existsSync(join(run, 'round-0.complete')), true);

  // Multi-repo reassessment for cycle 2 matching across repo change (shop-web -> orders-api)
  const cycle1Report = file('integrated-1.md', integrated({ web: WEB[1], api: API[1] }));
  const existing = readFileSync(join(run, 'attempts.md'), 'utf8');
  writeFileSync(join(run, 'attempts.md'), existing + [
    '## Reassessment cycle 2',
    `- Pins: shop-web=${WEB[1]}, orders-api=${API[1]}`,
    '- Status: recurrence',
    '- Checked: round 0 and cycle 1 across shop-web and orders-api',
    '- Blockers: 1 -> 1',
    '- Growth: none; the same contract field disagreement recurs in the other repo',
    '- Simpler design: renaming the serializer field is the simplest shared fix',
    '',
    '### Recurrence · Order contract amount field',
    '- Prior: F1 (shop-web)',
    '- Current: F2 (orders-api)',
    '- Owners: shop-web, orders-api',
    `- Pins: shop-web=${WEB[1]}, orders-api=${API[1]}`,
    '- Root cause: Consumer and provider still disagree on field name.',
    '- Why prior fix failed: Updated shop-web only while orders-api serializer kept total.',
    '- Alternatives: Rename serializer in orders-api vs alias both fields.',
    '- Selected correction: Rename serializer field to amount and update consumer contract test.',
    '- Design: revised',
    '- Regression cases: Cross-repo contract test asserting amount across both repos.',
    '',
  ].join('\n'), 'utf8');

  const reassessed = call('reassess', '2', `shop-web=${WEB[1]}`, `orders-api=${API[1]}`, '--verification', cycle1Report, '--ledger', ledgerPath);
  assert.equal(reassessed.status, 0, reassessed.stderr + reassessed.stdout);
  assert.equal(JSON.parse(reassessed.stdout).valid, true);
});
