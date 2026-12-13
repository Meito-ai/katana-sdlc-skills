import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const DEFAULT_CODEX_MODEL = 'gpt-6.1-terra';
export const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-5-5';

export const PINNED_MODELS = Object.freeze({
  codex: new Set([DEFAULT_CODEX_MODEL]),
  claude: new Set([DEFAULT_CLAUDE_MODEL]),
});

export const BUDGET_SCOPES = Object.freeze({
  'routine-pr': Object.freeze({ targetUsd: 0.25, ceilingUsd: 1.0 }),
  significant: Object.freeze({ targetUsd: 1.0, ceilingUsd: 2.5 }),
  comprehensive: Object.freeze({ targetUsd: 8.0, ceilingUsd: 15.0 }),
  pilot: Object.freeze({ targetUsd: 2.5, ceilingUsd: 5.0 }),
  monthly: Object.freeze({ targetUsd: 15.0, ceilingUsd: 25.0 }),
});

/**
 * API-equivalent per-1M-token rates (USD) for subscription estimation.
 * Calibrated and validated against the local calibration pilot.
 */
export const MODEL_PRICING_PER_1M = Object.freeze({
  [DEFAULT_CODEX_MODEL]: Object.freeze({
    input: 1.25,
    cachedInput: 0.125,
    output: 5.0,
  }),
  [DEFAULT_CLAUDE_MODEL]: Object.freeze({
    input: 3.0,
    cachedInput: 0.3,
    cacheCreationInput: 3.75,
    output: 15.0,
  }),
});

/** Calibrated per-trial API-equivalent estimates (USD) validated by the Terra & Sonnet pilot. */
export const BASELINE_TRIAL_ESTIMATES_USD = Object.freeze({
  classification: Object.freeze({ [DEFAULT_CODEX_MODEL]: 0.016, [DEFAULT_CLAUDE_MODEL]: 0.032 }),
  document: Object.freeze({ [DEFAULT_CODEX_MODEL]: 0.024, [DEFAULT_CLAUDE_MODEL]: 0.052 }),
  script: Object.freeze({ [DEFAULT_CODEX_MODEL]: 0.029, [DEFAULT_CLAUDE_MODEL]: 0.055 }),
  investigation: Object.freeze({ [DEFAULT_CODEX_MODEL]: 0.023, [DEFAULT_CLAUDE_MODEL]: 0.056 }),
  verification: Object.freeze({ [DEFAULT_CODEX_MODEL]: 0.044, [DEFAULT_CLAUDE_MODEL]: 0.072 }),
  journey: Object.freeze({ [DEFAULT_CODEX_MODEL]: 0.085, [DEFAULT_CLAUDE_MODEL]: 0.165 }),
});

export const MAX_DIAGNOSTIC_TRIALS = 5;
export const MAX_PROVIDER_RETRIES = 1;

function roundUsd(value) {
  return Math.round(value * 100_000) / 100_000;
}

/** Validates that the selected runner/model uses an explicitly pinned, non-flagship model. */
export function validateModelSelection({ runner = 'claude', model } = {}) {
  if (runner === 'command') {
    return { runner: 'command', model: model || 'custom-command' };
  }
  const allowed = PINNED_MODELS[runner];
  if (!allowed) {
    throw new Error(`Unknown runner "${runner}". Expected "codex", "claude", or "command".`);
  }
  const resolved = model ? String(model).trim() : runner === 'codex' ? DEFAULT_CODEX_MODEL : DEFAULT_CLAUDE_MODEL;
  if (!allowed.has(resolved)) {
    const pinnedList = [...allowed].join(', ');
    throw new Error(
      `Model "${resolved}" is not allowed for runner "${runner}". Flagship and auto-upgrade models are excluded; use a pinned model (${pinnedList}).`,
    );
  }
  return { runner, model: resolved };
}

