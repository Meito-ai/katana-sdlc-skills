import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  BUDGET_SCOPES,
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_CODEX_MODEL,
  checkBudgetFit,
  estimateCostFromTokens,
  estimateScenarioCost,
  readMonthlyLedger,
  recordMonthlySpend,
  reconcileMonthlyLedger,
  resolveTimeoutSpend,
  lockMonthlyLedger,
  resolveTrialMatrix,
  summarizeCosts,
  validateModelSelection,
} from '../../eval/policy.js';

describe('eval policy: pinned models and risk trial matrix', () => {
  test('pins Codex to gpt-6.1-terra and Claude to claude-sonnet-5-5 and rejects flagship or auto-upgrade aliases', () => {
    assert.equal(DEFAULT_CODEX_MODEL, 'gpt-6.1-terra');
    assert.equal(DEFAULT_CLAUDE_MODEL, 'claude-sonnet-5-5');

    assert.deepEqual(validateModelSelection({ runner: 'codex' }), {
      runner: 'codex',
      model: 'gpt-6.1-terra',
    });
    assert.deepEqual(validateModelSelection({ runner: 'claude' }), {
      runner: 'claude',
      model: 'claude-sonnet-5-5',
    });

    // Rejects flagship models and unpinned auto-upgrade aliases
    for (const bad of [
      { runner: 'claude', model: 'claude-opus-4-6' },
      { runner: 'claude', model: 'opus' },
      { runner: 'claude', model: 'sonnet' },
      { runner: 'claude', model: 'latest' },
      { runner: 'codex', model: 'gpt-6.1-pro' },
      { runner: 'codex', model: 'o3' },
      { runner: 'codex', model: 'auto' },
      { runner: 'codex', model: 'latest' },
    ]) {
      assert.throws(() => validateModelSelection(bad), /pinned|flagship|upgrade|allowed/i, `should reject ${JSON.stringify(bad)}`);
    }
  });

  test('computes risk-based trial counts for ordinary, comprehensive, pilot, and diagnostic modes', () => {
    assert.deepEqual(resolveTrialMatrix({ risk: 'standard', mode: 'standard' }), [
      { runner: 'claude', model: 'claude-sonnet-5-5', trials: 1 },
    ]);
    assert.deepEqual(resolveTrialMatrix({ risk: 'high', mode: 'standard' }), [
      { runner: 'claude', model: 'claude-sonnet-5-5', trials: 3 },
    ]);
    assert.deepEqual(resolveTrialMatrix({ risk: 'critical', mode: 'standard' }), [
      { runner: 'claude', model: 'claude-sonnet-5-5', trials: 3 },
      { runner: 'codex', model: 'gpt-6.1-terra', trials: 1 },
    ]);

    // Comprehensive guarantees risk counts AND at least 1 trial on both models for every case
    assert.deepEqual(resolveTrialMatrix({ risk: 'standard', mode: 'comprehensive' }), [
      { runner: 'claude', model: 'claude-sonnet-5-5', trials: 1 },
      { runner: 'codex', model: 'gpt-6.1-terra', trials: 1 },
    ]);
    assert.deepEqual(resolveTrialMatrix({ risk: 'high', mode: 'comprehensive' }), [
      { runner: 'claude', model: 'claude-sonnet-5-5', trials: 3 },
      { runner: 'codex', model: 'gpt-6.1-terra', trials: 1 },
    ]);
    assert.deepEqual(resolveTrialMatrix({ risk: 'critical', mode: 'comprehensive' }), [
      { runner: 'claude', model: 'claude-sonnet-5-5', trials: 3 },
      { runner: 'codex', model: 'gpt-6.1-terra', trials: 1 },
    ]);

    // Diagnostic defaults to primary (Sonnet) and caps trials at 5 per variant
    assert.deepEqual(resolveTrialMatrix({ risk: 'standard', mode: 'diagnostic', diagnosticTrials: 5 }), [
      { runner: 'claude', model: 'claude-sonnet-5-5', trials: 5 },
    ]);
    assert.throws(() => resolveTrialMatrix({ risk: 'standard', mode: 'diagnostic', diagnosticTrials: 6 }), /5/);
  });

  test('defines exact target and ceiling budgets for all scopes', () => {
    assert.deepEqual(BUDGET_SCOPES['routine-pr'], { targetUsd: 0.25, ceilingUsd: 1.0 });
    assert.deepEqual(BUDGET_SCOPES.significant, { targetUsd: 1.0, ceilingUsd: 2.5 });
    assert.deepEqual(BUDGET_SCOPES.comprehensive, { targetUsd: 8.0, ceilingUsd: 15.0 });
    assert.deepEqual(BUDGET_SCOPES.pilot, { targetUsd: 2.5, ceilingUsd: 5.0 });
    assert.deepEqual(BUDGET_SCOPES.monthly, { targetUsd: 15.0, ceilingUsd: 25.0 });
  });

  test('preserves unknown costs explicitly and never counts null as zero', () => {
    assert.equal(estimateCostFromTokens({ model: 'gpt-6.1-terra', usage: null }), null);
    assert.equal(estimateCostFromTokens({ model: 'unknown-model', usage: { inputTokens: 100, outputTokens: 50 } }), null);

    const est = estimateCostFromTokens({
      model: 'gpt-6.1-terra',
      usage: { inputTokens: 10_000, cachedInputTokens: 2_000, outputTokens: 1_000 },
    });
    assert.ok(typeof est === 'number' && est > 0);

    const summary = summarizeCosts([
      { costUsd: 0.04, billingMode: 'subscription-estimate' },
      { costUsd: null, billingMode: 'subscription-estimate' },
      { costUsd: 0.02, billingMode: 'direct-api' },
    ]);
    assert.equal(summary.knownCostUsd, 0.06);
    assert.equal(summary.subscriptionEstimatedUsd, 0.04);
    assert.equal(summary.directApiUsd, 0.02);
    assert.equal(summary.unknownCount, 1);
    assert.equal(summary.verifiable, false);

    const allKnown = summarizeCosts([{ costUsd: 0.05, billingMode: 'subscription-estimate' }]);
    assert.equal(allKnown.unknownCount, 0);
    assert.equal(allKnown.verifiable, true);
  });

  test('checks scope and monthly ceilings and records monthly ledger spend', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-eval-ledger-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const ledgerPath = join(dir, 'monthly.json');

    const empty = readMonthlyLedger(ledgerPath, { now: new Date('2026-12-13T10:00:00Z') });
    assert.equal(empty.month, '2026-12');
    assert.equal(empty.totalEstimatedUsd, null);
    assert.ok(empty.unknownCount > 0);

    recordMonthlySpend(ledgerPath, {
      now: new Date('2026-12-13T10:05:00Z'),
      scope: 'pilot',
      knownCostUsd: 3.25,
      subscriptionEstimatedUsd: 3.25,
      directApiUsd: 0,
      unknownCount: 0,
      runId: 'pilot-1',
    });

    const loaded = readMonthlyLedger(ledgerPath, { now: new Date('2026-12-13T11:00:00Z') });
    assert.equal(loaded.totalEstimatedUsd, 3.25);

    const fitOk = checkBudgetFit({
      scope: 'routine-pr',
      estimatedRunUsd: 0.4,
      monthlySpentUsd: 3.25,
    });
    assert.equal(fitOk.fits, true);
    assert.equal(fitOk.exceedsTarget, true);
    assert.equal(fitOk.remainingScopeUsd, 0.6);
    assert.equal(fitOk.remainingMonthlyUsd, 21.35);

    const fitOverScope = checkBudgetFit({
      scope: 'routine-pr',
      estimatedRunUsd: 1.2,
      monthlySpentUsd: 3.25,
    });
    assert.equal(fitOverScope.fits, false);
    assert.match(fitOverScope.reason, /routine-pr ceiling/i);

    const fitOverMonthly = checkBudgetFit({
      scope: 'comprehensive',
      estimatedRunUsd: 6.0,
      monthlySpentUsd: 21.0,
    });
    assert.equal(fitOverMonthly.fits, false);
    assert.match(fitOverMonthly.reason, /monthly ceiling/i);

    assert.ok(estimateScenarioCost({ category: 'classification', model: 'gpt-6.1-terra' }) > 0);
  });
});

