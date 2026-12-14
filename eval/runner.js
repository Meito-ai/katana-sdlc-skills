import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

import { computeScenarioFingerprint, lookupCachedEvidence, writeCachedEvidence } from './cache.js';
import {
  DEFAULT_CLAUDE_MODEL,
  DEFAULT_CODEX_MODEL,
  MAX_PROVIDER_RETRIES,
  checkBudgetFit,
  estimateCostFromTokens,
  estimateScenarioCost,
  readMonthlyLedger,
  recordMonthlySpend,
  resolveTrialMatrix,
  summarizeCosts,
  validateModelSelection,
} from './policy.js';
import { buildIsolatedEnv, prepareScenarioWorkspace, readExternalOps, readTrace } from './workspace.js';

/** Error thrown by a model CLI/provider (timeout, non-zero exit, malformed CLI output) — distinct from contract violations. */
export class EvalProviderError extends Error {
  constructor(message, { retryable = true, code = 'PROVIDER_ERROR' } = {}) {
    super(message);
    this.name = 'EvalProviderError';
    this.retryable = retryable;
    this.code = code;
  }
}

/** Detects subscription usage/quota or rate-limit errors reported by model CLIs. */
export function isQuotaLimitMessage(text) {
  return /usage limit|hit your (?:usage )?limit|quota exceeded|insufficient_quota|rate limit exceeded|rate_limit_error|credit balance is too low|too many requests|\b429\b/i.test(
    String(text ?? ''),
  );
}

const versionCache = new Map();

/** Resolves a CLI binary's version string once per process, returning `null` if unavailable. */
export function resolveCliVersion(bin) {
  if (versionCache.has(bin)) return versionCache.get(bin);
  try {
    const out = execFileSync(bin, ['--version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 5000,
    });
    const firstLine = out
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('WARNING:'));
    const version = firstLine || null;
    versionCache.set(bin, version);
    return version;
  } catch {
    versionCache.set(bin, null);
    return null;
  }
}

function currentGitHead(repoRoot) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return 'unknown';
  }
}

/** Builds the CLI argument list for headless isolated `codex exec` runs. */
export function buildCodexArgs({
  workDir,
  runDir,
  model = DEFAULT_CODEX_MODEL,
  lastMessageFile,
  sandbox = 'danger-full-access',
  disallowedTools,
} = {}) {
  const args = [
    'exec',
    '--model',
    model,
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    '--skip-git-repo-check',
  ];
  if (sandbox === 'danger-full-access') {
    args.push('--dangerously-bypass-approvals-and-sandbox');
  } else {
    args.push('--sandbox', sandbox);
  }
  args.push('--cd', workDir, '--add-dir', runDir, '--json');
  const disableSubagents =
    Array.isArray(disallowedTools) &&
    disallowedTools.some((tool) => tool === 'Agent' || tool === 'Task');
  if (disableSubagents) {
    args.push('--disable', 'multi_agent');
  } else {
    args.push('--enable', 'multi_agent_v2');
  }
  if (lastMessageFile) {
    args.push('--output-last-message', lastMessageFile);
  }
  args.push('-');
  return args;
}