/** Returns the required `{ runner, model, trials }` entries for a scenario risk level and run mode. */
export function resolveTrialMatrix({ risk = 'standard', mode = 'standard', diagnosticTrials = 1, runner, model } = {}) {
  if (!['standard', 'high', 'critical'].includes(risk)) {
    throw new Error(`Unknown scenario risk "${risk}". Expected "standard", "high", or "critical".`);
  }

  if (mode === 'diagnostic') {
    const count = Number(diagnosticTrials);
    if (!Number.isInteger(count) || count < 1 || count > MAX_DIAGNOSTIC_TRIALS) {
      throw new Error(`Diagnostic trials must be an integer between 1 and ${MAX_DIAGNOSTIC_TRIALS}, got "${diagnosticTrials}".`);
    }
    const effectiveRunner = !runner || runner === 'policy' ? 'claude' : runner;
    const sel = validateModelSelection({ runner: effectiveRunner, model });
    return [{ ...sel, trials: count }];
  }

  if (mode === 'pilot') {
    if (runner && runner !== 'policy') {
      const sel = validateModelSelection({ runner, model });
      return [{ ...sel, trials: 1 }];
    }
    return [
      { runner: 'claude', model: DEFAULT_CLAUDE_MODEL, trials: 1 },
      { runner: 'codex', model: DEFAULT_CODEX_MODEL, trials: 1 },
    ];
  }

  if (runner && runner !== 'policy') {
    const sel = validateModelSelection({ runner, model });
    const trials = runner === 'codex' ? 1 : risk === 'standard' ? 1 : 3;
    return [{ ...sel, trials }];
  }

  const base =
    risk === 'standard'
      ? [{ runner: 'claude', model: DEFAULT_CLAUDE_MODEL, trials: 1 }]
      : risk === 'high'
        ? [{ runner: 'claude', model: DEFAULT_CLAUDE_MODEL, trials: 3 }]
        : [
            { runner: 'claude', model: DEFAULT_CLAUDE_MODEL, trials: 3 },
            { runner: 'codex', model: DEFAULT_CODEX_MODEL, trials: 1 },
          ];

  if (mode === 'comprehensive') {
    const hasTerra = base.some((entry) => entry.runner === 'codex');
    if (!hasTerra) {
      return [...base, { runner: 'codex', model: DEFAULT_CODEX_MODEL, trials: 1 }];
    }
  }

  return base;
}

/** Computes an API-equivalent USD estimate from token usage, or returns `null` when unknown. */
export function estimateCostFromTokens({ model, usage } = {}) {
  if (!usage || typeof usage !== 'object') return null;
  const pricing = MODEL_PRICING_PER_1M[model];
  if (!pricing) return null;

  const inputTokens = Number(usage.inputTokens ?? usage.input_tokens);
  const outputTokens = Number(usage.outputTokens ?? usage.output_tokens);
  if (!Number.isFinite(inputTokens) || !Number.isFinite(outputTokens) || inputTokens < 0 || outputTokens < 0) {
    return null;
  }
  const cachedTokens = Math.max(0, Number(usage.cachedInputTokens ?? usage.cached_input_tokens ?? usage.cache_read_input_tokens ?? 0) || 0);
  const cacheCreationTokens = Math.max(0, Number(usage.cacheCreationInputTokens ?? usage.cache_creation_input_tokens ?? 0) || 0);
  const uncachedInput = Math.max(0, inputTokens - cachedTokens);

  const cost =
    (uncachedInput * pricing.input +
      cachedTokens * pricing.cachedInput +
      cacheCreationTokens * (pricing.cacheCreationInput ?? pricing.input) +
      outputTokens * pricing.output) /
    1_000_000;

  return roundUsd(cost);
}

/** Returns the pre-run baseline API-equivalent cost estimate for one trial of a scenario category/model. */
export function estimateScenarioCost({ category = 'classification', model = DEFAULT_CLAUDE_MODEL } = {}) {
  const bucket = BASELINE_TRIAL_ESTIMATES_USD[category] ?? BASELINE_TRIAL_ESTIMATES_USD.classification;
  return bucket[model] ?? bucket[DEFAULT_CLAUDE_MODEL] ?? 0.032;
}

/** Aggregates cost entries while explicitly tracking unknown costs and subscription vs direct API spend. */
export function summarizeCosts(entries) {
  let knownCostUsd = 0;
  let subscriptionEstimatedUsd = 0;
  let directApiUsd = 0;
  let unknownCount = 0;

  for (const entry of entries ?? []) {
    const cost = entry?.costUsd;
    if (typeof cost !== 'number' || !Number.isFinite(cost) || cost < 0) {
      unknownCount += 1;
      continue;
    }
    knownCostUsd += cost;
    if (entry.billingMode === 'direct-api') directApiUsd += cost;
    else subscriptionEstimatedUsd += cost;
  }

  return {
    knownCostUsd: roundUsd(knownCostUsd),
    subscriptionEstimatedUsd: roundUsd(subscriptionEstimatedUsd),
    directApiUsd: roundUsd(directApiUsd),
    unknownCount,
    verifiable: unknownCount === 0,
  };
}