test('reconciliation counts identical December entries once and rejects missing, conflicting and interrupted history', t => {
  const dir = mkdtempSync(join(tmpdir(), 'katana-ledgers-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const paths = ['a', 'b', 'c'].map(name => join(dir, name));
  const now = new Date('2026-12-19T00:00:00Z');
  const spend = { now, runId: 'original', knownCostUsd: 17.23, subscriptionEstimatedUsd: 17.23 };
  for (const path of paths.slice(0, 2)) recordMonthlySpend(path, spend);
  recordMonthlySpend(paths[0], spend);
  const shared = readMonthlyLedger([paths[0], paths[0], paths[1]], { now });
  assert.equal(shared.totalEstimatedUsd, 17.23);
  assert.equal(shared.entries.length, 1);
  assert.equal(shared.unknownCount, 0);
  assert.ok(readMonthlyLedger(paths, { now }).unknownCount);
  recordMonthlySpend(paths[2], { ...spend, knownCostUsd: 19, subscriptionEstimatedUsd: 19 });
  assert.match(readMonthlyLedger(paths, { now }).issues.join(), /conflict.*original/);
  recordMonthlySpend(paths[0], { now, runId: 'unfinished', pending: true });
  assert.equal(readMonthlyLedger(paths[0], { now }).unknownCount, 1);
  const settled = { now, runId: 'unfinished', knownCostUsd: 0.1, subscriptionEstimatedUsd: 0.1 };
  recordMonthlySpend(paths[0], settled);
  recordMonthlySpend(paths[0], settled);
  assert.equal(readMonthlyLedger(paths[0], { now }).totalEstimatedUsd, 17.33);
  assert.equal(readMonthlyLedger(paths[0], { now }).unknownCount, 0);
});

test('only eligible December stabilization gets higher ceilings, never with unknown spend', () => {
  const args = { ticket: 'MEI-347', now: new Date('2026-12-31T23:59:59Z'), estimatedRunUsd: 50, monthlySpentUsd: 50 };
  assert.equal(checkBudgetFit(args).fits, true);
  for (const changes of [{ estimatedRunUsd: 50.01, monthlySpentUsd: 1 }, { monthlySpentUsd: 50.01 },
    { ticket: undefined }, { ticket: 'MEI-328' }, { ticket: 'MEI-346' }, { now: new Date('2027-01-01T00:00:00Z') },
    { monthlyUnknownCount: 1, estimatedRunUsd: 0.1, monthlySpentUsd: 1 }]) {
    assert.equal(checkBudgetFit({ ...args, ...changes }).fits, false);
  }
});

test('timeout recovery needs explicit evidence even for zero and cannot clear another unknown charge', t => {
  const dir = mkdtempSync(join(tmpdir(), 'katana-timeout-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'ledger.json');
  const now = new Date('2026-12-19T13:04:14.947Z');
  const costs = { knownCostUsd: 0.55063, subscriptionEstimatedUsd: 0.55063, directApiUsd: 0, unknownCount: 1 };
  const attempt = { status: 'provider-error', errorCode: 'TIMEOUT', billingMode: 'subscription-estimate', costs };
  const charge = { runId: 'timeout', now, attempt, ...costs };
  recordMonthlySpend(path, charge);
  recordMonthlySpend(path, { ...charge, runId: 'pending', pending: true });
  recordMonthlySpend(path, { ...charge, runId: 'other', attempt: { ...attempt, errorCode: 'PROVIDER_ERROR' } });
  const correction = { runId: 'timeout', timestamp: now.toISOString(), additionalSubscriptionUsd: 0, evidence: 'confirmed free call #42' };
  const before = readMonthlyLedger(path, { now });
  for (const invalid of [
    { evidence: ' ' }, { additionalSubscriptionUsd: undefined }, { additionalSubscriptionUsd: null },
    { additionalSubscriptionUsd: -0.1 }, { additionalSubscriptionUsd: 0.000001 }, { additionalSubscriptionUsd: NaN },
    { timestamp: '2026-12-19T13:04:14.948Z' }, { runId: 'pending' }, { runId: 'other' }, { runId: 'missing' },
  ]) assert.throws(() => resolveTimeoutSpend(path, { ...correction, ...invalid }));
  const unlock = lockMonthlyLedger(path);
  try {
    assert.throws(() => resolveTimeoutSpend(path, correction), /locked/);
  } finally {
    unlock();
  }
  assert.deepEqual(readMonthlyLedger(path, { now }), before);
  resolveTimeoutSpend(path, correction);
  const copy = join(dir, 'copy.json');
  reconcileMonthlyLedger(copy, [path], { now });
  const history = readMonthlyLedger([path, copy], { now });
  assert.equal(history.unknownCount, 2);
  assert.equal(history.totalEstimatedUsd, 1.65189);
  assert.equal(history.entries[0].timeoutCorrection.additionalSubscriptionUsd, 0);
  assert.throws(() => resolveTimeoutSpend(copy, { ...correction, additionalSubscriptionUsd: 0.01 }));
});