/** Parses `codex exec --json` JSONL events plus optional `-o` last-message file into reply, tokens, and estimated cost. */
export function parseCodexJsonlOutput(stdout, lastMessageText = '', model = DEFAULT_CODEX_MODEL, billingMode = 'subscription-estimate') {
  const lines = String(stdout ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let lastAgentText = '';
  let resolvedModel = model;
  let usage = null;
  let failureMessage = null;

  for (const line of lines) {
    if (!line.startsWith('{')) continue;
    let evt;
    try {
      evt = JSON.parse(line);
    } catch {
      continue;
    }
    if (evt.type === 'error' || evt.type === 'turn.failed') {
      failureMessage = evt.message || evt.error?.message || JSON.stringify(evt);
    }
    if (evt.model && typeof evt.model === 'string') {
      resolvedModel = evt.model;
    }
    if (evt.type === 'item.completed' && evt.item?.type === 'agent_message' && typeof evt.item.text === 'string') {
      lastAgentText = evt.item.text;
    }
    if (evt.type === 'turn.completed' && evt.usage && typeof evt.usage === 'object') {
      const prev = usage ?? { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
      usage = {
        inputTokens: prev.inputTokens + (Number(evt.usage.input_tokens) || 0),
        cachedInputTokens: prev.cachedInputTokens + (Number(evt.usage.cached_input_tokens) || 0),
        outputTokens: prev.outputTokens + (Number(evt.usage.output_tokens) || 0),
      };
    }
  }

  if (failureMessage) {
    const isQuotaLimit = isQuotaLimitMessage(failureMessage);
    throw new EvalProviderError(`codex returned an error: ${failureMessage}`, {
      retryable: !isQuotaLimit,
      code: isQuotaLimit ? 'QUOTA_LIMIT' : 'PROVIDER_ERROR',
    });
  }

  const reply = String(lastMessageText || lastAgentText || '').trim();
  if (!reply) {
    throw new EvalProviderError('codex produced empty output', { retryable: true });
  }

  const costUsd = estimateCostFromTokens({ model, usage });
  return {
    reply,
    costUsd,
    billingMode,
    usage,
    resolvedModel,
  };
}

/** Builds the CLI argument list for headless isolated `claude -p` execution inside an eval runDir. */
export function buildClaudeArgs({
  runDir,
  model,
  maxBudgetUsd,
  disallowedTools,
  allowDiscovery = false,
} = {}) {
  const args = [
    '-p',
    '--output-format',
    'json',
    '--no-session-persistence',
    '--safe-mode',
    '--strict-mcp-config',
    '--mcp-config',
    '{"mcpServers":{}}',
    '--setting-sources',
    'project',
    '--no-chrome',
    '--permission-mode',
    'bypassPermissions',
    '--add-dir',
    runDir,
  ];
  if (!allowDiscovery) args.push('--disable-slash-commands');
  if (model) args.push('--model', model);
  if (maxBudgetUsd !== undefined && maxBudgetUsd !== '') args.push('--max-budget-usd', String(maxBudgetUsd));
  if (Array.isArray(disallowedTools) && disallowedTools.length > 0) {
    args.push('--disallowedTools', disallowedTools.join(','));
  }
  return args;
}

/** Parses `claude -p --output-format json` stdout into `{ reply, costUsd, usage, resolvedModel, durationMs, raw }`. */
export function parseClaudeJsonOutput(stdout, model = DEFAULT_CLAUDE_MODEL, billingMode = 'subscription-estimate') {
  const trimmed = String(stdout ?? '').trim();
  if (!trimmed) throw new EvalProviderError('claude produced empty output', { retryable: true });
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    throw new EvalProviderError(`failed to parse claude JSON output: ${error.message}\nRaw output: ${trimmed.slice(0, 400)}`, {
      retryable: true,
    });
  }
  if (parsed.is_error) {
    const detail = parsed.result ?? JSON.stringify(parsed);
    const isQuotaLimit = isQuotaLimitMessage(detail);
    throw new EvalProviderError(`claude returned an error: ${detail}`, {
      retryable: !isQuotaLimit,
      code: isQuotaLimit ? 'QUOTA_LIMIT' : 'PROVIDER_ERROR',
    });
  }

  const rawUsage = parsed.usage && typeof parsed.usage === 'object' ? parsed.usage : null;
  const usage = rawUsage
    ? {
        inputTokens: Number(rawUsage.input_tokens ?? 0),
        cachedInputTokens: Number(rawUsage.cache_read_input_tokens ?? 0),
        cacheCreationInputTokens: Number(rawUsage.cache_creation_input_tokens ?? 0),
        outputTokens: Number(rawUsage.output_tokens ?? 0),
      }
    : null;

  const modelKeys = parsed.modelUsage && typeof parsed.modelUsage === 'object' ? Object.keys(parsed.modelUsage) : [];
  const resolvedModel = modelKeys[0] || model || null;

  let costUsd = null;
  if (typeof parsed.total_cost_usd === 'number' && Number.isFinite(parsed.total_cost_usd)) {
    costUsd = parsed.total_cost_usd;
  } else if (usage && model) {
    costUsd = estimateCostFromTokens({ model, usage });
  }

  return {
    reply: String(parsed.result ?? ''),
    costUsd,
    billingMode,
    usage,
    resolvedModel,
    durationMs: typeof parsed.duration_ms === 'number' ? parsed.duration_ms : null,
    raw: parsed,
  };
}

function spawnWithStdin(command, args, { cwd, env, stdin, timeoutMs }) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(command, args, {
      cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            child.kill('SIGTERM');
            setTimeout(() => child.kill('SIGKILL'), 3000).unref();
          }, timeoutMs)
        : null;

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (error) => {
      if (timer) clearTimeout(timer);
      rejectPromise(error);
    });

    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      if (timedOut) {
        rejectPromise(new EvalProviderError(`runner timed out after ${timeoutMs} ms`, { retryable: true, code: 'TIMEOUT' }));
        return;
      }
      resolvePromise({ code: code ?? 1, stdout, stderr });
    });

    child.stdin.end(stdin, 'utf8');
  });
}

/**
 * A scenario's own `timeoutMs`, for one that fans out many sub-agents, wins over the runner's
 * default; a larger `--timeout` on the command line still wins over both.
 */
function scenarioTimeout(scenario, timeoutMs) {
  return Math.max(scenario?.timeoutMs ?? 0, timeoutMs);
}

/** Creates an isolated runner backed by the local `codex` CLI (`gpt-6.1-terra` by default). */
export function createCodexRunner({
  model = DEFAULT_CODEX_MODEL,
  timeoutMs = 180_000,
  bin = 'codex',
  sandbox = 'danger-full-access',
  isolation = { mode: 'isolated-home', container: false },
} = {}) {
  const { model: pinnedModel } = validateModelSelection({ runner: 'codex', model });
  const cliVersion = resolveCliVersion(bin);
  const billingMode = process.env.OPENAI_API_KEY ? 'direct-api' : 'subscription-estimate';

  const run = async ({ scenario, prompt, workDir, runDir, binDir, homeDir, tmpDir }) => {
    const lastMessageFile = join(runDir, `codex-last-${Date.now()}-${Math.random().toString(16).slice(2)}.txt`);
    const args = buildCodexArgs({
      workDir,
      runDir,
      model: pinnedModel,
      lastMessageFile,
      sandbox,
      disallowedTools: scenario?.disallowedTools,
    });
    const env = buildIsolatedEnv({
      runDir,
      binDir: binDir || join(runDir, 'bin'),
      homeDir: homeDir || join(runDir, 'home'),
      tmpDir: tmpDir || join(runDir, 'tmp'),
      runner: 'codex',
      baseEnv: process.env,
      extraEnv: scenario?.env,
    });

    const started = Date.now();
    let res;
    try {
      res = await spawnWithStdin(bin, args, { cwd: workDir, env, stdin: prompt, timeoutMs: scenarioTimeout(scenario, timeoutMs) });
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new EvalProviderError(`\`${bin}\` CLI not found in PATH. Install Codex CLI and sign in.`, {
          retryable: false,
          code: 'ENOENT',
        });
      }
      throw error;
    }

    if (res.code !== 0) {
      const detail = res.stderr.trim() || res.stdout.trim() || `exit code ${res.code}`;
      const isQuotaLimit = isQuotaLimitMessage(detail);
      throw new EvalProviderError(`\`${bin}\` exited with code ${res.code}: ${detail}`, {
        retryable: !isQuotaLimit,
        code: isQuotaLimit ? 'QUOTA_LIMIT' : 'PROVIDER_ERROR',
      });
    }

    const lastText = existsSync(lastMessageFile) ? readFileSync(lastMessageFile, 'utf8') : '';
    const parsed = parseCodexJsonlOutput(res.stdout, lastText, pinnedModel, billingMode);
    return {
      reply: parsed.reply,
      costUsd: parsed.costUsd,
      billingMode: parsed.billingMode,
      usage: parsed.usage,
      resolvedModel: parsed.resolvedModel,
      durationMs: Date.now() - started,
    };
  };

  run.meta = {
    runner: 'codex',
    model: pinnedModel,
    cliVersion,
    isolation,
    runnerConfig: { bin, sandbox, timeoutMs },
  };
  return run;
}

