import { randomUUID } from 'node:crypto';
import { rmdirSync, renameSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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
export function estimateScenarioCost({ id, category = 'classification', model = DEFAULT_CLAUDE_MODEL, stepCount = 1 } = {}) {
  // PR 151 measured $1.03937 for this three-step Sonnet trial.
  if (id === 'journey/stateful-rule-third-path' && model === DEFAULT_CLAUDE_MODEL && stepCount === 3) return 1.03937;
  const bucket = BASELINE_TRIAL_ESTIMATES_USD[category] ?? BASELINE_TRIAL_ESTIMATES_USD.classification;
  return (bucket[model] ?? bucket[DEFAULT_CLAUDE_MODEL] ?? 0.032) * stepCount;
}

/** Aggregates cost entries while explicitly tracking unknown costs and subscription vs direct API spend. */
export function summarizeCosts(entries) {
  let knownCostUsd = 0;
  let subscriptionEstimatedUsd = 0;
  let directApiUsd = 0;
  let unknownCount = 0;

  for (const entry of entries ?? []) {
    if (entry?.costs) {
      knownCostUsd += entry.costs.knownCostUsd;
      subscriptionEstimatedUsd += entry.costs.subscriptionEstimatedUsd;
      directApiUsd += entry.costs.directApiUsd;
      unknownCount += entry.costs.unknownCount;
      continue;
    }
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

const amounts = ['knownCostUsd', 'subscriptionEstimatedUsd', 'directApiUsd', 'unknownCount'];
const sameSpend = (a, b) => amounts.every(key => a[key] === b[key]) && !!a.pending === !!b.pending;

function totals(entries) {
  const sum = key => roundUsd(entries.reduce((n, e) => n + e[key], 0));
  return { totalEstimatedUsd: sum('knownCostUsd'), subscriptionEstimatedUsd: sum('subscriptionEstimatedUsd'),
    directApiUsd: sum('directApiUsd'), unknownCount: sum('unknownCount'), entries };
}

// Fixed once for the remaining MEI-339 work. Never infer a new start from an empty checkout.
const stabilizationStart = '2026-12-19T12:55:00.000Z';
function stabilization(ticket, now) {
  return now.toISOString() >= stabilizationStart && monthKey(now) === '2026-12' &&
    ['MEI-347', 'MEI-342', 'MEI-330', 'MEI-348'].includes(ticket);
}

/** Read one shared ledger or compare legacy copies without modifying the originals. */
export function readMonthlyLedger(ledgerPath, { now = new Date(), ticket } = {}) {
  const month = monthKey(now);
  const issues = [];
  const runs = new Map();
  for (const path of new Set([ledgerPath].flat())) {
    let record;
    try {
      record = JSON.parse(readFileSync(path, 'utf8')).months[month];
    } catch {
      issues.push(`Missing or unreadable ledger: ${path}`);
      continue;
    }
    if (!Array.isArray(record?.entries)) {
      issues.push(`Missing history for ${month} in ${path}`);
      continue;
    }
    const local = new Map();
    for (const e of record.entries) {
      if (typeof e?.runId !== 'string' || !e.runId.trim() || !e.timestamp?.startsWith?.(month + '-') ||
          !amounts.every(k => Number.isFinite(e[k]) && e[k] >= 0) || !Number.isInteger(e.unknownCount) ||
          roundUsd(e.subscriptionEstimatedUsd + e.directApiUsd) !== e.knownCostUsd || (e.pending && !e.unknownCount)) {
        issues.push(`Invalid spending entry in ${path}`);
        continue;
      }
      local.set(e.runId, e);
      const previous = runs.get(e.runId);
      if (previous && !sameSpend(previous, e)) issues.push(`Spend conflict for ${e.runId} in ${path}`);
      else runs.set(e.runId, e);
    }
    // Older writers added duplicate entries to both the list and the stored totals.
    if (local.size && record.entries.some(e => !local.has(e?.runId))) continue;
    if (!local.size && record.entries.length) continue;
    const matches = summary => ['totalEstimatedUsd', 'subscriptionEstimatedUsd', 'directApiUsd', 'unknownCount']
      .every(key => summary[key] === record[key]);
    if (!matches(totals([...local.values()])) && !matches(totals(record.entries))) {
      issues.push(`Stored totals disagree with entries in ${path}`);
    }
  }
  const entries = [...runs.values()];
  let summary = totals(entries);
  if (stabilization(ticket, now)) {
    const marker = runs.get('MEI-339-stabilization');
    if (marker?.timestamp !== stabilizationStart) issues.push('Missing MEI-339 stabilization starting point');
    // Keep all original charges available for proof checks. Only the allowance starts here.
    summary = totals(entries.filter(e => !(Date.parse(e.timestamp) < Date.parse(stabilizationStart)) || e.pending));
  }
  return { month, ...summary, entries, issues, unknownCount: issues.length + summary.unknownCount,
    totalEstimatedUsd: issues.length ? null : summary.totalEstimatedUsd };
}

function saveMonth(path, month, entries) {
  const payload = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { version: 1, months: {} };
  const current = totals(entries);
  payload.months[month] = current;
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + '.tmp';
  writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, path);
  return current;
}

/** Serialize live runs and imports. Leave a crash lock for manual inspection. */
export function lockMonthlyLedger(path) {
  mkdirSync(dirname(path), { recursive: true });
  const lock = path + '.lock';
  try {
    mkdirSync(lock);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error(`Ledger locked at ${lock}. Check active runs and reconcile pending charges before removing a stale lock.`);
  }
  return () => rmdirSync(lock);
}

/** Import reviewed sources once. An explicitly empty list attests to a genuinely unused month. */
export function reconcileMonthlyLedger(path, sources, { now = new Date() } = {}) {
  const unlock = lockMonthlyLedger(path);
  try {
    const month = monthKey(now);
    const paths = [...sources];
    if (existsSync(path) && JSON.parse(readFileSync(path, 'utf8')).months[month]) paths.push(path);
    const history = readMonthlyLedger(paths, { now });
    if (history.issues.length) throw new Error(history.issues.join('; '));
    return saveMonth(path, month, history.entries);
  } finally {
    unlock();
  }
}

/** Resolve only the missing subscription call. The original attempt and its costs stay intact. */
export function resolveTimeoutSpend(path, { runId, timestamp, additionalSubscriptionUsd, evidence }) {
  if (!Number.isFinite(additionalSubscriptionUsd) || additionalSubscriptionUsd < 0 ||
      roundUsd(additionalSubscriptionUsd) !== additionalSubscriptionUsd || typeof evidence !== 'string' || !evidence.trim()) {
    throw new Error('Provide the verified missing subscription amount (up to five decimal places) and its evidence reference');
  }
  const unlock = lockMonthlyLedger(path);
  try {
    const history = readMonthlyLedger(path, { now: new Date(timestamp) });
    if (history.issues.length) throw new Error(history.issues.join('; '));
    const entry = history.entries.find(e => e.runId === runId);
    const attempt = entry?.attempt;
    if (!entry || entry.timestamp !== timestamp || entry.pending || entry.timeoutCorrection || entry.unknownCount !== 1 ||
        attempt?.status !== 'provider-error' || attempt.errorCode !== 'TIMEOUT' ||
        attempt.billingMode !== 'subscription-estimate' || !attempt.costs || !sameSpend(entry, attempt.costs)) {
      throw new Error('Expected one unresolved, settled subscription timeout at the original run ID and timestamp');
    }
    entry.timeoutCorrection = { additionalSubscriptionUsd, evidence: evidence.trim(), recordedAt: new Date().toISOString() };
    entry.subscriptionEstimatedUsd = roundUsd(entry.subscriptionEstimatedUsd + additionalSubscriptionUsd);
    entry.knownCostUsd = roundUsd(entry.subscriptionEstimatedUsd + entry.directApiUsd);
    entry.unknownCount = 0;
    return saveMonth(path, history.month, history.entries);
  } finally {
    unlock();
  }
}

/** Write ahead of a provider call. Only a pending charge may be replaced by its settlement. */
export function recordMonthlySpend(path, {
  now = new Date(), scope = 'routine-pr', knownCostUsd = 0, subscriptionEstimatedUsd = 0,
  directApiUsd = 0, unknownCount = 0, runId = randomUUID(), pending = false, attempt,
} = {}) {
  const month = monthKey(now);
  const history = existsSync(path) ? readMonthlyLedger(path, { now }) : { entries: [], issues: [] };
  if (history.issues.length) throw new Error(history.issues.join('; '));
  const entry = { runId, timestamp: now.toISOString(), scope, knownCostUsd: roundUsd(knownCostUsd),
    subscriptionEstimatedUsd: roundUsd(subscriptionEstimatedUsd), directApiUsd: roundUsd(directApiUsd),
    unknownCount: pending ? 1 : unknownCount, pending, attempt };
  const previous = history.entries.find(e => e.runId === runId);
  if (!previous) history.entries.push(entry);
  else if (previous.pending && !pending) Object.assign(previous, entry);
  else if (!sameSpend(previous, entry)) throw new Error(`Spend conflict for ${runId}`);
  return saveMonth(path, month, history.entries);
}

/** Checks whether an estimated run fits within both the scope ceiling and the monthly ceiling. */
export function checkBudgetFit({ scope = 'routine-pr', estimatedRunUsd = 0, monthlySpentUsd = 0, monthlyUnknownCount = 0,
  ticket, now = new Date() } = {}) {
  const temporary = stabilization(ticket, now);
  const scopeBudget = BUDGET_SCOPES[scope] && { ...BUDGET_SCOPES[scope] };
  const verified = monthlyUnknownCount === 0 && Number.isFinite(monthlySpentUsd) && monthlySpentUsd >= 0;
  if (!scopeBudget) {
    throw new Error(`Unknown budget scope "${scope}".`);
  }
  const monthlyBudget = { ...BUDGET_SCOPES.monthly };
  if (temporary) {
    scopeBudget.ceilingUsd = 50;
    monthlyBudget.ceilingUsd = 100;
  }
  const remainingScopeUsd = roundUsd(scopeBudget.ceilingUsd - estimatedRunUsd);
  const remainingMonthlyUsd = roundUsd(monthlyBudget.ceilingUsd - (monthlySpentUsd + estimatedRunUsd));

  const reasons = [];
  if (!verified) reasons.push('monthly spend unknown, reconcile before running');
  if (!Number.isFinite(estimatedRunUsd) || estimatedRunUsd < 0) reasons.push('unknown run estimate');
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
    monthlySpentUsd: monthlySpentUsd === null ? null : roundUsd(monthlySpentUsd),
    remainingScopeUsd,
    remainingMonthlyUsd: verified ? remainingMonthlyUsd : null,
    temporary,
    exceedsTarget: estimatedRunUsd > scopeBudget.targetUsd,
    exceedsMonthlyTarget: monthlySpentUsd + estimatedRunUsd > monthlyBudget.targetUsd,
    budgetVerifiable: verified,
    fits: reasons.length === 0,
    reason: reasons.length > 0 ? reasons.join('; ') : null,
  };
}
