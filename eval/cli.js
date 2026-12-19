#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import {
  buildExecutionPlan,
  createClaudeRunner,
  createCodexRunner,
  createCommandRunner,
  runEvalSuite,
} from './runner.js';
import { checkBudgetFit } from './policy.js';
import { filterScenarios, SCENARIOS } from './scenarios.js';
import {
  isScenarioDefinitionFile,
  loadScenariosAt,
  scenarioModules,
  selectionScope,
  selectScenariosForChangedFiles as selectWithReasons,
} from './selector.js';

const REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));

const USAGE = `Usage: npm run eval -- [options]

Opt-in behavioral eval harness for katana headless SDLC skills and journeys.
Runs pinned local CLI models against isolated fixture workspaces and deterministic graders.

Options:
  --skill <name[,name]>            Filter scenarios by skill (repeatable)
  --scenario <id[,id]>             Filter scenarios by id or substring (repeatable)
  --suite <mandatory|diagnostic|all>
                                   Select suite (default: mandatory)
  --changed-since <ref>            Select the build tier changed since git <ref>: added or edited scenarios,
                                   scenarios of changed skills or upstream packages, harness smoke
  --regressions                    With --changed-since, also run the deferred regression tier (shared
                                   dependencies, fixtures, journeys); run on request, expected at epic end
  --comprehensive                  Fresh full audit of all mandatory skills + journeys on Sonnet and Terra ($15 ceiling)
  --pilot                          Calibration pilot across all 5 categories on Sonnet and Terra ($5 ceiling)
  --scope <routine-pr|significant|comprehensive|pilot>
                                   Override budget scope ceiling
  --runner <policy|codex|claude|command>
                                   Runner backend (default: $EVAL_RUNNER or "policy")
  --model <model>                  Pinned model ID (claude-sonnet-5-5 for claude [primary], gpt-6.1-terra for codex)
  --cmd <shell command>            Shell command when --runner command (default: $EVAL_CMD)
  --trials <1..5>                  Trial count for diagnostic runs
  --concurrency <1..8>             Concurrent scenario/model workers (default: 1)
  --fresh, --no-cache              Force fresh trials and disable content-fingerprint reuse
  --reuse-cache                    Allow carrying forward matching audit cache entries during --comprehensive reruns
  --ticket <MEI-id>                Apply eligible December 2026 stabilization ceilings
  --cache-dir <path>               Trusted evidence (default: alongside shared ledger)
  --budget-ledger <path>           Monthly spend ledger JSON (default: Git common directory)
  --timeout <ms>                   Per-trial timeout in ms (default: $EVAL_TIMEOUT_MS or 180000)
  --max-budget-usd <amount>        Per-trial cap passed to claude CLI (default: $EVAL_MAX_BUDGET_USD)
  --plan, --dry-run                Print model-free execution plan and exit 0 without invoking models
  --list                           List matching scenarios without invoking any model
  --json                           Print machine-readable JSON output to stdout
  --report <path>                  Write full JSON report to <path>
  --keep-temp                      Keep temporary scenario workspaces for inspection
  -h, --help                       Show this help
`;