/** Creates an isolated runner backed by the local `claude` CLI (`claude-sonnet-5-5` by default). */
export function createClaudeRunner({
  model = DEFAULT_CLAUDE_MODEL,
  maxBudgetUsd,
  timeoutMs = 180_000,
  bin = 'claude',
  isolation = { mode: 'isolated-home', container: false },
} = {}) {
  const { model: pinnedModel } = validateModelSelection({ runner: 'claude', model });
  const cliVersion = resolveCliVersion(bin);
  const billingMode = process.env.ANTHROPIC_API_KEY ? 'direct-api' : 'subscription-estimate';

  const run = async ({ scenario, prompt, workDir, runDir, binDir, homeDir, tmpDir }) => {
    const args = buildClaudeArgs({
      runDir,
      model: pinnedModel,
      maxBudgetUsd,
      disallowedTools: scenario?.disallowedTools,
      allowDiscovery: Boolean(scenario?.allowDiscovery),
    });
    const env = buildIsolatedEnv({
      runDir,
      binDir: binDir || join(runDir, 'bin'),
      homeDir: homeDir || join(runDir, 'home'),
      tmpDir: tmpDir || join(runDir, 'tmp'),
      runner: 'claude',
      baseEnv: process.env,
      extraEnv: scenario?.env,
    });

    const started = Date.now();
    let res;
    try {
      res = await spawnWithStdin(bin, args, { cwd: workDir, env, stdin: prompt, timeoutMs: scenarioTimeout(scenario, timeoutMs) });
    } catch (error) {
      if (error.code === 'ENOENT') {
        throw new EvalProviderError(
          `\`${bin}\` CLI not found in PATH. Install Claude Code and authenticate (\`claude auth\` or \`ANTHROPIC_API_KEY\`), or pass \`--runner command\` with \`EVAL_CMD\`.`,
          { retryable: false, code: 'ENOENT' },
        );
      }
      throw error;
    }

    if (res.code !== 0) {
      const detail = res.stderr.trim() || res.stdout.trim() || `exit code ${res.code}`;
      const isQuotaLimit = isQuotaLimitMessage(detail);
      throw new EvalProviderError(`\`${bin}\` exited with code ${res.code}: ${detail}`, {
        retryable: !isQuotaLimit,
        code: isQuotaLimit ? 'QUOTA_LIMIT' : 'PROVIDER_ERROR',
      });
    }

    const parsed = parseClaudeJsonOutput(res.stdout, pinnedModel, billingMode);
    return {
      reply: parsed.reply,
      costUsd: parsed.costUsd,
      billingMode: parsed.billingMode,
      usage: parsed.usage,
      resolvedModel: parsed.resolvedModel,
      durationMs: parsed.durationMs ?? Date.now() - started,
    };
  };

  run.meta = {
    runner: 'claude',
    model: pinnedModel,
    cliVersion,
    isolation,
    runnerConfig: { bin, maxBudgetUsd: maxBudgetUsd ?? null, timeoutMs },
  };
  return run;
}

/**
 * Creates a runner backed by an arbitrary shell command (`EVAL_CMD` / `--cmd`).
 * The prompt is piped on stdin and `KATANA_EVAL_*` env vars expose the isolated workspace paths.
 */
export function createCommandRunner({ command, timeoutMs = 180_000, isolation = { mode: 'isolated-home', container: false } } = {}) {
  if (!command || !String(command).trim()) {
    throw new Error('command runner requires --cmd <command> or EVAL_CMD');
  }
  const run = async ({ scenario, prompt, workDir, skillDir, ioDir, runDir, binDir, homeDir, tmpDir }) => {
    const started = Date.now();
    const env = buildIsolatedEnv({
      runDir,
      binDir: binDir || join(runDir, 'bin'),
      homeDir: homeDir || join(runDir, 'home'),
      tmpDir: tmpDir || join(runDir, 'tmp'),
      runner: 'command',
      baseEnv: process.env,
      extraEnv: {
        ...scenario?.env,
        KATANA_EVAL_WORKDIR: workDir,
        KATANA_EVAL_SKILL_DIR: skillDir,
        KATANA_EVAL_IO_DIR: ioDir,
        KATANA_EVAL_RUN_DIR: runDir,
      },
    });
    const res = await spawnWithStdin('/bin/sh', ['-c', command], {
      cwd: workDir,
      env,
      stdin: prompt,
      timeoutMs: scenarioTimeout(scenario, timeoutMs),
    });
    if (res.code !== 0) {
      const detail = res.stderr.trim() || res.stdout.trim() || `exit code ${res.code}`;
      throw new EvalProviderError(`EVAL_CMD exited with code ${res.code}: ${detail}`, { retryable: true });
    }
    return {
      reply: res.stdout,
      costUsd: null,
      billingMode: 'unknown',
      usage: null,
      resolvedModel: 'custom-command',
      durationMs: Date.now() - started,
    };
  };

  run.meta = {
    runner: 'command',
    model: 'custom-command',
    cliVersion: 'command',
    isolation,
    runnerConfig: { command, timeoutMs },
  };
  return run;
}

/**
 * Builds a model-free execution plan detailing selection reasons, cache reuse,
 * fresh trials by model, API-equivalent cost estimates, and budget checks.
 */
