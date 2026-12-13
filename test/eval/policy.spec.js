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
    assert.equal(empty.totalEstimatedUsd, 0);
    assert.equal(empty.unknownCount, 0);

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