function splitList(value) {
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Parses CLI flags with environment-variable defaults. */
export function parseCliArgs(argv, env = process.env) {
  const options = {
    skills: [],
    scenarios: [],
    suite: 'mandatory',
    changedSince: undefined,
    regressions: false,
    comprehensive: false,
    pilot: false,
    scope: undefined,
    model: env.EVAL_MODEL || undefined,
    runner: env.EVAL_RUNNER || 'policy',
    cmd: env.EVAL_CMD || undefined,
    trials: undefined,
    concurrency: env.EVAL_CONCURRENCY ? Number(env.EVAL_CONCURRENCY) : 1,
    fresh: false,
    reuseCache: false,
    cacheDir: env.EVAL_CACHE_DIR || undefined,
    budgetLedgerPath: env.EVAL_BUDGET_LEDGER || undefined,
    timeoutMs: env.EVAL_TIMEOUT_MS ? Number(env.EVAL_TIMEOUT_MS) : 180_000,
    maxBudgetUsd: env.EVAL_MAX_BUDGET_USD || undefined,
    planOnly: false,
    list: false,
    json: false,
    reportPath: undefined,
    keepTemp: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }
    if (arg === '--list') {
      options.list = true;
      continue;
    }
    if (arg === '--regressions') {
      options.regressions = true;
      continue;
    }
    if (arg === '--plan' || arg === '--dry-run') {
      options.planOnly = true;
      continue;
    }
    if (arg === '--comprehensive') {
      options.comprehensive = true;
      options.fresh = true;
      continue;
    }
    if (arg === '--pilot') {
      options.pilot = true;
      options.fresh = true;
      continue;
    }
    if (arg === '--fresh' || arg === '--no-cache') {
      options.fresh = true;
      continue;
    }
    if (arg === '--reuse-cache') {
      options.reuseCache = true;
      options.fresh = false;
      continue;
    }
    if (arg === '--json') {
      options.json = true;
      continue;
    }
    if (arg === '--keep-temp') {
      options.keepTemp = true;
      continue;
    }

    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      throw new Error(`Option ${arg} requires a value`);
    }

    if (arg === '--skill') {
      options.skills.push(...splitList(next));
      i += 1;
    } else if (arg === '--scenario') {
      options.scenarios.push(...splitList(next));
      i += 1;
    } else if (arg === '--suite') {
      if (!['mandatory', 'diagnostic', 'all'].includes(next)) {
        throw new Error(`--suite must be mandatory, diagnostic, or all, got "${next}"`);
      }
      options.suite = next;
      i += 1;
    } else if (arg === '--changed-since') {
      options.changedSince = next;
      i += 1;
    } else if (arg === '--ticket') {
      options.ticket = next;
      i += 1;
    } else if (arg === '--scope') {
      options.scope = next;
      i += 1;
    } else if (arg === '--model') {
      options.model = next;
      i += 1;
    } else if (arg === '--runner') {
      options.runner = next;
      i += 1;
    } else if (arg === '--cmd') {
      options.cmd = next;
      i += 1;
    } else if (arg === '--trials') {
      options.trials = Number(next);
      i += 1;
    } else if (arg === '--concurrency') {
      options.concurrency = Number(next);
      if (!Number.isInteger(options.concurrency) || options.concurrency < 1 || options.concurrency > 8) {
        throw new Error(`--concurrency must be an integer between 1 and 8, got "${next}"`);
      }
      i += 1;
    } else if (arg === '--cache-dir') {
      options.cacheDir = next;
      i += 1;
    } else if (arg === '--budget-ledger') {
      options.budgetLedgerPath = next;
      i += 1;
    } else if (arg === '--timeout') {
      options.timeoutMs = Number(next);
      if (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0) {
        throw new Error(`--timeout must be a positive number of milliseconds, got "${next}"`);
      }
      i += 1;
    } else if (arg === '--max-budget-usd') {
      options.maxBudgetUsd = next;
      i += 1;
    } else if (arg === '--report') {
      options.reportPath = next;
      i += 1;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  return options;
}

/** Collects repo-relative posix paths changed since `ref` (committed, staged, unstaged, or untracked). */
export function getChangedFilesSince(repoRoot, ref) {
  const git = (args) =>
    execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    git(['rev-parse', '--verify', `${ref}^{commit}`]);
  } catch {
    throw new Error(`Failed to resolve git ref "${ref}"`);
  }

  const lines = [
    ...git(['diff', '--name-only', `${ref}...HEAD`]).split('\n'),
    ...git(['diff', '--name-only', 'HEAD']).split('\n'),
    ...git(['ls-files', '--others', '--exclude-standard']).split('\n'),
  ];
  return [...new Set(lines.map((line) => line.trim().replaceAll('\\', '/')).filter(Boolean))];
}