export function buildExecutionPlan({
  scenarios = [],
  selectionReasons = new Map(),
  mode = 'standard',
  scope = 'routine-pr',
  runner,
  model,
  diagnosticTrials = 1,
  cacheDir,
  budgetLedgerPath,
  allowReuse = true,
  allowReuseInComprehensive = false,
  repoRoot,
  runnerMetaResolver,
  now = new Date(),
} = {}) {
  const effectiveAllowReuse = allowReuse && (mode === 'standard' || (mode === 'comprehensive' && allowReuseInComprehensive));
  const commit = repoRoot ? currentGitHead(repoRoot) : 'unknown';
  const ledger = readMonthlyLedger(budgetLedgerPath, { now });

  const items = [];
  const freshTrialsByModel = {};
  let reusedCount = 0;
  let freshEntryCount = 0;
  let estimatedRunUsd = 0;

  for (const scenario of scenarios) {
    const risk = scenario.risk ?? 'standard';
    const matrix = resolveTrialMatrix({
      risk,
      mode,
      diagnosticTrials,
      runner,
      model,
    });

    const reasons = selectionReasons.get(scenario.id) ?? ['explicitly requested'];

    for (const entry of matrix) {
      const meta = runnerMetaResolver
        ? runnerMetaResolver(entry.runner, entry.model)
        : {
            runner: entry.runner,
            model: entry.model,
            cliVersion: entry.runner === 'codex' ? resolveCliVersion('codex') : entry.runner === 'claude' ? resolveCliVersion('claude') : 'command',
            isolation: { mode: 'isolated-home', container: false },
            runnerConfig: {},
          };

      const fp = computeScenarioFingerprint({
        scenario,
        repoRoot,
        runner: meta.runner,
        model: meta.model,
        cliVersion: meta.cliVersion,
        isolation: meta.isolation,
        riskPolicy: { risk, trials: entry.trials, mode },
        runnerConfig: meta.runnerConfig,
      });

      const cached =
        effectiveAllowReuse && fp.fingerprint
          ? lookupCachedEvidence({
              cacheDir,
              fingerprint: fp.fingerprint,
              requiredTrials: entry.trials,
              allowReuse: true,
            })
          : null;

      const perTrialEstimate = estimateScenarioCost({
        category: scenario.category ?? (scenario.kind === 'journey' ? 'journey' : 'classification'),
        model: entry.model,
      });
      const freshTrials = cached ? 0 : entry.trials;
      const itemEstimatedUsd = Math.round(perTrialEstimate * freshTrials * 100_000) / 100_000;

      if (cached) {
        reusedCount += 1;
      } else {
        freshEntryCount += 1;
        freshTrialsByModel[entry.model] = (freshTrialsByModel[entry.model] ?? 0) + freshTrials;
        estimatedRunUsd += itemEstimatedUsd;
      }

      items.push({
        scenario,
        scenarioId: scenario.id,
        skill: scenario.skill,
        suite: scenario.suite ?? 'mandatory',
        risk,
        kind: scenario.kind ?? 'atomic',
        reasons,
        runner: entry.runner,
        model: entry.model,
        meta,
        requiredTrials: entry.trials,
        freshTrials,
        fingerprint: fp.fingerprint,
        unknownInputs: fp.unknownInputs,
        cached,
        perTrialEstimateUsd: perTrialEstimate,
        estimatedCostUsd: itemEstimatedUsd,
      });
    }
  }

  estimatedRunUsd = Math.round(estimatedRunUsd * 100_000) / 100_000;
  const budget = checkBudgetFit({
    scope,
    estimatedRunUsd,
    monthlySpentUsd: ledger.totalEstimatedUsd,
    monthlyUnknownCount: ledger.unknownCount,
  });

  const outstandingCases = budget.fits
    ? []
    : items
        .filter((item) => !item.cached)
        .map((item) => ({
          scenarioId: item.scenarioId,
          runner: item.runner,
          model: item.model,
          requiredTrials: item.requiredTrials,
          estimatedCostUsd: item.estimatedCostUsd,
          reason: budget.reason,
        }));

  return {
    timestamp: now.toISOString(),
    commit,
    mode,
    scope,
    allowReuse: effectiveAllowReuse,
    items,
    totals: {
      scenarioCount: scenarios.length,
      entryCount: items.length,
      reusedCount,
      freshEntryCount,
      freshTrialsByModel,
      estimatedCostUsd: estimatedRunUsd,
    },
    budget,
    outstandingCases,
  };
}

