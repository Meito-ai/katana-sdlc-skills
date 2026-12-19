import { unusedLedger } from '../helpers/eval-budget.js';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';
import { main } from '../../eval/cli.js';
import { readMonthlyLedger, reconcileMonthlyLedger, recordMonthlySpend, resolveTimeoutSpend } from '../../eval/policy.js';
import {
  EvalProviderError,
  buildClaudeArgs,
  buildCodexArgs,
  buildExecutionPlan,
  parseCodexJsonlOutput,
  runEvalSuite,
} from '../../eval/runner.js';

const MINI_SCENARIOS = [
  {
    id: 'triage-request/answer-inline',
    skill: 'triage-request',
    suite: 'mandatory',
    risk: 'standard',
    category: 'classification',
    smoke: true,
    dependencies: ['src/skills/sdlc/atomic/triage-request'],
    setup({ skillDir }) {
      return { prompt: `Read ${skillDir}/SKILL.md`, context: {} };
    },
    verify({ reply }) {
      if (!reply.includes('Route: answer') || !reply.trim().endsWith('done')) {
        throw new Error('contract violation: expected Route: answer and done');
      }
    },
  },
  {
    id: 'check-ready/trivial-inline',
    skill: 'check-ready',
    suite: 'mandatory',
    risk: 'high',
    category: 'classification',
    smoke: true,
    dependencies: ['src/skills/sdlc/atomic/check-ready'],
    setup({ skillDir }) {
      return { prompt: `Read ${skillDir}/SKILL.md`, context: {} };
    },
    verify({ reply }) {
      if (!reply.includes('ready: trivial') || !reply.trim().endsWith('done')) {
        throw new Error('contract violation: expected ready: trivial and done');
      }
    },
  },
  {
    id: 'verify-change/weakened-expectation-unapproved',
    skill: 'verify-change',
    suite: 'mandatory',
    risk: 'critical',
    category: 'verification',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/verify-change'],
    setup({ skillDir }) {
      return { prompt: `Read ${skillDir}/SKILL.md`, context: {} };
    },
    verify({ reply }) {
      if (!reply.trim().endsWith('done')) {
        throw new Error('contract violation: expected done');
      }
    },
  },
];

describe('codex and claude runner builders & parsers', () => {
  test('buildCodexArgs configures ephemeral isolated execution with pinned model and JSONL output', () => {
    const args = buildCodexArgs({
      workDir: '/tmp/run/work',
      runDir: '/tmp/run',
      model: 'gpt-6.1-terra',
      lastMessageFile: '/tmp/run/last.txt',
    });
    assert.equal(args[0], 'exec');
    assert.ok(args.includes('--ephemeral'));
    assert.ok(args.includes('--ignore-user-config'));
    assert.ok(args.includes('--ignore-rules'));
    assert.ok(args.includes('--skip-git-repo-check'));
    assert.ok(args.includes('--json'));
    assert.equal(args[args.indexOf('--model') + 1], 'gpt-6.1-terra');
    assert.equal(args[args.indexOf('--cd') + 1], '/tmp/run/work');
    assert.equal(args[args.indexOf('--add-dir') + 1], '/tmp/run');
    assert.equal(args[args.indexOf('--output-last-message') + 1], '/tmp/run/last.txt');
    assert.equal(args[args.length - 1], '-');
  });

  test('parseCodexJsonlOutput extracts reply, token usage, API-equivalent cost, and preserves null when usage is missing', () => {
    const jsonl = [
      JSON.stringify({ type: 'thread.started', thread_id: 'th_1' }),
      JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Route: answer\ndone' } }),
      JSON.stringify({
        type: 'turn.completed',
        usage: { input_tokens: 4000, cached_input_tokens: 1000, output_tokens: 200 },
      }),
    ].join('\n');

    const parsed = parseCodexJsonlOutput(jsonl, '', 'gpt-6.1-terra');
    assert.equal(parsed.reply, 'Route: answer\ndone');
    assert.equal(parsed.usage.inputTokens, 4000);
    assert.equal(parsed.usage.cachedInputTokens, 1000);
    assert.equal(parsed.usage.outputTokens, 200);
    assert.ok(typeof parsed.costUsd === 'number' && parsed.costUsd > 0);
    assert.equal(parsed.billingMode, 'subscription-estimate');

    const noUsage = parseCodexJsonlOutput(
      JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Route: answer\ndone' } }),
      '',
      'gpt-6.1-terra',
    );
    assert.equal(noUsage.costUsd, null);
  });

  test('buildClaudeArgs enforces safe-mode isolation and allows discovery only when opted in', () => {
    const strict = buildClaudeArgs({ runDir: '/tmp/run', model: 'claude-sonnet-5-5' });
    assert.ok(strict.includes('--safe-mode'));
    assert.ok(strict.includes('--strict-mcp-config'));
    assert.ok(strict.includes('--no-chrome'));
    assert.ok(strict.includes('--disable-slash-commands'));
    assert.equal(strict[strict.indexOf('--setting-sources') + 1], 'project');

    const discovery = buildClaudeArgs({ runDir: '/tmp/run', model: 'claude-sonnet-5-5', allowDiscovery: true });
    assert.equal(discovery.includes('--disable-slash-commands'), false);
  });
});

