import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';
import { main, parseCliArgs } from '../../eval/cli.js';
import { buildClaudeArgs, createCommandRunner, parseClaudeJsonOutput, runEvalSuite } from '../../eval/runner.js';
import { SCENARIOS } from '../../eval/scenarios.js';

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
    const opts = parseCliArgs(['--skill', 'check-ready,draft-spec', '--scenario', 'escaped', '--json'], {
      EVAL_MODEL: 'haiku',
      EVAL_TIMEOUT_MS: '60000',
    });
    assert.deepEqual(opts.skills, ['check-ready', 'draft-spec']);
    assert.deepEqual(opts.scenarios, ['escaped']);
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

  test('executes end-to-end via CLI with --report and fake runnerFactory', async () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'katana-eval-cli-'));
    const reportPath = join(tempDir, 'report.json');
    let out = '';
    try {
      const exitCode = await main(['--scenario', 'triage-request/bug-output-file', '--report', reportPath], {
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
});