/**
 * The merge-base of `ref` and HEAD: the point `getChangedFilesSince` diffs from, so base reads (the
 * scenario registry, the lockfile, manifests) skip what changed on `ref` after the branch point.
 * Falls back to `ref` when the two share no history.
 */
export function resolveMergeBase(repoRoot, ref) {
  try {
    return execFileSync('git', ['merge-base', ref, 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return ref;
  }
}

/** Dependency-aware changed-file selector returning the matching scenarios array. */
export function selectScenariosForChangedFiles(scenarios, changedFiles, opts = {}) {
  return selectWithReasons(scenarios, changedFiles, opts).selected.map((entry) => entry.scenario);
}

function defaultRunnerFactory(options) {
  if (options.runner === 'codex') {
    return createCodexRunner({
      model: options.model,
      timeoutMs: options.timeoutMs,
    });
  }
  if (options.runner === 'claude') {
    return createClaudeRunner({
      model: options.model,
      maxBudgetUsd: options.maxBudgetUsd,
      timeoutMs: options.timeoutMs,
    });
  }
  if (options.runner === 'command') {
    return createCommandRunner({
      command: options.cmd,
      timeoutMs: options.timeoutMs,
    });
  }
  throw new Error(`Unknown runner "${options.runner}". Expected "policy", "codex", "claude", or "command".`);
}

function formatLine(entry) {
  const tag =
    entry.status === 'pass'
      ? entry.reused
        ? 'REUSED'
        : 'PASS'
      : entry.status === 'quota-limited'
        ? 'QUOTA-LIMIT'
        : entry.status === 'inconclusive'
          ? 'INCONCLUSIVE'
          : entry.status === 'incomplete'
            ? 'INCOMPLETE'
            : 'FAIL';
  const secs = (entry.durationMs / 1000).toFixed(1);
  const cost = entry.costUsd === null ? ' cost:unknown' : ` $${entry.costUsd.toFixed(4)}`;
  const modelTag = entry.model ? ` [${entry.model}]` : '';
  const trialTag = entry.trials ? ` (${entry.trials.length}t)` : '';
  const inconsistentTag = entry.inconsistent ? ' INCONSISTENT' : '';
  const base = `[${tag}] ${entry.id}${modelTag}${trialTag} (${secs}s${cost})${inconsistentTag}`;
  return entry.error ? `${base}\n       ${entry.error}` : base;
}

function formatPlanText(plan) {
  const lines = [
    `Execution Plan (mode: ${plan.mode}, scope: ${plan.scope}, commit: ${plan.commit.slice(0, 12)})`,
    `Scenarios: ${plan.totals.scenarioCount} | Entries: ${plan.totals.entryCount} | Reused: ${plan.totals.reusedCount} | Fresh: ${plan.totals.freshEntryCount}`,
  ];
  const trialParts = Object.entries(plan.totals.freshTrialsByModel).map(([m, count]) => `${m} × ${count}`);
  lines.push(`Fresh trials by model: ${trialParts.length > 0 ? trialParts.join(', ') : 'none'}`);
  lines.push(
    `Estimated API-equivalent cost: $${plan.totals.estimatedCostUsd.toFixed(4)} ` +
      `(scope target $${plan.budget.targetUsd.toFixed(2)}, ceiling $${plan.budget.ceilingUsd.toFixed(2)}, ` +
      `remaining scope $${plan.budget.remainingScopeUsd.toFixed(4)})`,
  );
  lines.push(`Model steps: ${plan.totals.freshSteps}. With one retry per fresh trial: $${plan.totals.withRetriesUsd.toFixed(5)} (estimate only).`);
  lines.push(`Ledger: ${plan.budgetLedgerPath ?? 'offline fixture'} (${plan.budget.temporary ? plan.ticket : 'ordinary limits'})`);
  if (plan.budget.temporary) lines.push('MEI-339 allowance since 19 Dec 2026 12:55 UTC. Earlier spending remains uncertain and excluded.');
  lines.push(plan.budget.budgetVerifiable
    ? `${plan.budget.temporary ? 'Stabilization allowance' : 'Monthly budget'}: spent $${plan.budget.monthlySpentUsd.toFixed(5)}, after run $${plan.budget.remainingMonthlyUsd.toFixed(5)} left of $${plan.budget.monthlyCeilingUsd}`
    : `Monthly balance unknown (ceiling $${plan.budget.monthlyCeilingUsd}). ${plan.ledgerIssues.join('; ')}`);
  if (plan.budget.monthlySpentUsd !== null) {
    lines.push(`Recorded: $${plan.monthlyCosts.subscriptionEstimatedUsd} subscription estimate, $${plan.monthlyCosts.directApiUsd} direct, ${plan.monthlyCosts.unknownCount} unknown.`);
  }
  for (const file of plan.gaps) lines.push(`COVERAGE GAP: no dependent scenario for ${file}`);
  if (plan.invalidated?.length) lines.push(`Prior inputs affected for ${plan.invalidated.length} scenarios, including deferred work. Only exact current matches count.`);
  if (!plan.budget.fits) {
    lines.push(`BUDGET BLOCK: ${plan.budget.reason}`);
  }
  lines.push('');
  for (const item of plan.items) {
    const reuse = item.cached
      ? `REUSE (commit ${item.cached.provenance.originalCommit.slice(0, 8)} @ ${item.cached.provenance.recordedAt})`
      : `FRESH × ${item.freshTrials} (~$${item.estimatedCostUsd.toFixed(4)})`;
    if (item.unknownInputs.length) lines.push(`  Missing for ${item.scenarioId}: ${item.unknownInputs.join(', ')}`);
    const tier = item.tier ? ` {${item.tier}}` : '';
    lines.push(`- ${item.scenarioId} [${item.risk}] ${item.model}${tier}: ${reuse} (${item.stepCount} step(s) per trial, ${item.reuseReason}) — ${item.reasons.join('; ')}`);
  }
  if (plan.deferred?.length > 0) {
    lines.push('', `Deferred to the regression run (--regressions): ${plan.deferred.length}`);
    for (const entry of plan.deferred) {
      lines.push(`- ${entry.scenarioId} — ${entry.reasons.join('; ')} (${entry.reused} reusable, $${entry.estimatedCostUsd.toFixed(5)} fresh)`);
      if (entry.unknownInputs.length) lines.push(`  Missing: ${entry.unknownInputs.join(', ')}`);
    }
    lines.push(`Combined at this base: $${plan.combined.estimatedRunUsd.toFixed(5)} / $${plan.combined.ceilingUsd}. ${plan.combined.reason ?? 'Fits'}`);
  }
  if (plan.nextCommand) lines.push(`Recheck: ${plan.nextCommand}`);
  return `${lines.join('\n')}\n`;
}

function writeReportFile(reportPath, payload) {
  const absReport = resolve(reportPath);
  mkdirSync(dirname(absReport), { recursive: true });
  writeFileSync(absReport, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

export async function main(
  argv,
  {
    env = process.env,
    signal,
    stdout = (chunk) => process.stdout.write(chunk),
    stderr = (chunk) => process.stderr.write(chunk),
    runnerFactory = defaultRunnerFactory,
    repoRoot = REPO_ROOT,
  } = {},
) {
  let options;
  try {
    options = parseCliArgs(argv, env);
  } catch (error) {
    stderr(`${error.message}\n\n${USAGE}`);
    return 1;
  }

  if (options.help) {
    stdout(USAGE);
    return 0;
  }

  const selectionReasons = new Map();
  const tiers = new Map();
  let deferred = [];
  let gaps = [];
  let invalidated = [];
  let combinedScope;
  let baseRef;
  let pool = SCENARIOS;
  let inferredScope = options.comprehensive
    ? 'comprehensive'
    : options.pilot
      ? 'pilot'
      : 'routine-pr';
  let offlineTestsRequired = false;

  if (options.pilot) {
    pool = SCENARIOS.filter((s) => s.pilot === true);
    for (const s of pool) selectionReasons.set(s.id, [`calibration pilot (${s.category})`]);
  } else if (options.comprehensive) {
    pool = SCENARIOS.filter((s) => (s.suite ?? 'mandatory') === 'mandatory');
    for (const s of pool) selectionReasons.set(s.id, ['comprehensive audit (mandatory suite)']);
  } else if (options.changedSince) {
    let changedFiles;
    try {
      changedFiles = getChangedFilesSince(repoRoot, options.changedSince);
    } catch (error) {
      stderr(`${error.message}\n`);
      return 1;
    }
    baseRef = resolveMergeBase(repoRoot, options.changedSince);
    const scenarioFileChanged = changedFiles.some(isScenarioDefinitionFile);
    const baseScenarios = scenarioFileChanged ? await loadScenariosAt(repoRoot, baseRef) : undefined;
    const moduleIds = baseScenarios ? await scenarioModules(join(REPO_ROOT, 'eval'), SCENARIOS) : undefined;
    const analysis = selectWithReasons(pool, changedFiles, {
      repoRoot,
      baseRef,
      suite: options.suite,
      baseScenarios: baseScenarios ?? undefined,
      scenarioModules: moduleIds,
    });
    offlineTestsRequired = analysis.offlineTestsRequired;
    gaps = analysis.gaps;
    invalidated = analysis.invalidated;
    combinedScope = analysis.scope;
    const runSet = options.regressions ? analysis.selected : analysis.selected.filter((entry) => entry.tier === 'build');
    deferred = options.regressions
      ? []
      : analysis.selected
          .filter((entry) => entry.tier !== 'build')
          .map(entry => entry.scenario);
    for (const entry of analysis.selected) selectionReasons.set(entry.scenario.id, entry.reasons);
    inferredScope = selectionScope(runSet, {
      executionSemanticsChanged: options.regressions && analysis.executionSemanticsChanged,
    });
    pool = runSet.map((entry) => {
      tiers.set(entry.scenario.id, entry.tier);
      return entry.scenario;
    });
  } else {
    pool =
      options.suite === 'all'
        ? SCENARIOS
        : SCENARIOS.filter((s) => (s.suite ?? 'mandatory') === options.suite);
  }

  const selected = filterScenarios(pool, {
    skills: options.skills,
    scenarios: options.scenarios,
  });

  if (!selected.length && !options.changedSince) {
    stderr('No eval scenarios matched the given filters.\n');
    return 1;
  }

  if (options.list) {
    for (const scenario of selected) {
      const risk = scenario.risk ?? 'standard';
      const suite = scenario.suite ?? 'mandatory';
      stdout(`${scenario.id} [${suite}/${risk}] — ${scenario.description}\n`);
    }
    return 0;
  }

  const mode = options.pilot
    ? 'pilot'
    : options.comprehensive
      ? 'comprehensive'
      : options.suite === 'diagnostic' || options.trials !== undefined
        ? 'diagnostic'
        : 'standard';

  const scope = options.scope || inferredScope;
  const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    { cwd: repoRoot, encoding: 'utf8' }).trim();
  const budgetLedgerPath = resolve(options.budgetLedgerPath || join(common, 'eval/monthly-spend.json'));
  const cacheDir = resolve(options.cacheDir || join(dirname(budgetLedgerPath), 'evidence'));
  const live = runnerFactory === defaultRunnerFactory;
  const allowReuse =
    runnerFactory === defaultRunnerFactory &&
    ((mode === 'standard' && !options.fresh) || (mode === 'comprehensive' && options.reuseCache));
  const writeCacheDir = runnerFactory === defaultRunnerFactory ? cacheDir : undefined;

  let plan;
  try {
    const settings = {
      selectionReasons, mode, scope, ticket: options.ticket,
      runner: options.runner, model: options.model, diagnosticTrials: options.trials ?? 1,
      cacheDir: writeCacheDir, budgetLedgerPath,
      allowReuse, allowReuseInComprehensive: options.reuseCache, repoRoot,
      runnerMetaResolver: (runner, model) => live
        ? defaultRunnerFactory({ ...options, runner, model }).meta
        : { runner, model, cliVersion: 'offline', isolation: { mode: 'isolated-home' }, runnerConfig: {} },
    };
    plan = buildExecutionPlan({ ...settings, scenarios: selected });
    const later = buildExecutionPlan({ ...settings, scenarios: filterScenarios(deferred, options) });
    plan.deferred = [...new Set(later.items.map(i => i.scenarioId))].map(scenarioId => {
      const items = later.items.filter(i => i.scenarioId === scenarioId);
      return { scenarioId, tier: 'regression', reasons: items[0].reasons,
        estimatedCostUsd: Number(items.reduce((sum, i) => sum + i.estimatedCostUsd, 0).toFixed(5)),
        reused: items.filter(i => i.cached).length,
        unknownInputs: [...new Set(items.flatMap(i => i.unknownInputs))],
        entries: items.map(i => ({ model: i.model, freshTrials: i.freshTrials, stepCount: i.stepCount, reuseReason: i.reuseReason })),
      };
    });
    if (plan.deferred.length) {
      plan.combined = checkBudgetFit({ scope: options.scope || combinedScope, ticket: options.ticket,
        estimatedRunUsd: plan.totals.estimatedCostUsd + later.totals.estimatedCostUsd,
        monthlySpentUsd: plan.budget.monthlySpentUsd, monthlyUnknownCount: plan.budget.budgetVerifiable ? 0 : 1 });
    }
    plan.gaps = gaps;
    plan.invalidated = invalidated;
    const settingsToKeep = {
      '--changed-since': baseRef, '--budget-ledger': budgetLedgerPath, '--cache-dir': cacheDir,
      '--runner': options.runner, '--model': options.model, '--timeout': options.timeoutMs,
      '--max-budget-usd': options.maxBudgetUsd, '--concurrency': options.concurrency,
    };
    const omit = ['--report', '--json', '--plan', '--dry-run', ...Object.keys(settingsToKeep)];
    const args = argv.filter((arg, i) => !omit.includes(arg) && argv[i - 1] !== '--report' && !Object.hasOwn(settingsToKeep, argv[i - 1]));
    for (const [flag, value] of Object.entries(settingsToKeep)) {
      if (value !== undefined) args.push(flag, String(value));
    }
    const quote = value => /^[a-zA-Z0-9_/.=-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\\''") + "'";
    plan.nextCommand = 'npm run eval -- ' + [...args, '--plan'].map(quote).join(' ');
  } catch (error) {
    stderr(`${error.message}\n`);
    return 1;
  }

  for (const item of plan.items) {
    if (tiers.has(item.scenarioId)) item.tier = tiers.get(item.scenarioId);
  }
  if (!selected.length) {
    const reason = gaps.length ? 'No checks selected. Missing coverage remains unverified.'
      : plan.deferred.length ? `No build-tier scenarios changed since ${options.changedSince}; ${plan.deferred.length} regression scenario(s) deferred (--regressions).`
      : `No evaluated skills changed since ${options.changedSince}; skipping behavioral evals.`;
    const skipped = { skipped: true, status: 'skipped', changedSince: options.changedSince, offlineTestsRequired,
      reason, deferred: plan.deferred, gaps, plan, total: 0, passed: 0, failed: 0, totalCostUsd: 0, results: [] };
    if (options.reportPath) writeReportFile(options.reportPath, skipped);
    stdout(options.json ? JSON.stringify(skipped, null, 2) + '\n' : reason + '\n' + formatPlanText(plan));
    return 0;
  }

  if (options.planOnly) {
    const payload = { dryRun: true, offlineTestsRequired, plan };
    if (options.reportPath) writeReportFile(options.reportPath, payload);
    if (options.json) stdout(`${JSON.stringify(payload, null, 2)}\n`);
    else stdout(formatPlanText(plan));
    return plan.budget.fits ? 0 : 1;
  }

  if (live && options.ticket && (options.runner === 'command' || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY)) {
    stderr('Stabilization allows subscription runs only. Remove API keys and custom commands.\n');
    return 1;
  }
  const runnersByKey = new Map();
  const runnerFor = ({ runner: entryRunner, model: entryModel }) => {
    const key = `${entryRunner}:${entryModel}`;
    if (!runnersByKey.has(key)) {
      runnersByKey.set(
        key,
        runnerFactory({
          ...options,
          runner: entryRunner,
          model: entryModel,
        }),
      );
    }
    return runnersByKey.get(key);
  };

  // Validate runner creation up front for explicit single-runner requests
  if (options.runner !== 'policy') {
    try {
      runnerFor({ runner: options.runner, model: options.model });
    } catch (error) {
      stderr(`${error.message}\n`);
      return 1;
    }
  }

  if (!options.json) {
    stdout(
      `Running ${plan.totals.scenarioCount} scenario(s) (${plan.totals.freshEntryCount} fresh, ${plan.totals.reusedCount} reused, scope: ${scope})...\n`,
    );
  }

  const report = await runEvalSuite({
    plan,
    runnerFor,
    repoRoot,
    keepTemp: options.keepTemp,
    cacheDir: writeCacheDir,
    budgetLedgerPath,
    allowReuse,
    concurrency: options.concurrency,
    signal,
    onResult: options.json
      ? undefined
      : (entry) => {
          stdout(`${formatLine(entry)}\n`);
        },
  });

  if (options.reportPath) writeReportFile(options.reportPath, report);

  if (options.json) {
    stdout(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    const secs = (report.durationMs / 1000).toFixed(1);
    const costLabel =
      report.totalCostUsd === null
        ? `known $${report.costs.knownCostUsd.toFixed(4)} + ${report.costs.unknownCount} unknown`
        : `$${report.totalCostUsd.toFixed(4)}`;
    const quotaPart =
      report.quotaLimited > 0 ? `, ${report.quotaLimited} quota-limited (non-blocking)` : '';
    stdout(
      `\nSummary [${report.status.toUpperCase()}]: ${report.passed} passed (${report.reused} reused), ` +
        `${report.failed} failed, ${report.inconclusive} inconclusive, ${report.incomplete} incomplete${quotaPart} ` +
        `(${secs}s, ${costLabel})\n`,
    );
    stdout(`Remaining estimate $${report.remainingUsd.toFixed(5)}. Recheck: ${report.nextCommand}\n`);
    for (const gap of report.gaps) stdout(`COVERAGE GAP: ${gap}\n`);
    if (report.budgetStopReason) stdout(`Budget stop: ${report.budgetStopReason}\n`);
    if (report.warnings?.length > 0) {
      for (const warning of report.warnings) {
        stdout(`Warning: ${warning}\n`);
      }
    }
    if (report.outstandingCases.length > 0) {
      stdout(`Outstanding cases (${report.outstandingCases.length}):\n`);
      for (const c of report.outstandingCases) {
        stdout(`  - ${c.scenarioId} [${c.model}] × ${c.requiredTrials}: ${c.reason}\n`);
      }
    }
    if (report.quotaLimitedCases?.length > 0) {
      stdout(`Quota-limited cases (${report.quotaLimitedCases.length}, non-blocking — rerun when quota resets):\n`);
      for (const c of report.quotaLimitedCases) {
        stdout(`  - ${c.scenarioId} [${c.model}] × ${c.requiredTrials}: ${c.reason}\n`);
      }
    }
  }

  return report.status === 'pass' ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const controller = new AbortController();
  process.once('SIGINT', () => controller.abort());
  main(process.argv.slice(2), { signal: controller.signal }).then(
    (code) => { process.exitCode = code; },
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    },
  );
}