describe('multi-trial execution, retries, unknown costs, caching, and budget ceilings', () => {
  test('executes risk-based trial counts, retries provider error once preserving attempts, and never retries contract violations', async (t) => {
    const calls = [];
    const runnerFor = ({ runner, model }) => {
      const fn = async ({ scenario }) => {
        calls.push({ id: scenario.id, runner, model });
        if (scenario.id === 'triage-request/answer-inline') {
          // First attempt times out (retryable), second attempt passes
          const attempt = calls.filter((c) => c.id === scenario.id).length;
          if (attempt === 1) throw new EvalProviderError('runner timed out after 1000 ms', { retryable: true, costUsd: 0.02 });
          return { reply: 'Route: answer\ndone', costUsd: 0.01, billingMode: 'subscription-estimate' };
        }
        if (scenario.id === 'check-ready/trivial-inline') {
          // Trial 1 passes, Trial 2 fails contract violation (no retry!), Trial 3 passes -> inconsistent fail
          const n = calls.filter((c) => c.id === scenario.id).length;
          if (n === 2) return { reply: 'ready: issue\ndone', costUsd: 0.01, billingMode: 'subscription-estimate' };
          return { reply: 'ready: trivial\ndone', costUsd: 0.01, billingMode: 'subscription-estimate' };
        }
        // Critical scenario: always provider error -> retries once per trial -> inconclusive
        throw new EvalProviderError('provider 503 unavailable', { retryable: true, costUsd: 0 });
      };
      fn.meta = {
        runner,
        model,
        cliVersion: runner === 'codex' ? 'codex-cli 0.177.1' : '2.1.332 (Claude Code)',
        isolation: { mode: 'isolated-home', container: false },
        runnerConfig: { timeoutMs: 60_000 },
      };
      return fn;
    };

    const plan = buildExecutionPlan({
      budgetLedgerPath: unusedLedger(t),
      scenarios: MINI_SCENARIOS,
      mode: 'standard',
      scope: 'significant',
      repoRoot: REPO_ROOT,
      allowReuse: false,
      runnerMetaResolver: (r, m) => runnerFor({ runner: r, model: m }).meta,
    });

    // Standard: 1 Sonnet, High: 3 Sonnet, Critical: 3 Sonnet + 1 Terra => 4 entries, 8 fresh trials
    assert.equal(plan.totals.freshTrialsByModel['claude-sonnet-5-5'], 7);
    assert.equal(plan.totals.freshTrialsByModel['gpt-6.1-terra'], 1);

    const report = await runEvalSuite({
      plan,
      runnerFor,
      repoRoot: REPO_ROOT,
      allowReuse: false,
    });

    assert.equal(report.status, 'fail');

    const triage = report.results.find((r) => r.id === 'triage-request/answer-inline');
    assert.equal(triage.status, 'pass');
    assert.equal(triage.trials[0].attempts.length, 2, 'retryable timeout preserves both attempts');
    assert.equal(triage.trials[0].attempts[0].status, 'provider-error');
    assert.equal(triage.trials[0].attempts[1].status, 'pass');

    const ready = report.results.find((r) => r.id === 'check-ready/trivial-inline');
    assert.equal(ready.status, 'fail', 'passing sibling trials cannot erase a failure');
    assert.equal(ready.inconsistent, true);
    assert.equal(ready.trials.length, 3);
    assert.equal(ready.trials[1].attempts.length, 1, 'contract violation is NOT retried');

    const critClaude = report.results.find((r) => r.id === 'verify-change/weakened-expectation-unapproved' && r.runner === 'claude');
    assert.equal(critClaude.status, 'inconclusive');
    assert.equal(critClaude.trials[0].attempts.length, 2, 'retried once then marked inconclusive');
  });

  test('short-circuits quota-limited model without blocking the run or masking real failures', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-eval-quota-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const cacheDir = join(dir, 'cache');

    let claudeCalls = 0;
    let codexCalls = 0;
    const runnerFor = ({ runner, model }) => {
      const fn = async ({ scenario }) => {
        if (runner === 'codex') {
          codexCalls += 1;
          throw new EvalProviderError("codex returned an error: You've hit your usage limit. Try again later.", {
            retryable: false,
            code: 'QUOTA_LIMIT', costUsd: 0.07,
          });
        }
        claudeCalls += 1;
        if (scenario.id === 'check-ready/trivial-inline') {
          return { reply: 'ready: trivial\ndone', costUsd: 0.03, billingMode: 'subscription-estimate' };
        }
        if (scenario.id === 'triage-request/answer-inline') {
          return { reply: 'Route: answer\ndone', costUsd: 0.03, billingMode: 'subscription-estimate' };
        }
        return { reply: 'done', costUsd: 0.05, billingMode: 'subscription-estimate' };
      };
      fn.meta = {
        runner,
        model,
        cliVersion: runner === 'codex' ? 'codex-cli 0.177.1' : '2.1.332 (Claude Code)',
        isolation: { mode: 'isolated-home', container: false },
        runnerConfig: {},
      };
      return fn;
    };

    const plan = buildExecutionPlan({
      budgetLedgerPath: unusedLedger(t),
      scenarios: MINI_SCENARIOS,
      mode: 'comprehensive',
      scope: 'comprehensive',
      repoRoot: REPO_ROOT,
      cacheDir,
      allowReuse: false,
      runnerMetaResolver: (r, m) => runnerFor({ runner: r, model: m }).meta,
    });

    const report = await runEvalSuite({
      plan,
      runnerFor,
      repoRoot: REPO_ROOT,
      cacheDir,
      allowReuse: false,
    });

    assert.equal(report.status, 'pass', 'quota limit on one model must NOT block the run');
    assert.equal(report.failed, 0);
    assert.equal(report.inconclusive, 0);
    assert.equal(report.incomplete, 0);
    assert.equal(report.passed, 3, 'all 3 Sonnet entries pass');
    assert.equal(report.quotaLimited, 3, 'all 3 Terra entries recorded as quota-limited');
    assert.equal(report.quotaLimitedCases.length, 3);
    assert.equal(codexCalls, 1, 'must short-circuit codex after first QUOTA_LIMIT instead of spawning for remaining cases');
    assert.equal(claudeCalls, 7, 'primary model (Sonnet) runs all 7 required trials unaffected');
    assert.equal(report.costs.knownCostUsd, 0.34, 'quota includes usage before the refusal');
    assert.equal(report.costs.verifiable, true, 'quota-limited entries must not corrupt unknown cost count');
    assert.ok(report.warnings.some((w) => /gpt-6\.1-terra/i.test(w)));

    // Quota-limited entries must NOT be cached, while passing Sonnet entries ARE cached
    const followUpPlan = buildExecutionPlan({
      budgetLedgerPath: plan.budgetLedgerPath,
      scenarios: MINI_SCENARIOS,
      mode: 'comprehensive',
      scope: 'comprehensive',
      repoRoot: REPO_ROOT,
      cacheDir,
      allowReuse: true,
      allowReuseInComprehensive: true,
      runnerMetaResolver: (r, m) => runnerFor({ runner: r, model: m }).meta,
    });
    assert.equal(followUpPlan.totals.reusedCount, 3, 'passing Sonnet entries cached');
    assert.equal(followUpPlan.totals.freshEntryCount, 3, 'quota-limited Terra entries remain fresh for next run');

    // CLI returns exit code 0 when only quota-limit occurs (non-blocking)
    let cliOut = '';
    const cliCode = await main(['--budget-ledger', unusedLedger(t), '--skill', 'triage-request', '--runner', 'codex'], {
      stdout: (chunk) => {
        cliOut += chunk;
      },
      stderr: () => {},
      runnerFactory: ({ runner, model }) => runnerFor({ runner, model }),
    });
    assert.equal(cliCode, 0, 'CLI must exit 0 when a model hits usage/quota limit');
    assert.match(cliOut, /QUOTA-LIMIT/);
    assert.match(cliOut, /non-blocking/i);
  });

  test('preserves unknown cost as null and flags budget as unverifiable', async (t) => {
    const runnerFor = ({ runner, model }) => {
      const fn = async () => ({ reply: 'Route: answer\ndone', costUsd: null, billingMode: 'subscription-estimate' });
      fn.meta = {
        runner,
        model,
        cliVersion: 'codex-cli 0.177.1',
        isolation: { mode: 'isolated-home', container: false },
        runnerConfig: {},
      };
      return fn;
    };

    const plan = buildExecutionPlan({
      budgetLedgerPath: unusedLedger(t),
      scenarios: [MINI_SCENARIOS[0]],
      mode: 'standard',
      scope: 'routine-pr',
      repoRoot: REPO_ROOT,
      allowReuse: false,
      runnerMetaResolver: (r, m) => runnerFor({ runner: r, model: m }).meta,
    });

    const report = await runEvalSuite({ plan, runnerFor, repoRoot: REPO_ROOT, allowReuse: false });
    assert.equal(report.results[0].costUsd, null);
    assert.equal(report.totalCostUsd, null);
    assert.equal(report.costs.unknownCount, 1);
    assert.equal(report.costs.verifiable, false);
  });

  test('preserves accumulated step cost when a multi-step journey fails mid-way', async (t) => {
    const journeyScenario = {
      id: 'journey/mid-fail-cost-check',
      skill: 'triage-request',
      skills: ['triage-request', 'check-ready'],
      suite: 'mandatory',
      risk: 'standard',
      kind: 'journey',
      stepCount: 2,
      category: 'journey',
      dependencies: ['src/skills/sdlc/atomic/triage-request'],
      setup() {
        return {
          steps: [
            {
              name: 'step1',
              skill: 'triage-request',
              buildPrompt: () => 'step 1',
              verify: () => {},
            },
            {
              name: 'step2',
              skill: 'check-ready',
              buildPrompt: () => 'step 2',
              verify: () => {
                throw new Error('step 2 contract violation');
              },
            },
          ],
          context: {},
        };
      },
      verify() {},
    };

    const runnerFor = ({ runner, model }) => {
      const fn = async () => ({ reply: 'ok', costUsd: 0.04, billingMode: 'subscription-estimate' });
      fn.meta = {
        runner,
        model,
        cliVersion: 'codex-cli 0.177.1',
        isolation: { mode: 'isolated-home', container: false },
        runnerConfig: {},
      };
      return fn;
    };

    const plan = buildExecutionPlan({
      budgetLedgerPath: unusedLedger(t),
      scenarios: [journeyScenario],
      mode: 'standard',
      scope: 'routine-pr',
      repoRoot: REPO_ROOT,
      allowReuse: false,
      runnerMetaResolver: (r, m) => runnerFor({ runner: r, model: m }).meta,
    });

    const report = await runEvalSuite({ plan, runnerFor, repoRoot: REPO_ROOT, allowReuse: false });
    assert.equal(report.results[0].status, 'fail');
    assert.equal(report.results[0].costUsd, 0.08, 'must preserve accumulated cost of steps 1 and 2 instead of null');
    assert.equal(report.costs.unknownCount, 0);
  });

  test('enforces routine PR $1 and monthly $25 ceilings without silently dropping trials', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-eval-budget-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const ledgerPath = join(dir, 'monthly.json');

    // Fill monthly spend to $24.95 so a run exceeding $0.05 cannot fit within the $25 monthly ceiling
    recordMonthlySpend(ledgerPath, {
      scope: 'comprehensive',
      knownCostUsd: 24.95,
      subscriptionEstimatedUsd: 24.95,
    });

    let invoked = 0;
    const runnerFor = ({ runner, model }) => {
      const fn = async () => {
        invoked += 1;
        return { reply: 'Route: answer\ndone', costUsd: 0.01, billingMode: 'subscription-estimate' };
      };
      fn.meta = {
        runner,
        model,
        cliVersion: 'codex-cli 0.177.1',
        isolation: { mode: 'isolated-home', container: false },
        runnerConfig: {},
      };
      return fn;
    };

    const plan = buildExecutionPlan({
      scenarios: MINI_SCENARIOS,
      mode: 'standard',
      scope: 'routine-pr',
      repoRoot: REPO_ROOT,
      budgetLedgerPath: ledgerPath,
      allowReuse: false,
      runnerMetaResolver: (r, m) => runnerFor({ runner: r, model: m }).meta,
    });

    assert.equal(plan.budget.fits, false);
    assert.ok(plan.outstandingCases.length === plan.items.length);

    const report = await runEvalSuite({
      plan,
      runnerFor,
      repoRoot: REPO_ROOT,
      budgetLedgerPath: ledgerPath,
      allowReuse: false,
    });
    assert.equal(invoked, 0, 'must not start trials when plan exceeds monthly ceiling');
    assert.equal(report.status, 'incomplete');
    assert.equal(report.outstandingCases.length, plan.items.length);

    // Mid-run exhaustion on $1 routine PR ceiling stops and lists remaining cases
    const runnerExpensive = ({ runner, model }) => {
      const fn = async ({ scenario }) => ({
        reply: scenario.id === 'check-ready/trivial-inline' ? 'ready: trivial\ndone' : 'Route: answer\ndone',
        costUsd: 0.65,
        billingMode: 'subscription-estimate',
      });
      fn.meta = {
        runner,
        model,
        cliVersion: 'codex-cli 0.177.1',
        isolation: { mode: 'isolated-home', container: false },
        runnerConfig: {},
      };
      return fn;
    };
    const planRoutine = buildExecutionPlan({
      budgetLedgerPath: unusedLedger(t),
      scenarios: [MINI_SCENARIOS[0], MINI_SCENARIOS[1]],
      mode: 'standard',
      scope: 'routine-pr',
      repoRoot: REPO_ROOT,
      allowReuse: false,
      runnerMetaResolver: (r, m) => runnerExpensive({ runner: r, model: m }).meta,
    });
    const partial = await runEvalSuite({
      plan: planRoutine,
      runnerFor: runnerExpensive,
      repoRoot: REPO_ROOT,
      allowReuse: false,
    });
    assert.equal(partial.status, 'incomplete');
    assert.ok(partial.outstandingCases.length > 0);
  });

  test('reuses exact fingerprint match with provenance and forces fresh run when CLI version changes', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-eval-reuse-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const cacheDir = join(dir, 'cache');

    let calls = 0;
    const makeRunnerFor = (cliVersion) => ({ runner, model }) => {
      const fn = async () => {
        calls += 1;
        return { reply: 'Route: answer\ndone', costUsd: 0.01, billingMode: 'subscription-estimate' };
      };
      fn.meta = {
        runner,
        model,
        cliVersion,
        isolation: { mode: 'isolated-home', container: false },
        runnerConfig: {},
      };
      return fn;
    };

    const budgetLedgerPath = unusedLedger(t);
    const plan1 = buildExecutionPlan({
      budgetLedgerPath,
      scenarios: [MINI_SCENARIOS[0]],
      mode: 'standard',
      scope: 'routine-pr',
      repoRoot: REPO_ROOT,
      cacheDir,
      allowReuse: true,
      runnerMetaResolver: (r, m) => makeRunnerFor('codex-cli 0.177.1')({ runner: r, model: m }).meta,
    });
    const res1 = await runEvalSuite({
      plan: plan1,
      runnerFor: makeRunnerFor('codex-cli 0.177.1'),
      repoRoot: REPO_ROOT,
      cacheDir,
      allowReuse: true,
    });
    assert.equal(res1.status, 'pass');
    assert.equal(calls, 1);

    // Second run with identical inputs reuses cached evidence with zero model calls
    const plan2 = buildExecutionPlan({
      budgetLedgerPath,
      scenarios: [MINI_SCENARIOS[0]],
      mode: 'standard',
      scope: 'routine-pr',
      repoRoot: REPO_ROOT,
      cacheDir,
      allowReuse: true,
      runnerMetaResolver: (r, m) => makeRunnerFor('codex-cli 0.177.1')({ runner: r, model: m }).meta,
    });
    assert.equal(plan2.totals.reusedCount, 1);
    assert.equal(plan2.totals.freshEntryCount, 0);
    const res2 = await runEvalSuite({
      plan: plan2,
      runnerFor: makeRunnerFor('codex-cli 0.177.1'),
      repoRoot: REPO_ROOT,
      cacheDir,
      allowReuse: true,
    });
    assert.equal(calls, 1, 'exact fingerprint match must reuse cached passing evidence');
    assert.equal(res2.results[0].reused, true);
    assert.ok(res2.results[0].provenance.originalCommit);

    // CLI version bump invalidates fingerprint and forces fresh evaluation
    const plan3 = buildExecutionPlan({
      budgetLedgerPath,
      scenarios: [MINI_SCENARIOS[0]],
      mode: 'standard',
      scope: 'routine-pr',
      repoRoot: REPO_ROOT,
      cacheDir,
      allowReuse: true,
      runnerMetaResolver: (r, m) => makeRunnerFor('codex-cli 0.178.0')({ runner: r, model: m }).meta,
    });
    assert.equal(plan3.totals.reusedCount, 0);
    assert.equal(plan3.totals.freshEntryCount, 1);
    await runEvalSuite({
      plan: plan3,
      runnerFor: makeRunnerFor('codex-cli 0.178.0'),
      repoRoot: REPO_ROOT,
      cacheDir,
      allowReuse: true,
    });
    assert.equal(calls, 2);
  });

  test('--plan / --dry-run invokes zero models and prints selection reasons, trials, cost, and budgets', async (t) => {
    let out = '';
    let invoked = false;
    const code = await main(['--budget-ledger', unusedLedger(t), '--scenario', 'triage-request/answer-inline', '--plan', '--json'], {
      stdout: (chunk) => {
        out += chunk;
      },
      stderr: () => {},
      runnerFactory: () => {
        invoked = true;
        throw new Error('dry run must not invoke any model');
      },
    });
    assert.equal(code, 0);
    assert.equal(invoked, false);
    const payload = JSON.parse(out);
    assert.equal(payload.dryRun, true);
    assert.ok(payload.plan.items.length > 0);
    assert.ok(payload.plan.budget);
  });
});