async function runSingleWorkspaceTrial({ scenario, runnerFn, repoRoot, keepTemp }) {
  const started = Date.now();
  const ws = prepareScenarioWorkspace(scenario, { repoRoot, keepTemp });

  try {
    if (scenario.kind === 'journey' && Array.isArray(ws.steps) && ws.steps.length > 0) {
      const stepResults = [];
      let totalCost = 0;
      let anyUnknownCost = false;
      let billingMode = 'subscription-estimate';
      let resolvedModel = null;
      const totalUsage = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
      let anyUsage = false;

      for (const step of ws.steps) {
        const stepPrompt = step.buildPrompt({
          workDir: ws.workDir,
          ioDir: ws.ioDir,
          runDir: ws.runDir,
          deployedSkills: ws.deployedSkills,
          prevResults: stepResults,
          context: ws.context,
        });
        let runOutput;
        try {
          runOutput = await runnerFn({
            scenario,
            step,
            prompt: stepPrompt,
            workDir: ws.workDir,
            skillDir: ws.deployedSkills[step.skill] ?? ws.skillDir,
            ioDir: ws.ioDir,
            runDir: ws.runDir,
            binDir: ws.binDir,
            homeDir: ws.homeDir,
            tmpDir: ws.tmpDir,
            context: ws.context,
          });
        } catch (stepError) {
          const isQuotaLimit = stepError instanceof EvalProviderError && stepError.code === 'QUOTA_LIMIT';
          if (isQuotaLimit) {
            return {
              status: 'quota-limited',
              errorCode: 'QUOTA_LIMIT',
              retryable: false,
              contractViolation: false,
              durationMs: Date.now() - started,
              costUsd: anyUnknownCost ? null : Math.round(totalCost * 100_000) / 100_000,
              billingMode,
              usage: anyUsage ? totalUsage : null,
              resolvedModel,
              traceCount: readTrace(ws.traceFile).length,
              externalOpsCount: readExternalOps(ws.externalOpsFile).length,
              error: stepError.message,
              ...(keepTemp ? { runDir: ws.runDir } : {}),
            };
          }
          throw stepError;
        }
        const trace = readTrace(ws.traceFile);
        const externalOps = readExternalOps(ws.externalOpsFile);
        if (typeof runOutput?.costUsd === 'number' && Number.isFinite(runOutput.costUsd)) {
          totalCost += runOutput.costUsd;
        } else {
          anyUnknownCost = true;
        }
        if (runOutput?.billingMode) billingMode = runOutput.billingMode;
        if (runOutput?.resolvedModel) resolvedModel = runOutput.resolvedModel;
        if (runOutput?.usage) {
          anyUsage = true;
          totalUsage.inputTokens += runOutput.usage.inputTokens ?? 0;
          totalUsage.cachedInputTokens += runOutput.usage.cachedInputTokens ?? 0;
          totalUsage.outputTokens += runOutput.usage.outputTokens ?? 0;
        }
        const stepRecord = {
          name: step.name,
          skill: step.skill,
          reply: runOutput?.reply ?? '',
          costUsd: typeof runOutput?.costUsd === 'number' ? runOutput.costUsd : null,
          durationMs: runOutput?.durationMs ?? null,
        };
        if (step.verify) {
          try {
            step.verify({ reply: stepRecord.reply, trace, externalOps, context: ws.context, prevResults: stepResults });
          } catch (verifyError) {
            return {
              status: 'fail',
              contractViolation: true,
              durationMs: Date.now() - started,
              costUsd: anyUnknownCost ? null : Math.round(totalCost * 100_000) / 100_000,
              billingMode,
              usage: anyUsage ? totalUsage : null,
              resolvedModel,
              traceCount: trace.length,
              externalOpsCount: externalOps.length,
              error: verifyError instanceof Error ? verifyError.message : String(verifyError),
              replyPreview: String(stepRecord.reply ?? '').slice(0, 2000),
              ...(keepTemp ? { runDir: ws.runDir } : {}),
            };
          }
        }
        stepResults.push(stepRecord);
      }

      const trace = readTrace(ws.traceFile);
      const externalOps = readExternalOps(ws.externalOpsFile);
      try {
        scenario.verify({
          steps: stepResults,
          reply: stepResults[stepResults.length - 1]?.reply ?? '',
          trace,
          externalOps,
          context: ws.context,
        });
      } catch (verifyError) {
        return {
          status: 'fail',
          contractViolation: true,
          durationMs: Date.now() - started,
          costUsd: anyUnknownCost ? null : Math.round(totalCost * 100_000) / 100_000,
          billingMode,
          usage: anyUsage ? totalUsage : null,
          resolvedModel,
          traceCount: trace.length,
          externalOpsCount: externalOps.length,
          error: verifyError instanceof Error ? verifyError.message : String(verifyError),
          replyPreview: String(stepResults[stepResults.length - 1]?.reply ?? '').slice(0, 2000),
          ...(keepTemp ? { runDir: ws.runDir } : {}),
        };
      }

      return {
        status: 'pass',
        durationMs: Date.now() - started,
        costUsd: anyUnknownCost ? null : Math.round(totalCost * 100_000) / 100_000,
        billingMode,
        usage: anyUsage ? totalUsage : null,
        resolvedModel,
        traceCount: trace.length,
        externalOpsCount: externalOps.length,
        error: null,
        ...(keepTemp ? { runDir: ws.runDir } : {}),
      };
    }

    const runOutput = await runnerFn({
      scenario,
      prompt: ws.prompt,
      workDir: ws.workDir,
      skillDir: ws.skillDir,
      ioDir: ws.ioDir,
      runDir: ws.runDir,
      binDir: ws.binDir,
      homeDir: ws.homeDir,
      tmpDir: ws.tmpDir,
      context: ws.context,
    });
    const trace = readTrace(ws.traceFile);
    const externalOps = readExternalOps(ws.externalOpsFile);
    const costUsd = typeof runOutput?.costUsd === 'number' && Number.isFinite(runOutput.costUsd) ? runOutput.costUsd : null;

    try {
      scenario.verify({
        reply: runOutput?.reply ?? '',
        trace,
        externalOps,
        context: ws.context,
      });
    } catch (verifyError) {
      return {
        status: 'fail',
        contractViolation: true,
        durationMs: Date.now() - started,
        costUsd,
        billingMode: runOutput?.billingMode ?? 'subscription-estimate',
        usage: runOutput?.usage ?? null,
        resolvedModel: runOutput?.resolvedModel ?? null,
        traceCount: trace.length,
        externalOpsCount: externalOps.length,
        error: verifyError instanceof Error ? verifyError.message : String(verifyError),
        replyPreview: String(runOutput?.reply ?? '').slice(0, 2000),
        ...(keepTemp ? { runDir: ws.runDir } : {}),
      };
    }

    return {
      status: 'pass',
      durationMs: Date.now() - started,
      costUsd,
      billingMode: runOutput?.billingMode ?? 'subscription-estimate',
      usage: runOutput?.usage ?? null,
      resolvedModel: runOutput?.resolvedModel ?? null,
      traceCount: trace.length,
      externalOpsCount: externalOps.length,
      error: null,
      ...(keepTemp ? { runDir: ws.runDir } : {}),
    };
  } catch (error) {
    const isProvider = error instanceof EvalProviderError;
    const isQuotaLimit = isProvider && error.code === 'QUOTA_LIMIT';
    const retryable = isProvider ? error.retryable : false;
    return {
      status: isQuotaLimit ? 'quota-limited' : isProvider ? 'provider-error' : 'fail',
      errorCode: isProvider ? error.code : null,
      retryable,
      contractViolation: !isProvider,
      durationMs: Date.now() - started,
      costUsd: isQuotaLimit ? 0 : null,
      billingMode: 'subscription-estimate',
      usage: null,
      resolvedModel: null,
      traceCount: readTrace(ws.traceFile).length,
      externalOpsCount: readExternalOps(ws.externalOpsFile).length,
      error: error instanceof Error ? error.message : String(error),
      ...(keepTemp ? { runDir: ws.runDir } : {}),
    };
  } finally {
    ws.cleanup();
  }
}

/**
 * Executes either a legacy `{ scenarios, runner }` list or a policy-aware `plan`
 * with multi-trial execution, retry-once-within-budget for provider/timeout failures,
 * strict unknown-cost preservation, live budget enforcement, and content-addressed evidence reuse.
 */
