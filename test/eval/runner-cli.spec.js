import { unusedLedger } from '../helpers/eval-budget.js';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';
import { main, parseCliArgs, resolveMergeBase, selectScenariosForChangedFiles } from '../../eval/cli.js';
import { buildClaudeArgs, createClaudeRunner, createCommandRunner, parseClaudeJsonOutput, runEvalSuite } from '../../eval/runner.js';
import { SCENARIOS } from '../../eval/scenarios.js';
import { initTempGitRepo } from '../../eval/workspace.js';

describe('claude runner helpers', () => {
  test('buildClaudeArgs configures headless print mode with isolated runDir access', () => {
    const args = buildClaudeArgs({ runDir: '/tmp/run-1', model: 'sonnet', maxBudgetUsd: '0.50' });
    assert.ok(args.includes('-p'));
    assert.ok(args.includes('--no-session-persistence'));
    assert.ok(args.includes('--disable-slash-commands'));
    assert.equal(args[args.indexOf('--output-format') + 1], 'json');
    assert.equal(args[args.indexOf('--permission-mode') + 1], 'bypassPermissions');
    assert.equal(args[args.indexOf('--add-dir') + 1], '/tmp/run-1');
    assert.equal(args[args.indexOf('--model') + 1], 'sonnet');
    assert.equal(args[args.indexOf('--max-budget-usd') + 1], '0.50');
    assert.equal(args.includes('--disallowedTools'), false);

    const noSubagents = buildClaudeArgs({ runDir: '/tmp/run-1', disallowedTools: ['Agent', 'Task'] });
    assert.equal(noSubagents[noSubagents.indexOf('--disallowedTools') + 1], 'Agent,Task');
  });

  test('parseClaudeJsonOutput extracts reply, cost, and rejects error payloads', () => {
    const ok = parseClaudeJsonOutput(
      JSON.stringify({ type: 'result', is_error: false, result: 'ready: trivial\nBug: no\ndone', total_cost_usd: 0.012, duration_ms: 1500 }),
    );
    assert.equal(ok.reply, 'ready: trivial\nBug: no\ndone');
    assert.equal(ok.costUsd, 0.012);
    assert.equal(ok.durationMs, 1500);

    assert.throws(
      () => parseClaudeJsonOutput(JSON.stringify({ type: 'result', is_error: true, result: 'Invalid API key' })),
      /Invalid API key/,
    );
  });
});

describe('runEvalSuite and createCommandRunner', () => {
  test('runs scenarios with an injectable runner and reports per-scenario pass/fail accurately', async () => {
    const subset = SCENARIOS.filter((s) =>
      ['check-ready/trivial-inline', 'check-ready/decisions-reformatted-blocked'].includes(s.id),
    );
    const fakeRunner = async ({ scenario }) => {
      if (scenario.id === 'check-ready/trivial-inline') {
        return { reply: 'ready: trivial\nBug: no\nDocs-only typo fix.\ndone', costUsd: 0.01 };
      }
      // Deliberately return wrong verdict to test fail reporting.
      return { reply: 'ready: issue\nBug: no\ndone', costUsd: 0.01 };
    };

    const report = await runEvalSuite({ scenarios: subset, runner: fakeRunner, repoRoot: REPO_ROOT });
    assert.equal(report.total, 2);
    assert.equal(report.passed, 1);
    assert.equal(report.failed, 1);
    assert.equal(report.results[0].status, 'pass');
    assert.equal(report.results[1].status, 'fail');
    assert.match(report.results[1].error, /blocked: decisions is malformed/);
  });

  test('createCommandRunner passes prompt on stdin and KATANA_EVAL_* env vars', async () => {
    const runner = createCommandRunner({
      command: 'node -e "const fs = require(\'fs\'); const p = fs.readFileSync(0, \'utf8\'); console.log(process.env.KATANA_EVAL_SKILL_DIR + \'|\' + p.length);"',
    });
    const res = await runner({
      prompt: 'hello world',
      workDir: tmpdir(),
      skillDir: '/tmp/fake-skill',
      ioDir: '/tmp/fake-io',
      runDir: '/tmp/fake-run',
    });
    assert.equal(res.reply.trim(), '/tmp/fake-skill|11');
  });
});