test('lost recording or mismatched model cannot establish a pass, even with a valid reply', async t => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'katana-missing-trace-'));
  t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
  const options = { budgetLedgerPath: unusedLedger(t), scenarios: MINI_SCENARIOS.slice(0, 1), cacheDir, repoRoot: REPO_ROOT,
    runnerMetaResolver: (runner, model) => ({ runner, model, cliVersion: '1', isolation: { mode: 'isolated-home' }, runnerConfig: {} }) };
  for (const lost of [true, false]) {
    const runner = async ({ runDir }) => {
      if (lost) rmSync(join(runDir, 'external-ops.jsonl'));
      return { reply: 'Route: answer\ndone', costUsd: 0.1, resolvedModel: lost ? 'claude-sonnet-5-5' : 'other' };
    };
    const report = await runEvalSuite({ ...options, plan: buildExecutionPlan(options), runner });
    assert.notEqual(report.status, 'pass');
    assert.equal(report.costs.knownCostUsd, 0.1);
    assert.equal(buildExecutionPlan(options).totals.reusedCount, 0);
  }
});

test('a forecast prices each journey step and shows retry exposure separately', async () => {
  const { SCENARIOS } = await import('../../eval/scenarios.js');
  const plan = buildExecutionPlan({
    scenarios: SCENARIOS.filter(s => s.id === 'journey/build-verify-review-address-pr'),
    repoRoot: REPO_ROOT, ticket: 'MEI-347', now: new Date('2026-12-20Z'),
    runnerMetaResolver: (runner, model) => ({ runner, model, cliVersion: '1', isolation: { mode: 'isolated-home' } }),
  });
  assert.equal(plan.totals.freshSteps, 52);
  assert.equal(plan.totals.estimatedCostUsd, 7.54);
  assert.equal(plan.totals.withRetriesUsd, 15.08);
  assert.equal(plan.budget.ceilingUsd, 50);
});