function monthKey(now = new Date()) {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/** Reads the current UTC month's spend ledger without throwing when absent. */
export function readMonthlyLedger(ledgerPath, { now = new Date() } = {}) {
  const month = monthKey(now);
  const empty = {
    month,
    totalEstimatedUsd: 0,
    subscriptionEstimatedUsd: 0,
    directApiUsd: 0,
    unknownCount: 0,
    entries: [],
  };
  if (!ledgerPath || !existsSync(ledgerPath)) return empty;

  const parsed = JSON.parse(readFileSync(ledgerPath, 'utf8'));
  const monthRecord = parsed?.months?.[month];
  if (!monthRecord) return empty;

  return {
    month,
    totalEstimatedUsd: roundUsd(Number(monthRecord.totalEstimatedUsd ?? 0)),
    subscriptionEstimatedUsd: roundUsd(Number(monthRecord.subscriptionEstimatedUsd ?? 0)),
    directApiUsd: roundUsd(Number(monthRecord.directApiUsd ?? 0)),
    unknownCount: Number(monthRecord.unknownCount ?? 0),
    entries: Array.isArray(monthRecord.entries) ? monthRecord.entries : [],
  };
}

/** Appends a completed or partial run's consumption to the monthly spend ledger. */
export function recordMonthlySpend(
  ledgerPath,
  { now = new Date(), scope = 'routine-pr', knownCostUsd = 0, subscriptionEstimatedUsd = 0, directApiUsd = 0, unknownCount = 0, runId } = {},
) {
  const month = monthKey(now);
  const payload = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')) : { version: 1, months: {} };
  if (!payload.months) payload.months = {};
  const current = payload.months[month] ?? {
    totalEstimatedUsd: 0,
    subscriptionEstimatedUsd: 0,
    directApiUsd: 0,
    unknownCount: 0,
    entries: [],
  };

  const entry = {
    runId: runId || `${month}-${Date.now()}`,
    timestamp: now.toISOString(),
    scope,
    knownCostUsd: roundUsd(knownCostUsd),
    subscriptionEstimatedUsd: roundUsd(subscriptionEstimatedUsd),
    directApiUsd: roundUsd(directApiUsd),
    unknownCount: Number(unknownCount) || 0,
  };

  current.totalEstimatedUsd = roundUsd(current.totalEstimatedUsd + entry.knownCostUsd);
  current.subscriptionEstimatedUsd = roundUsd(current.subscriptionEstimatedUsd + entry.subscriptionEstimatedUsd);
  current.directApiUsd = roundUsd(current.directApiUsd + entry.directApiUsd);
  current.unknownCount += entry.unknownCount;
  current.entries.push(entry);
  payload.months[month] = current;

  mkdirSync(dirname(ledgerPath), { recursive: true });
  writeFileSync(ledgerPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return current;
}

/** Checks whether an estimated run fits within both the scope ceiling and the monthly ceiling. */
export function checkBudgetFit({ scope = 'routine-pr', estimatedRunUsd = 0, monthlySpentUsd = 0, monthlyUnknownCount = 0 } = {}) {
  const scopeBudget = BUDGET_SCOPES[scope];
  if (!scopeBudget) {
    throw new Error(`Unknown budget scope "${scope}".`);
  }
  const monthlyBudget = BUDGET_SCOPES.monthly;
  const remainingScopeUsd = roundUsd(scopeBudget.ceilingUsd - estimatedRunUsd);
  const remainingMonthlyUsd = roundUsd(monthlyBudget.ceilingUsd - (monthlySpentUsd + estimatedRunUsd));

  const reasons = [];
  if (estimatedRunUsd > scopeBudget.ceilingUsd) {
    reasons.push(
      `estimated cost $${estimatedRunUsd.toFixed(4)} exceeds ${scope} ceiling of $${scopeBudget.ceilingUsd.toFixed(2)}`,
    );
  }
  if (monthlySpentUsd + estimatedRunUsd > monthlyBudget.ceilingUsd) {
    reasons.push(
      `projected monthly spend $${(monthlySpentUsd + estimatedRunUsd).toFixed(4)} exceeds monthly ceiling of $${monthlyBudget.ceilingUsd.toFixed(2)}`,
    );
  }

  return {
    scope,
    targetUsd: scopeBudget.targetUsd,
    ceilingUsd: scopeBudget.ceilingUsd,
    monthlyTargetUsd: monthlyBudget.targetUsd,
    monthlyCeilingUsd: monthlyBudget.ceilingUsd,
    estimatedRunUsd: roundUsd(estimatedRunUsd),
    monthlySpentUsd: roundUsd(monthlySpentUsd),
    remainingScopeUsd,
    remainingMonthlyUsd,
    exceedsTarget: estimatedRunUsd > scopeBudget.targetUsd,
    exceedsMonthlyTarget: monthlySpentUsd + estimatedRunUsd > monthlyBudget.targetUsd,
    budgetVerifiable: monthlyUnknownCount === 0,
    fits: reasons.length === 0,
    reason: reasons.length > 0 ? reasons.join('; ') : null,
  };
}