describe('eval CLI', () => {
  test('parseCliArgs parses flags and env defaults', () => {
    const opts = parseCliArgs(
      ['--skill', 'check-ready,draft-spec', '--scenario', 'escaped', '--changed-since', 'origin/main', '--json'],
      {
        EVAL_MODEL: 'haiku',
        EVAL_TIMEOUT_MS: '60000',
      },
    );
    assert.deepEqual(opts.skills, ['check-ready', 'draft-spec']);
    assert.deepEqual(opts.scenarios, ['escaped']);
    assert.equal(opts.changedSince, 'origin/main');
    assert.equal(opts.model, 'haiku');
    assert.equal(opts.timeoutMs, 60000);
    assert.equal(opts.json, true);
  });

  test('--list lists scenarios without calling any runner and exits 0', async () => {
    let out = '';
    const exitCode = await main(['--list'], {
      stdout: (chunk) => {
        out += chunk;
      },
      stderr: () => {},
    });
    assert.equal(exitCode, 0);
    assert.match(out, /triage-request\/answer-inline/);
    assert.match(out, /check-ready\/escaped-placeholder-blocked/);
    assert.match(out, /draft-spec\/issue-deferred-labels-cli/);
    assert.match(out, /review-change\/full-round-ledger-render/);
    assert.match(out, /wsjf\/rank-and-block-cli/);
  });

  test('executes end-to-end via CLI with --report and fake runnerFactory', async (t) => {
    const tempDir = mkdtempSync(join(tmpdir(), 'katana-eval-cli-'));
    const reportPath = join(tempDir, 'report.json');
    let out = '';
    try {
      const exitCode = await main(['--budget-ledger', unusedLedger(t), '--scenario', 'triage-request/bug-output-file', '--report', reportPath], {
        stdout: (chunk) => {
          out += chunk;
        },
        stderr: () => {},
        runnerFactory: () => async ({ context }) => {
          const routing = 'Route: bug\nGoal: change\nNext: spec\nKind: bug\nDuplicate of: none\n';
          writeFileSync(context.outputPath, routing, 'utf8');
          return { reply: `${routing}\ndone: ${context.outputPath}`, costUsd: 0.005 };
        },
      });
      assert.equal(exitCode, 0);
      assert.match(out, /PASS.*triage-request\/bug-output-file/);
      const saved = JSON.parse(readFileSync(reportPath, 'utf8'));
      assert.equal(saved.passed, 1);
      assert.equal(saved.failed, 0);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  test('CLI binary runs --list as a standalone process', () => {
    const out = execFileSync(process.execPath, [join(REPO_ROOT, 'eval/cli.js'), '--list', '--skill', 'wsjf'], {
      encoding: 'utf8',
    });
    assert.match(out, /wsjf\/rank-and-block-cli/);
    assert.doesNotMatch(out, /check-ready/);
  });

  test('selectScenariosForChangedFiles maps skill and fixture paths, ignores version/docs files, and runs smoke on harness changes', () => {
    const nonSkill = selectScenariosForChangedFiles(SCENARIOS, [
      'package.json',
      '.claude-plugin/marketplace.json',
      'apm.lock.yaml',
      'README.md',
      'AGENTS.md',
      'docs/atomic-skills.md',
      '.changeset/release.md',
    ]);
    assert.deepEqual(nonSkill, []);

    const sharedHarness = selectScenariosForChangedFiles(SCENARIOS, ['eval/cli.js']);
    assert.ok(sharedHarness.length > 0, 'shared harness edits select the representative smoke suite');

    const oneSkill = selectScenariosForChangedFiles(SCENARIOS, [
      'src/skills/sdlc/atomic/verify-behavior/scripts/check-pack-index.mjs',
      'README.md',
    ]);
    assert.ok(oneSkill.length > 0);
    assert.ok(oneSkill.every((s) => s.dependencies.some((dep) => dep.startsWith('src/skills/sdlc/atomic/verify-behavior'))));

    const fixtureOnly = selectScenariosForChangedFiles(SCENARIOS, [
      'test/skills/fixtures/published-markdown/escaped-issue.md',
    ]);
    assert.deepEqual(fixtureOnly.map((s) => s.id), ['check-ready/escaped-placeholder-blocked']);
  });

  test('--changed-since skips with exit 0 and zero LLM calls when only version or docs files changed', async (t) => {
    const repoDir = mkdtempSync(join(tmpdir(), 'katana-eval-changed-'));
    t.after(() => rmSync(repoDir, { recursive: true, force: true }));
    const [baseSha] = initTempGitRepo(repoDir, [
      { message: 'chore: base', files: { 'package.json': '{"version":"0.16.0"}\n', 'README.md': '# Base\n' } },
      { message: 'release: bump version', files: { 'package.json': '{"version":"0.16.1"}\n', 'README.md': '# Bumped\n' } },
    ]);

    let runnerCalled = false;
    let out = '';
    const reportPath = join(repoDir, 'skip-report.json');
    const code = await main(['--changed-since', baseSha, '--report', reportPath], {
      repoRoot: repoDir,
      stdout: (chunk) => {
        out += chunk;
      },
      stderr: () => {},
      runnerFactory: () => {
        runnerCalled = true;
        throw new Error('runner must not be called when skipping');
      },
    });
    assert.equal(code, 0);
    assert.equal(runnerCalled, false);
    assert.match(out, /No evaluated skills changed since .*skipping/i);
    const saved = JSON.parse(readFileSync(reportPath, 'utf8'));
    assert.equal(saved.skipped, true);
    assert.equal(saved.total, 0);

    let jsonOut = '';
    const jsonCode = await main(['--changed-since', baseSha, '--json'], {
      repoRoot: repoDir,
      stdout: (chunk) => {
        jsonOut += chunk;
      },
      stderr: () => {},
      runnerFactory: () => {
        throw new Error('runner must not be called when skipping');
      },
    });
    assert.equal(jsonCode, 0);
    assert.equal(JSON.parse(jsonOut).skipped, true);
  });

  test('--changed-since selects only changed skills (including uncommitted edits) and errors on invalid ref', async (t) => {
    const repoDir = mkdtempSync(join(tmpdir(), 'katana-eval-changed-skill-'));
    t.after(() => rmSync(repoDir, { recursive: true, force: true }));
    const [baseSha] = initTempGitRepo(repoDir, [
      { message: 'chore: base', files: { 'src/skills/sdlc/atomic/wsjf/SKILL.md': '# wsjf\n' } },
      { message: 'feat: edit wsjf', files: { 'src/skills/sdlc/atomic/wsjf/SKILL.md': '# wsjf v2\n' } },
    ]);

    let listed = '';
    const listCode = await main(['--changed-since', baseSha, '--list'], {
      repoRoot: repoDir,
      stdout: (chunk) => {
        listed += chunk;
      },
      stderr: () => {},
    });
    assert.equal(listCode, 0);
    assert.match(listed, /wsjf\/rank-and-block-cli/);
    assert.doesNotMatch(listed, /verify-change\//);

    // Uncommitted edit to verify-change adds verify-change to selection
    const uncommittedDir = join(repoDir, 'src/skills/sdlc/atomic/verify-change');
    execFileSync('mkdir', ['-p', uncommittedDir]);
    writeFileSync(join(uncommittedDir, 'SKILL.md'), '# verify-change draft\n', 'utf8');
    let withUncommitted = '';
    const uncommittedCode = await main(['--changed-since', baseSha, '--list'], {
      repoRoot: repoDir,
      stdout: (chunk) => {
        withUncommitted += chunk;
      },
      stderr: () => {},
    });
    assert.equal(uncommittedCode, 0);
    assert.match(withUncommitted, /wsjf\/rank-and-block-cli/);
    assert.match(withUncommitted, /verify-change\/features-only-invalid-mode-blocked/);

    let errOut = '';
    const badRefCode = await main(['--changed-since', 'nonexistent-ref-xyz', '--list'], {
      repoRoot: repoDir,
      stdout: () => {},
      stderr: (chunk) => {
        errOut += chunk;
      },
    });
    assert.equal(badRefCode, 1);
    assert.match(errOut, /Failed to resolve git ref "nonexistent-ref-xyz"/);
  });
});

// MEI-320: `--changed-since` runs the build tier; regression-only scenarios are listed as deferred
// with their reasons and run only with `--regressions` (on request, expected at epic end).
describe('MEI-320: build-tier runs and deferred regressions', () => {
  const sharedOnlyRepo = (t) => {
    const repoDir = mkdtempSync(join(tmpdir(), 'katana-eval-tiers-'));
    t.after(() => rmSync(repoDir, { recursive: true, force: true }));
    const [baseSha] = initTempGitRepo(repoDir, [
      { message: 'chore: base', files: { 'src/skills/sdlc/atomic/draft-spec/ears.md': '# ears\n' } },
      { message: 'feat: edit ears', files: { 'src/skills/sdlc/atomic/draft-spec/ears.md': '# ears v2\n' } },
    ]);
    return { repoDir, baseSha };
  };
  const capture = () => {
    const sink = { out: '' };
    sink.stdout = (chunk) => {
      sink.out += chunk;
    };
    return sink;
  };

  test('R3, R10: --plan lists regression-only scenarios as deferred, each with its reason', async (t) => {
    const { repoDir, baseSha } = sharedOnlyRepo(t);
    const sink = capture();
    const code = await main(['--budget-ledger', unusedLedger(t), '--changed-since', baseSha, '--plan', '--json'], {
      repoRoot: repoDir,
      stdout: sink.stdout,
      stderr: () => {},
      runnerFactory: () => {
        throw new Error('no runner in a plan');
      },
    });
    assert.equal(code, 0);
    const { plan } = JSON.parse(sink.out);
    const runIds = plan.items.map((item) => item.scenarioId);
    assert.ok(runIds.some((id) => id.startsWith('draft-spec/')), 'the changed skill runs');
    assert.ok(plan.items.every((item) => item.tier === 'build'));
    assert.ok(plan.deferred.length > 0, 'shared dependents are deferred');
    assert.ok(plan.deferred.every((d) => !runIds.includes(d.scenarioId) && /shared dependency changed/.test(d.reasons.join())));

    const text = capture();
    await main(['--changed-since', baseSha, '--plan'], { repoRoot: repoDir, stdout: text.stdout, stderr: () => {} });
    assert.match(text.out, /Deferred to the regression run \(--regressions\): \d+/);
  });

  test('R3: --regressions adds the deferred scenarios to the run', async (t) => {
    const { repoDir, baseSha } = sharedOnlyRepo(t);
    const build = capture();
    await main(['--changed-since', baseSha, '--plan', '--json'], { repoRoot: repoDir, stdout: build.stdout, stderr: () => {} });
    const all = capture();
    // The wider run may exceed the routine budget (exit 1 with BUDGET BLOCK); the plan is still written.
    await main(['--changed-since', baseSha, '--regressions', '--plan', '--json'], {
      repoRoot: repoDir,
      stdout: all.stdout,
      stderr: () => {},
    });
    const buildPlan = JSON.parse(build.out).plan;
    const fullPlan = JSON.parse(all.out).plan;
    const fullIds = new Set(fullPlan.items.map((item) => item.scenarioId));
    for (const d of buildPlan.deferred) assert.ok(fullIds.has(d.scenarioId), `${d.scenarioId} runs with --regressions`);
    assert.deepEqual(fullPlan.deferred, []);
    assert.equal(parseCliArgs(['--regressions']).regressions, true);
  });

  test('R3, R10: a change with only regression-tier dependents skips the build run with exit 0 and lists what it deferred with reasons', async (t) => {
    const repoDir = mkdtempSync(join(tmpdir(), 'katana-eval-fixture-only-'));
    t.after(() => rmSync(repoDir, { recursive: true, force: true }));
    const [baseSha] = initTempGitRepo(repoDir, [
      { message: 'chore: base', files: { 'test/helpers/verification-fixture.js': 'export const A = 1;\n' } },
      { message: 'fix: fixture', files: { 'test/helpers/verification-fixture.js': 'export const A = 2;\n' } },
    ]);
    const sink = capture();
    const code = await main(['--changed-since', baseSha], {
      repoRoot: repoDir,
      stdout: sink.stdout,
      stderr: () => {},
      runnerFactory: () => {
        throw new Error('runner must not be called');
      },
    });
    assert.equal(code, 0);
    assert.match(sink.out, /No build-tier scenarios changed since .*\d+ regression scenario\(s\) deferred \(--regressions\)/);

    const plan = capture();
    await main(['--changed-since', baseSha, '--plan'], { repoRoot: repoDir, stdout: plan.stdout, stderr: () => {} });
    assert.match(plan.out, /^- verify-change\/\S+ — shared dependency changed \(test\/helpers\/verification-fixture\.js/m);
  });
});

// Changed files come from `git diff <ref>...HEAD` (the merge-base); base reads use the same point, so
// a change made on <ref> after the branch point never reads as a branch edit.
describe('MEI-320: base reads use the merge-base', () => {
  test('a dependency bump on the base after the branch point does not count against a version-only branch bump', async (t) => {
    const repoDir = mkdtempSync(join(tmpdir(), 'katana-eval-merge-base-'));
    t.after(() => rmSync(repoDir, { recursive: true, force: true }));
    const manifest = (version, dep) => `${JSON.stringify({ name: 'x', version, dependencies: { dep } }, null, 2)}\n`;
    const [branchPoint] = initTempGitRepo(repoDir, [{ message: 'base', files: { 'package.json': manifest('1.0.0', '1.0.0') } }]);
    const git = (...args) => execFileSync('git', args, { cwd: repoDir, encoding: 'utf8' }).trim();
    git('checkout', '-q', '-b', 'feature');
    writeFileSync(join(repoDir, 'package.json'), manifest('1.1.0', '1.0.0'));
    git('commit', '-qam', 'bump the version only');
    git('checkout', '-q', 'main');
    writeFileSync(join(repoDir, 'package.json'), manifest('1.0.0', '2.0.0'));
    git('commit', '-qam', 'bump a dependency on main');
    git('checkout', '-q', 'feature');
    assert.equal(resolveMergeBase(repoDir, 'main'), branchPoint);

    let out = '';
    const code = await main(['--changed-since', 'main', '--plan', '--json'], {
      repoRoot: repoDir,
      stdout: (chunk) => {
        out += chunk;
      },
      stderr: () => {},
    });
    assert.equal(code, 0);
    const report = JSON.parse(out);
    assert.equal(report.skipped, true, 'a version-only bump on the branch selects nothing');
  });
});

// A scenario declares the environment its fixture needs (a credential the runbook reads, never a
// personal one) and a longer timeout when it fans out many sub-agents. Every runner honours both.
describe('per-scenario environment and timeout', () => {
  const fakeClaude = () => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-fake-claude-'));
    const bin = join(dir, 'claude');
    writeFileSync(bin, [
      '#!/usr/bin/env node',
      "if (process.argv.includes('--version')) { console.log('9.9.9 (fake)'); process.exit(0); }",
      "const wait = Number(process.env.FAKE_WAIT_MS || 0);",
      "setTimeout(() => console.log(JSON.stringify({ type: 'result', is_error: false, result: 'token=' + (process.env.ORDERS_API_TOKEN ?? 'none'), total_cost_usd: 0, duration_ms: 1 })), wait);",
    ].join('\n'));
    chmodSync(bin, 0o755);
    return { dir, bin };
  };
  const workspace = () => {
    const runDir = mkdtempSync(join(tmpdir(), 'katana-run-'));
    return { prompt: 'p', workDir: runDir, runDir, binDir: join(runDir, 'bin'), homeDir: join(runDir, 'home'), tmpDir: join(runDir, 'tmp') };
  };

  test("the claude runner passes the scenario's env to the model CLI, and nothing when it declares none", async () => {
    const { bin } = fakeClaude();
    const runner = createClaudeRunner({ bin });
    const withToken = await runner({ ...workspace(), scenario: { id: 'x', env: { ORDERS_API_TOKEN: 'eval-token' } } });
    assert.equal(withToken.reply, 'token=eval-token');
    const without = await runner({ ...workspace(), scenario: { id: 'y' } });
    assert.equal(without.reply, 'token=none');
  });

  test("the scenario's timeoutMs overrides the runner default", async () => {
    const { bin } = fakeClaude();
    process.env.FAKE_WAIT_MS = '400';
    try {
      const runner = createClaudeRunner({ bin, timeoutMs: 100 });
      await assert.rejects(runner({ ...workspace(), scenario: { id: 'x', env: { FAKE_WAIT_MS: '400' } } }), /timed out after 100 ms/);
      const slow = await runner({ ...workspace(), scenario: { id: 'y', env: { FAKE_WAIT_MS: '400' }, timeoutMs: 5000 } });
      assert.equal(slow.reply, 'token=none');
    } finally {
      delete process.env.FAKE_WAIT_MS;
    }
  });

  test('the command runner passes the env too', async () => {
    const runner = createCommandRunner({ command: 'node -e "console.log(process.env.ORDERS_API_TOKEN)"' });
    const res = await runner({ ...workspace(), skillDir: '/tmp/s', ioDir: '/tmp/io', scenario: { id: 'x', env: { ORDERS_API_TOKEN: 'eval-token' } } });
    assert.equal(res.reply.trim(), 'eval-token');
  });

  test('the scenarios that drive authenticated journeys get the fixture token; the missing-token scenario does not', () => {
    const env = (id) => SCENARIOS.find((s) => s.id === id)?.env ?? {};
    for (const id of ['reproduce-bug/verification-map-journey-confirmed', 'verify-behavior/issue-criteria-plus-affected-feature']) {
      assert.ok(env(id).ORDERS_API_TOKEN, `${id} needs ORDERS_API_TOKEN for its authenticated journey`);
    }
    assert.equal(env('verify-behavior/features-all-with-gap').ORDERS_API_TOKEN, undefined, 'the gap scenario tests a missing token');
  });

  test('the cross-repo review, which fans out per-repo reviewers and validators, gets a longer timeout', () => {
    const review = SCENARIOS.find((s) => s.id === 'review-change/across-repos-contract-in-combination');
    assert.ok(review.timeoutMs >= 420_000);
  });

  test('every scenario that runs a full review-change round or a full live pass gets the longer timeout', () => {
    for (const id of [
      'review-change/full-round-ledger-render',
      'review-change/verification-map-weakened-assertion',
      'review-change/verification-map-missing-coverage',
      'journey/serial-vs-overlapped-review',
      'journey/build-verify-review-address-pr',
      'maintain-verification-map/home-map-changed',
      'maintain-verification-map/home-regression-blocked',
    ]) {
      const scenario = SCENARIOS.find((s) => s.id === id);
      assert.ok(scenario, `${id} exists`);
      assert.ok(scenario.timeoutMs >= 420_000, `${id} needs a longer timeout`);
    }
  });
});

test('the CLI exposes missing coverage separately from deferred cost and refuses a missing ledger', async t => {
  const repoRoot = mkdtempSync(join(tmpdir(), 'katana-eval-plan-'));
  t.after(() => rmSync(repoRoot, { recursive: true, force: true }));
  const observer = 'src/skills/sdlc/flows/repair-pr/SKILL.md';
  const fix = 'src/skills/sdlc/atomic/address-findings/SKILL.md';
  const [base] = initTempGitRepo(repoRoot, [
    { message: 'base', files: { [observer]: 'read', [fix]: 'fix' } },
    { message: 'edit', files: { [observer]: 'write', [fix]: 'resume' } },
  ]);
  const ledger = join(repoRoot, 'missing.json');
  const args = ['--changed-since', 'HEAD^', '--budget-ledger', ledger, '--ticket', 'MEI-347', '--json'];
  const run = async flags => {
    let out = '';
    const code = await main([...args, ...flags], {
      repoRoot, stdout: chunk => out += chunk, env: { EVAL_TIMEOUT_MS: '9999' },
      runnerFactory: () => { throw new Error('a missing ledger must block execution'); },
    });
    assert.equal(code, 1);
    return JSON.parse(out);
  };
  const { plan } = await run(['--plan']);
  assert.deepEqual(plan.gaps, [observer]);
  assert.equal(plan.budget.remainingMonthlyUsd, null);
  assert.equal(plan.budgetLedgerPath, ledger);
  const journey = plan.deferred.find(d => d.scenarioId === 'journey/build-verify-review-address-pr');
  assert.equal(journey.estimatedCostUsd, 7.54);
  assert.ok(journey.unknownInputs.includes('dependency:src/skills/sdlc/flows/implement-issue/SKILL.md'));
  const report = await run([]);
  assert.equal(report.status, 'incomplete');
  assert.equal(report.remainingUsd, plan.totals.estimatedCostUsd);
  assert.match(report.nextCommand, /--plan/);
  assert.ok(report.nextCommand.includes(base));
  assert.ok(report.nextCommand.includes('--timeout 9999'));
  assert.equal(report.results.length, 0);
});