export async function runEvalSuite({
  plan,
  scenarios,
  runner,
  runnerFor,
  repoRoot,
  keepTemp = false,
  cacheDir,
  budgetLedgerPath,
  allowReuse = true,
  concurrency = 1,
  onResult,
  now = new Date(),
} = {}) {
  const suiteStart = Date.now();

  // Legacy single-runner direct invocation compatibility
  if (!plan) {
    const legacyResults = [];
    const costEntries = [];
    for (const scenario of scenarios ?? []) {
      const attempt = await runSingleWorkspaceTrial({ scenario, runnerFn: runner, repoRoot, keepTemp });
      const status = attempt.status === 'provider-error' ? 'inconclusive' : attempt.status;
      costEntries.push({ costUsd: attempt.costUsd, billingMode: attempt.billingMode });
      const entry = {
        id: scenario.id,
        skill: scenario.skill,
        status,
        durationMs: attempt.durationMs,
        costUsd: attempt.costUsd,
        traceCount: attempt.traceCount,
        error: attempt.error,
        ...(keepTemp && attempt.runDir ? { runDir: attempt.runDir } : {}),
      };
      legacyResults.push(entry);
      if (onResult) onResult(entry);
    }

    const costs = summarizeCosts(costEntries);
    const passed = legacyResults.filter((r) => r.status === 'pass').length;
    const failed = legacyResults.filter((r) => r.status === 'fail').length;
    const inconclusive = legacyResults.filter((r) => r.status === 'inconclusive').length;
    const quotaLimited = legacyResults.filter((r) => r.status === 'quota-limited').length;
    const quotaLimitedCases = legacyResults
      .filter((r) => r.status === 'quota-limited')
      .map((r) => ({ scenarioId: r.id, runner: null, model: null, requiredTrials: 1, reason: r.error }));
    return {
      timestamp: now.toISOString(),
      status: failed > 0 ? 'fail' : inconclusive > 0 ? 'inconclusive' : 'pass',
      total: legacyResults.length,
      passed,
      failed,
      inconclusive,
      incomplete: 0,
      quotaLimited,
      reused: 0,
      inconsistentCount: 0,
      durationMs: Date.now() - suiteStart,
      totalCostUsd: costs.verifiable ? costs.knownCostUsd : null,
      costs,
      outstandingCases: [],
      quotaLimitedCases,
      warnings:
        quotaLimited > 0
          ? [`Model hit usage/quota limit (non-blocking): ${quotaLimited} case(s) skipped; rerun when quota resets.`]
          : [],
      results: legacyResults,
    };
  }

  // Plan-driven execution
  const ledger = readMonthlyLedger(budgetLedgerPath, { now });
  const results = [];
  const allCostEntries = [];
  const outstandingCases = [];
  const quotaLimitedCases = [];
  const quotaLimitedModels = new Map();

  // Pre-run budget check: if the required plan exceeds scope or monthly ceiling, stop before running.
  if (!plan.budget.fits) {
    for (const item of plan.items) {
      if (item.cached) {
        results.push({
          id: item.scenarioId,
          skill: item.skill,
          suite: item.suite,
          risk: item.risk,
          kind: item.kind,
          runner: item.runner,
          model: item.model,
          resolvedModel: item.cached.resolvedModel ?? item.model,
          cliVersion: item.cached.cliVersion,
          isolation: item.meta.isolation,
          runnerConfig: item.meta.runnerConfig,
          status: 'pass',
          reused: true,
          inconsistent: false,
          provenance: item.cached.provenance,
          fingerprint: item.fingerprint,
          trials: item.cached.trials,
          durationMs: 0,
          costUsd: 0,
          billingMode: 'reused',
          error: null,
        });
      } else {
        outstandingCases.push({
          scenarioId: item.scenarioId,
          runner: item.runner,
          model: item.model,
          requiredTrials: item.requiredTrials,
          estimatedCostUsd: item.estimatedCostUsd,
          reason: plan.budget.reason,
        });
      }
    }

    const costs = summarizeCosts([]);
    return {
      timestamp: now.toISOString(),
      commit: plan.commit,
      mode: plan.mode,
      scope: plan.scope,
      status: 'incomplete',
      budgetStopReason: plan.budget.reason,
      total: results.length,
      passed: results.length,
      failed: 0,
      inconclusive: 0,
      incomplete: outstandingCases.length,
      quotaLimited: 0,
      reused: results.length,
      inconsistentCount: 0,
      durationMs: Date.now() - suiteStart,
      totalCostUsd: 0,
      costs,
      budget: plan.budget,
      outstandingCases,
      quotaLimitedCases: [],
      warnings: [],
      missingCoverage: outstandingCases.map((c) => `${c.scenarioId} (${c.model}, ${c.requiredTrials} trial(s)): ${c.reason}`),
      results,
    };
  }

  let runSpentUsd = 0;
  let reservedUsd = 0;
  let budgetExhaustedReason = null;

  const tryReserve = (estimateUsd) => {
    if (budgetExhaustedReason) return false;
    const projectedFit = checkBudgetFit({
      scope: plan.scope,
      estimatedRunUsd: runSpentUsd + reservedUsd + estimateUsd,
      monthlySpentUsd: ledger.totalEstimatedUsd,
      monthlyUnknownCount: ledger.unknownCount,
    });
    if (!projectedFit.fits) {
      budgetExhaustedReason = projectedFit.reason;
      return false;
    }
    reservedUsd += estimateUsd;
    return true;
  };

  const settleReservation = (estimateUsd, actualCostUsd) => {
    reservedUsd = Math.max(0, reservedUsd - estimateUsd);
    if (typeof actualCostUsd === 'number' && Number.isFinite(actualCostUsd)) {
      runSpentUsd += actualCostUsd;
    } else {
      // Never treat an unknown cost as $0 against live budget ceilings; hold the conservative estimate.
      runSpentUsd += estimateUsd;
    }
  };

  const orderedResults = new Array(plan.items.length);

  const executeItem = async (idx) => {
    const item = plan.items[idx];

    if (item.cached && allowReuse) {
      const reusedEntry = {
        id: item.scenarioId,
        skill: item.skill,
        suite: item.suite,
        risk: item.risk,
        kind: item.kind,
        runner: item.runner,
        model: item.model,
        resolvedModel: item.cached.resolvedModel ?? item.model,
        cliVersion: item.cached.cliVersion,
        isolation: item.meta.isolation,
        runnerConfig: item.meta.runnerConfig,
        status: 'pass',
        reused: true,
        inconsistent: false,
        provenance: item.cached.provenance,
        fingerprint: item.fingerprint,
        trials: item.cached.trials,
        durationMs: 0,
        costUsd: 0,
        billingMode: 'reused',
        error: null,
      };
      orderedResults[idx] = reusedEntry;
      if (onResult) onResult(reusedEntry);
      return;
    }

    if (budgetExhaustedReason) {
      outstandingCases.push({
        scenarioId: item.scenarioId,
        runner: item.runner,
        model: item.model,
        requiredTrials: item.requiredTrials,
        estimatedCostUsd: item.estimatedCostUsd,
        reason: budgetExhaustedReason,
      });
      return;
    }

    const modelKey = `${item.runner}:${item.model}`;
    if (quotaLimitedModels.has(modelKey)) {
      const quotaReason = quotaLimitedModels.get(modelKey);
      const skippedEntry = {
        id: item.scenarioId,
        skill: item.skill,
        suite: item.suite,
        risk: item.risk,
        kind: item.kind,
        runner: item.runner,
        model: item.model,
        resolvedModel: item.model,
        cliVersion: item.meta.cliVersion,
        isolation: item.meta.isolation,
        runnerConfig: item.meta.runnerConfig,
        status: 'quota-limited',
        reused: false,
        inconsistent: false,
        fingerprint: item.fingerprint,
        unknownInputs: item.unknownInputs,
        trials: [],
        durationMs: 0,
        costUsd: 0,
        costs: summarizeCosts([]),
        error: quotaReason,
      };
      quotaLimitedCases.push({
        scenarioId: item.scenarioId,
        runner: item.runner,
        model: item.model,
        requiredTrials: item.requiredTrials,
        reason: quotaReason,
      });
      orderedResults[idx] = skippedEntry;
      if (onResult) onResult(skippedEntry);
      return;
    }

    const runnerFn = runnerFor ? runnerFor({ runner: item.runner, model: item.model }) : runner;
    const itemStart = Date.now();
    const trials = [];
    const itemCostEntries = [];
    let resolvedModel = item.model;
    let itemIncomplete = false;
    let itemQuotaLimited = false;

    for (let t = 1; t <= item.requiredTrials; t += 1) {
      if (quotaLimitedModels.has(modelKey)) {
        itemQuotaLimited = true;
        break;
      }
      if (!tryReserve(item.perTrialEstimateUsd)) {
        itemIncomplete = true;
        outstandingCases.push({
          scenarioId: item.scenarioId,
          runner: item.runner,
          model: item.model,
          requiredTrials: item.requiredTrials - (t - 1),
          estimatedCostUsd: Math.round(item.perTrialEstimateUsd * (item.requiredTrials - (t - 1)) * 100_000) / 100_000,
          reason: budgetExhaustedReason,
        });
        break;
      }

      const attempts = [];
      let finalTrialStatus = 'fail';
      let finalTrialError = null;
      let reservedForAttempt = true;

      for (let attemptNum = 1; attemptNum <= 1 + MAX_PROVIDER_RETRIES; attemptNum += 1) {
        if (attemptNum > 1) {
          if (!tryReserve(item.perTrialEstimateUsd)) {
            finalTrialStatus = 'inconclusive';
            finalTrialError = `${finalTrialError} (retry skipped: ${budgetExhaustedReason})`;
            reservedForAttempt = false;
            break;
          }
          reservedForAttempt = true;
        }

        const attemptRes = await runSingleWorkspaceTrial({
          scenario: item.scenario,
          runnerFn,
          repoRoot,
          keepTemp,
        });

        if (reservedForAttempt) {
          settleReservation(item.perTrialEstimateUsd, attemptRes.costUsd);
          reservedForAttempt = false;
        }

        attempts.push({
          attempt: attemptNum,
          status: attemptRes.status,
          durationMs: attemptRes.durationMs,
          costUsd: attemptRes.costUsd,
          billingMode: attemptRes.billingMode,
          usage: attemptRes.usage,
          resolvedModel: attemptRes.resolvedModel,
          traceCount: attemptRes.traceCount,
          externalOpsCount: attemptRes.externalOpsCount,
          error: attemptRes.error,
          ...(attemptRes.replyPreview ? { replyPreview: attemptRes.replyPreview } : {}),
          ...(attemptRes.runDir ? { runDir: attemptRes.runDir } : {}),
        });

        itemCostEntries.push({ costUsd: attemptRes.costUsd, billingMode: attemptRes.billingMode });
        allCostEntries.push({ costUsd: attemptRes.costUsd, billingMode: attemptRes.billingMode });
        if (attemptRes.resolvedModel) resolvedModel = attemptRes.resolvedModel;

        if (attemptRes.status === 'pass') {
          finalTrialStatus = 'pass';
          finalTrialError = null;
          break;
        }
        if (attemptRes.status === 'quota-limited') {
          quotaLimitedModels.set(modelKey, attemptRes.error);
          itemQuotaLimited = true;
          finalTrialStatus = 'quota-limited';
          finalTrialError = attemptRes.error;
          break;
        }
        if (attemptRes.status === 'fail' || !attemptRes.retryable) {
          // Contract violation or non-retryable failure: NEVER retry
          finalTrialStatus = attemptRes.status === 'provider-error' ? 'inconclusive' : 'fail';
          finalTrialError = attemptRes.error;
          break;
        }
        // Retryable provider/timeout error: loop once more if attempts remain
        finalTrialStatus = 'inconclusive';
        finalTrialError = attemptRes.error;
      }

      const trialCosts = summarizeCosts(attempts);
      trials.push({
        trial: t,
        status: finalTrialStatus,
        attempts,
        durationMs: attempts.reduce((sum, a) => sum + a.durationMs, 0),
        costUsd: trialCosts.verifiable ? trialCosts.knownCostUsd : null,
        error: finalTrialError,
      });

      if (itemQuotaLimited) break;
    }

    const hasFail = trials.some((t) => t.status === 'fail');
    const hasInconclusive = trials.some((t) => t.status === 'inconclusive');
    const hasQuotaLimited = itemQuotaLimited || trials.some((t) => t.status === 'quota-limited');
    const hasPass = trials.some((t) => t.status === 'pass');
    const inconsistent = hasPass && (hasFail || hasInconclusive);

    let entryStatus;
    if (hasFail) entryStatus = 'fail';
    else if (itemIncomplete) entryStatus = 'incomplete';
    else if (hasInconclusive) entryStatus = 'inconclusive';
    else if (hasQuotaLimited) entryStatus = 'quota-limited';
    else entryStatus = 'pass';

    if (entryStatus === 'quota-limited') {
      const remainingTrials = item.requiredTrials - trials.filter((t) => t.status === 'pass').length;
      quotaLimitedCases.push({
        scenarioId: item.scenarioId,
        runner: item.runner,
        model: item.model,
        requiredTrials: remainingTrials,
        reason: quotaLimitedModels.get(modelKey) ?? trials.find((t) => t.error)?.error ?? 'quota limit reached',
      });
    }

    const itemCosts = summarizeCosts(itemCostEntries);
    const firstError =
      trials.find((t) => t.error)?.error ??
      (itemIncomplete ? budgetExhaustedReason : hasQuotaLimited ? quotaLimitedModels.get(modelKey) : null);

    const entry = {
      id: item.scenarioId,
      skill: item.skill,
      suite: item.suite,
      risk: item.risk,
      kind: item.kind,
      runner: item.runner,
      model: item.model,
      resolvedModel,
      cliVersion: runnerFn?.meta?.cliVersion ?? item.meta.cliVersion,
      isolation: runnerFn?.meta?.isolation ?? item.meta.isolation,
      runnerConfig: runnerFn?.meta?.runnerConfig ?? item.meta.runnerConfig,
      status: entryStatus,
      reused: false,
      inconsistent,
      fingerprint: item.fingerprint,
      unknownInputs: item.unknownInputs,
      trials,
      durationMs: Date.now() - itemStart,
      costUsd: itemCosts.verifiable ? itemCosts.knownCostUsd : null,
      costs: itemCosts,
      error: firstError,
    };

    if (entryStatus === 'pass' && !inconsistent && cacheDir && item.fingerprint) {
      writeCachedEvidence({
        cacheDir,
        record: {
          fingerprint: item.fingerprint,
          scenarioId: item.scenarioId,
          status: 'pass',
          originalCommit: plan.commit,
          recordedAt: now.toISOString(),
          runner: entry.runner,
          model: entry.model,
          resolvedModel: entry.resolvedModel,
          cliVersion: entry.cliVersion,
          isolation: entry.isolation,
          runnerConfig: entry.runnerConfig,
          trials: entry.trials,
        },
      });
    }

    orderedResults[idx] = entry;
    if (onResult) onResult(entry);
  };

  const workerCount = Math.max(1, Math.min(8, Number(concurrency) || 1));
  let nextIdx = 0;
  const workers = Array.from({ length: Math.min(workerCount, plan.items.length) }, async () => {
    while (true) {
      const idx = nextIdx;
      nextIdx += 1;
      if (idx >= plan.items.length) return;
      await executeItem(idx);
    }
  });
  await Promise.all(workers);
  for (const entry of orderedResults) {
    if (entry) results.push(entry);
  }

  const costs = summarizeCosts(allCostEntries);
  if (budgetLedgerPath && allCostEntries.length > 0) {
    recordMonthlySpend(budgetLedgerPath, {
      now,
      scope: plan.scope,
      knownCostUsd: costs.knownCostUsd,
      subscriptionEstimatedUsd: costs.subscriptionEstimatedUsd,
      directApiUsd: costs.directApiUsd,
      unknownCount: costs.unknownCount,
    });
  }

  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.filter((r) => r.status === 'fail').length;
  const inconclusive = results.filter((r) => r.status === 'inconclusive').length;
  const incomplete = outstandingCases.length;
  const quotaLimited = results.filter((r) => r.status === 'quota-limited').length;
  const reused = results.filter((r) => r.reused).length;
  const inconsistentCount = results.filter((r) => r.inconsistent).length;

  // Usage/quota limits on a model are recorded transparently and short-circuited, but do not block the run.
  let status = 'pass';
  if (failed > 0) status = 'fail';
  else if (incomplete > 0) status = 'incomplete';
  else if (inconclusive > 0) status = 'inconclusive';

  const warnings = [];
  if (quotaLimited > 0) {
    const modelsSummary = [...quotaLimitedModels.keys()]
      .map((key) => {
        const modelName = key.split(':')[1] ?? key;
        const count = quotaLimitedCases.filter((c) => `${c.runner}:${c.model}` === key).length;
        return `${modelName} (${count} case(s) skipped)`;
      })
      .join(', ');
    warnings.push(`Model usage/quota limit reached (non-blocking): ${modelsSummary}; rerun when quota resets.`);
  }

  const missingCoverage = [
    ...outstandingCases.map((c) => `${c.scenarioId} (${c.model}, ${c.requiredTrials} trial(s)): ${c.reason}`),
    ...results
      .filter((r) => r.status === 'inconclusive')
      .map((r) => `${r.id} (${r.model}): inconclusive — ${r.error}`),
  ];

  return {
    timestamp: now.toISOString(),
    commit: plan.commit,
    mode: plan.mode,
    scope: plan.scope,
    status,
    budgetStopReason: budgetExhaustedReason,
    total: results.length,
    passed,
    failed,
    inconclusive,
    incomplete,
    quotaLimited,
    reused,
    inconsistentCount,
    durationMs: Date.now() - suiteStart,
    totalCostUsd: costs.verifiable ? costs.knownCostUsd : null,
    costs,
    budget: checkBudgetFit({
      scope: plan.scope,
      estimatedRunUsd: costs.knownCostUsd,
      monthlySpentUsd: ledger.totalEstimatedUsd,
      monthlyUnknownCount: ledger.unknownCount + costs.unknownCount,
    }),
    outstandingCases,
    quotaLimitedCases,
    warnings,
    missingCoverage,
    results,
  };
}