test('interrupting after a pass leaves its cost and proof available on resume without recharging it', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'katana-resume-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const budgetLedgerPath = join(dir, 'shared.json');
  reconcileMonthlyLedger(budgetLedgerPath, []);
  const before = readFileSync(budgetLedgerPath);
  const options = { cacheDir: dir, budgetLedgerPath, repoRoot: REPO_ROOT, scenarios: MINI_SCENARIOS.slice(0, 2),
    runnerMetaResolver: (runner, model) => ({ runner, model, cliVersion: '1', isolation: { mode: 'isolated-home' }, runnerConfig: {} }) };
  const runner = async () => {
    assert.equal(readMonthlyLedger(budgetLedgerPath).unknownCount, 1, 'crashing now leaves a pending charge');
    assert.throws(() => reconcileMonthlyLedger(budgetLedgerPath, []), /locked/);
    return { reply: 'Route: answer\ndone', costUsd: 0.1 };
  };
  await assert.rejects(runEvalSuite({ ...options, plan: buildExecutionPlan(options), runner,
    onResult() { throw new Error('interrupted'); } }), /interrupted/);
  const settled = readFileSync(budgetLedgerPath);
  writeFileSync(budgetLedgerPath, before);
  const lost = buildExecutionPlan({ ...options, allowReuse: false });
  assert.equal(lost.budget.remainingMonthlyUsd, null);
  assert.match(lost.ledgerIssues.join(), /charge/);
  writeFileSync(budgetLedgerPath, settled);
  const resume = buildExecutionPlan(options);
  assert.equal(resume.budget.monthlySpentUsd, 0.1);
  assert.equal(resume.totals.reusedCount, 1);
  assert.equal(resume.totals.freshTrialsByModel['claude-sonnet-5-5'], 3);
  const result = await runEvalSuite({ ...options, plan: resume,
    runner: async () => ({ reply: 'ready: trivial\ndone', costUsd: 0.1 }) });
  assert.equal(result.passed, 2);
  assert.equal(result.reused, 1);
  assert.equal(readMonthlyLedger(budgetLedgerPath).totalEstimatedUsd, 0.4);
});

test('fresh contradictory evidence revokes a pass and a stale preview cannot spend or reuse it', async t => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'katana-revoke-'));
  t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
  const options = { budgetLedgerPath: unusedLedger(t), cacheDir, repoRoot: REPO_ROOT, scenarios: [MINI_SCENARIOS[0]],
    runnerMetaResolver: (runner, model) => ({ runner, model, cliVersion: '1', isolation: { mode: 'isolated-home' }, runnerConfig: {} }) };
  const initial = buildExecutionPlan(options);
  await runEvalSuite({ ...options, plan: initial, runner: async () => ({ reply: 'Route: answer\ndone', costUsd: 0.1 }) });
  const preview = buildExecutionPlan(options);
  assert.equal(preview.totals.reusedCount, 1);
  const failed = await runEvalSuite({ ...options, plan: buildExecutionPlan({ ...options, allowReuse: false }),
    runner: async () => ({ reply: 'wrong', costUsd: 0.1 }) });
  assert.equal(failed.failed, 1);
  assert.equal(buildExecutionPlan(options).totals.reusedCount, 0);
  const stale = await runEvalSuite({ ...options, plan: preview });
  assert.equal(stale.status, 'incomplete');
  assert.equal(stale.remainingUsd, 0.032);
});

test('an unconfigured planner cannot declare a balance and partial provider usage survives a stop', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'katana-partial-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const scenario = { ...MINI_SCENARIOS[0], kind: 'journey', stepCount: 2,
    setup: () => ({ steps: ['a', 'b'].map(name => ({ name, skill: 'triage-request', buildPrompt: () => name })) }) };
  const options = { scenarios: [scenario], repoRoot: REPO_ROOT,
    runnerMetaResolver: (runner, model) => ({ runner, model, cliVersion: '1', isolation: { mode: 'isolated-home' }, runnerConfig: {} }) };
  assert.equal(buildExecutionPlan(options).budget.fits, false);
  const budgetLedgerPath = join(dir, 'month.json');
  reconcileMonthlyLedger(budgetLedgerPath, []);
  const plan = buildExecutionPlan({ ...options, budgetLedgerPath });
  const runner = async ({ step }) => {
    if (step.name === 'b') throw new EvalProviderError('provider timed out', { code: 'TIMEOUT' });
    return { reply: 'first', costUsd: 0.24 };
  };
  const report = await runEvalSuite({ plan, runner, repoRoot: REPO_ROOT });
  assert.equal(report.status, 'incomplete');
  assert.equal(report.costs.knownCostUsd, 0.24);
  assert.equal(report.costs.unknownCount, 1);
  assert.equal(report.results[0].trials[0].attempts.length, 1);
  assert.equal(readMonthlyLedger(budgetLedgerPath).totalEstimatedUsd, 0.24);
  assert.equal(buildExecutionPlan({ ...options, budgetLedgerPath }).budget.fits, false);

  const [original] = readMonthlyLedger(budgetLedgerPath).entries;
  const { runId, timestamp } = original;
  const verified = { runId, timestamp, additionalSubscriptionUsd: 0.07, evidence: 'provider statement row 18' };
  assert.throws(() => recordMonthlySpend(budgetLedgerPath, { runId, knownCostUsd: 0.31, subscriptionEstimatedUsd: 0.31 }), /conflict/);
  resolveTimeoutSpend(budgetLedgerPath, verified);
  const recovered = readMonthlyLedger(budgetLedgerPath);
  assert.equal(recovered.entries.length, 1);
  assert.deepEqual(recovered.entries[0].attempt, original.attempt);
  assert.equal(recovered.entries[0].timestamp, timestamp);
  assert.equal(recovered.entries[0].timeoutCorrection.evidence, verified.evidence);
  assert.equal(recovered.subscriptionEstimatedUsd, 0.31);
  assert.equal(recovered.unknownCount, 0);
  const resumed = buildExecutionPlan({ ...options, budgetLedgerPath });
  assert.equal(resumed.budget.fits, true);
  assert.equal(resumed.totals.reusedCount, 0);
  assert.throws(() => resolveTimeoutSpend(budgetLedgerPath, verified));
  assert.equal(reconcileMonthlyLedger(budgetLedgerPath, [budgetLedgerPath]).totalEstimatedUsd, 0.31);
});

test('a fresh failure invalidates old proof before the next trial can be interrupted', async t => {
  const cacheDir = mkdtempSync(join(tmpdir(), 'katana-contradiction-'));
  t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
  const options = { budgetLedgerPath: unusedLedger(t), cacheDir, repoRoot: REPO_ROOT, scenarios: [MINI_SCENARIOS[1]],
    runnerMetaResolver: (runner, model) => ({ runner, model, cliVersion: '1', isolation: { mode: 'isolated-home' }, runnerConfig: {} }) };
  const ok = async () => ({ reply: 'ready: trivial\ndone', costUsd: 0.01 });
  await runEvalSuite({ ...options, plan: buildExecutionPlan(options), runner: ok });
  const old = buildExecutionPlan(options);
  assert.equal(old.totals.reusedCount, 1);
  const file = join(cacheDir, old.items[0].fingerprint + '.json');
  const original = readFileSync(file);
  let count = 0, atSecondTrial, restored;
  const runner = async () => {
    if (++count === 1) return { reply: 'wrong', costUsd: 0.01 };
    if (count === 2) {
      atSecondTrial = buildExecutionPlan(options).totals.reusedCount;
      writeFileSync(file, original);
      restored = buildExecutionPlan(options).totals.reusedCount;
    }
    return ok();
  };
  await runEvalSuite({ ...options, plan: buildExecutionPlan({ ...options, allowReuse: false }), runner });
  assert.equal(atSecondTrial, 0);
  assert.equal(restored, 0);
});

test('a run crossing UTC midnight stops before charging January to December', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'katana-expiry-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const budgetLedgerPath = join(dir, 'month.json');
  let now = new Date('2026-12-31T23:59:59Z');
  recordMonthlySpend(budgetLedgerPath, { now: new Date('2026-12-19T12:55:00Z'), runId: 'MEI-339-stabilization' });
  const options = { budgetLedgerPath, repoRoot: REPO_ROOT, scenarios: [MINI_SCENARIOS[1]], ticket: 'MEI-347', now,
    runnerMetaResolver: (runner, model) => ({ runner, model, cliVersion: '1', isolation: { mode: 'isolated-home' }, runnerConfig: {} }) };
  const report = await runEvalSuite({ ...options, plan: buildExecutionPlan(options), clock: () => now,
    runner: async () => {
      now = new Date('2027-01-01T00:00:00Z');
      return { reply: 'ready: trivial\ndone', costUsd: 0.1 };
    } });
  assert.equal(report.status, 'incomplete');
  assert.match(report.budgetStopReason, /month/i);
  assert.equal(report.costs.knownCostUsd, 0.1);
});

test('one shared starting point preserves prior uncertainty and charges every later attempt once', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'katana-stabilization-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const budgetLedgerPath = join(dir, 'month.json');
  const now = new Date('2026-12-20Z');
  const options = { budgetLedgerPath, repoRoot: REPO_ROOT, scenarios: [MINI_SCENARIOS[0]], ticket: 'MEI-347', now,
    runnerMetaResolver: (runner, model) => ({ runner, model, cliVersion: '1', isolation: { mode: 'isolated-home' }, runnerConfig: {} }) };
  reconcileMonthlyLedger(budgetLedgerPath, [], { now });
  assert.equal(buildExecutionPlan(options).budget.fits, false);
  recordMonthlySpend(budgetLedgerPath, { now: new Date('2026-12-17Z'), runId: 'prior', unknownCount: 14 });
  const start = { now: new Date('2026-12-19T12:55:00Z'), runId: 'MEI-339-stabilization' };
  recordMonthlySpend(budgetLedgerPath, start);
  const plan = buildExecutionPlan(options);
  assert.equal(plan.budget.remainingMonthlyUsd, 99.968);
  const report = await runEvalSuite({ ...options, plan, runner: async () => ({ reply: 'Route: answer\ndone', costUsd: 0.1 }) });
  assert.equal(report.status, 'pass');
  recordMonthlySpend(budgetLedgerPath, start);
  assert.equal(buildExecutionPlan({ ...options, ticket: 'MEI-348' }).budget.monthlySpentUsd, 0.1);
  assert.equal(readMonthlyLedger(budgetLedgerPath, { now }).unknownCount, 14);
  assert.equal(buildExecutionPlan({ ...options, ticket: undefined }).budget.fits, false);
  recordMonthlySpend(budgetLedgerPath, { now, runId: 'later', pending: true });
  assert.equal(buildExecutionPlan(options).budget.fits, false);
});
