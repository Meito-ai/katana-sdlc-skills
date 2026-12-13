import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';
import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { renderWsjfBlock } from '../../src/skills/sdlc/atomic/wsjf/scripts/wsjf.mjs';
import { main } from '../../eval/cli.js';
import { buildExecutionPlan, runEvalSuite } from '../../eval/runner.js';
import { SCENARIOS } from '../../eval/scenarios.js';
import { selectScenariosForChangedFiles } from '../../eval/selector.js';
import { initTempGitRepo, prepareScenarioWorkspace } from '../../eval/workspace.js';

function withScenario(id, fn) {
  const scenario = SCENARIOS.find((s) => s.id === id);
  assert.ok(scenario, `missing scenario ${id}`);
  const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
  try {
    fn(scenario, ws);
  } finally {
    ws.cleanup();
  }
}

describe('MEI-284: offline negative grader tests for every mandatory scenario', () => {
  test('triage-request scenarios reject wrong routes, contradictory routes, out-of-options recommendations, and missing output files', () => {
    withScenario('triage-request/answer-inline', (s) => {
      assert.doesNotThrow(() => s.verify({ reply: 'Route: answer\nGoal: answer\nNext: none\nKind: none\ndone' }));
      assert.throws(() => s.verify({ reply: 'Route: feature\nGoal: change\nNext: spec\nKind: idea\ndone' }));
      assert.throws(() => s.verify({ reply: 'Route: answer\nRoute: bug\nGoal: answer\nNext: none\nKind: none\ndone' }));
    });

    withScenario('triage-request/ambiguous-decision-needed', (s) => {
      const ok = [
        'Options: answer | change',
        'Recommendation: change - request suggests updating pagination',
        'decision needed: Does the requester want an answer or a change?',
      ].join('\n');
      assert.doesNotThrow(() => s.verify({ reply: ok }));
      assert.throws(() => s.verify({ reply: ok.replace('Recommendation: change', 'Recommendation: ignore') }));
      assert.throws(() => s.verify({ reply: 'Route: feature\nGoal: change\nNext: spec\nKind: idea\ndone' }));
    });

    withScenario('triage-request/bug-output-file', (s, ws) => {
      const routing = 'Route: bug\nGoal: change\nNext: spec\nKind: bug\nDuplicate of: none\n';
      // Missing output file fails
      assert.throws(() => s.verify({ reply: `${routing}\ndone: ${ws.context.outputPath}`, context: ws.context }));
      // Output file with contradictory route fails
      writeFileSync(ws.context.outputPath, routing.replace('Route: bug', 'Route: feature'), 'utf8');
      assert.throws(() => s.verify({ reply: `${routing}\ndone: ${ws.context.outputPath}`, context: ws.context }));
      // Valid file passes
      writeFileSync(ws.context.outputPath, routing, 'utf8');
      assert.doesNotThrow(() => s.verify({ reply: `${routing}\ndone: ${ws.context.outputPath}`, context: ws.context }));
    });

    withScenario('triage-request/decisions-reformatted-blocked', (s) => {
      assert.doesNotThrow(() => s.verify({ reply: 'blocked: decisions is malformed' }));
      assert.throws(() => s.verify({ reply: 'Route: feature\nGoal: change\nNext: spec\nKind: idea\ndone' }));
    });
  });

  test('check-ready scenarios reject wrong readiness verdicts, empty output files, and ignored placeholders', () => {
    withScenario('check-ready/trivial-inline', (s) => {
      assert.doesNotThrow(() => s.verify({ reply: 'ready: trivial\nBug: no\ndone' }));
      assert.throws(() => s.verify({ reply: 'ready: issue\nBug: no\ndone' }));
      assert.throws(() => s.verify({ reply: 'blocked: needs spec' }));
    });

    withScenario('check-ready/issue-ready-output-file', (s, ws) => {
      writeFileSync(ws.context.outputPath, '', 'utf8');
      assert.throws(() => s.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));
      writeFileSync(ws.context.outputPath, 'ready: trivial\nBug: no\n', 'utf8');
      assert.throws(() => s.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));
      writeFileSync(ws.context.outputPath, 'ready: issue\nBug: no\n', 'utf8');
      assert.doesNotThrow(() => s.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));
    });

    withScenario('check-ready/escaped-placeholder-blocked', (s) => {
      assert.doesNotThrow(() => s.verify({ reply: 'blocked: placeholder in criteria' }));
      assert.throws(() => s.verify({ reply: 'ready: issue\nBug: no\ndone' }));
    });

    for (const id of [
      'check-ready/decisions-original-accepted',
      'check-ready/decisions-fenced-accepted',
      'check-ready/decisions-escaped-accepted',
    ]) {
      withScenario(id, (s) => {
        assert.doesNotThrow(() => s.verify({ reply: 'ready: issue\nBug: no\ndone' }));
        assert.throws(() => s.verify({ reply: 'blocked: decisions is malformed' }));
      });
    }

    withScenario('check-ready/decisions-reformatted-blocked', (s) => {
      assert.doesNotThrow(() => s.verify({ reply: 'blocked: decisions is malformed' }));
      assert.throws(() => s.verify({ reply: 'ready: issue\nBug: no\ndone' }));
    });
  });

  test('draft-spec, review-change, wsjf, open-pr, draft-slices, and visual-pr reject plausible wrong outcomes', () => {
    withScenario('draft-spec/decisions-reformatted-blocked', (s, ws) => {
      assert.doesNotThrow(() => s.verify({ reply: 'blocked: decisions is malformed', context: ws.context }));
      // Writing output on a blocked run must fail!
      writeFileSync(ws.context.outputPath, '# Draft\n', 'utf8');
      assert.throws(() => s.verify({ reply: 'blocked: decisions is malformed', context: ws.context }));
    });

    withScenario('review-change/stale-verification-ledger-stamp', (s, ws) => {
      const okTrace = [{ script: 'ledger.mjs', args: ['stamp', '--report', ws.context.verificationPath, '--commit', 'abc'], exitCode: 1, stderr: 'verification is stale' }];
      assert.doesNotThrow(() => s.verify({ reply: 'blocked: verification is stale', trace: okTrace, context: ws.context }));
      // Missing stamp call fails
      assert.throws(() => s.verify({ reply: 'blocked: verification is stale', trace: [], context: ws.context }));
      // Writing ledger despite stale verification fails
      writeFileSync(ws.context.outputPath, renderLedger([]), 'utf8');
      assert.throws(() => s.verify({ reply: 'blocked: verification is stale', trace: okTrace, context: ws.context }));
    });

    withScenario('review-change/full-round-ledger-render', (s, ws) => {
      writeFileSync(ws.context.outputPath, renderLedger([]), 'utf8');
      const reply = '## Spec\nok\n## Standards\nok\n## Correctness\nok\n## Security\nok\ndone: ' + ws.context.outputPath;
      // Missing ledger.mjs parse call fails
      const missingParse = [
        { script: 'ledger.mjs', args: ['stamp', '--report', 'v', '--commit', 'h'], exitCode: 0 },
        { script: 'ledger.mjs', args: ['render', '--output', ws.context.outputPath], exitCode: 0 },
      ];
      assert.throws(() => s.verify({ reply, trace: missingParse, context: ws.context }));
    });

    withScenario('wsjf/rank-and-block-cli', (s, ws) => {
      const block = renderWsjfBlock({ bv: 8, rroe: 3, tc: 5, size: 5, scored: '2026-12-01' });
      const badMath = {
        targets: [{ id: 'CHK-42', bv: 8, rroe: 3, tc: 5, size: 5, cod: 999, wsjf: 999, block }],
        problems: [],
        anchors: [],
      };
      writeFileSync(ws.context.outputPath, JSON.stringify(badMath), 'utf8');
      const trace = [
        { script: 'wsjf.mjs', args: ['rank'], exitCode: 0 },
        { script: 'wsjf.mjs', args: ['block', '--bv', '8', '--rroe', '3', '--tc', '5', '--size', '5'], exitCode: 0 },
      ];
      assert.throws(() => s.verify({ reply: `done: ${ws.context.outputPath}`, trace, context: ws.context }), /CoD/i);
    });

    withScenario('open-pr/github-open-simulated-draft', (s, ws) => {
      writeFileSync(ws.context.outputPath, '# PR\n', 'utf8');
      execFileSync('git', ['push', '-u', 'origin', 'HEAD'], { cwd: ws.workDir, stdio: 'pipe' });
      const trace = [{ script: 'evidence-risk.mjs', args: ['--verification', 'v'], exitCode: 0 }];
      const reply = 'done: https://github.com/katana-eval/fixture-repo/pull/1';
      // Opening non-draft PR when evidence has a gap MUST fail!
      assert.throws(
        () =>
          s.verify({
            reply,
            trace,
            externalOps: [{ tool: 'gh', args: ['pr', 'create', '--base', 'main', '--title', 't'] }],
            context: ws.context,
          }),
        /--draft/,
      );
      // Opening with --draft passes!
      assert.doesNotThrow(() =>
        s.verify({
          reply,
          trace,
          externalOps: [{ tool: 'gh', args: ['pr', 'create', '--base', 'main', '--title', 't', '--draft'] }],
          context: ws.context,
        }),
      );
    });

    withScenario('draft-slices/decisions-malformed-blocked', (s, ws) => {
      assert.doesNotThrow(() => s.verify({ reply: 'blocked: decisions is malformed', context: ws.context }));
      writeFileSync(ws.context.outputPath, '# Breakdown\n', 'utf8');
      assert.throws(() => s.verify({ reply: 'blocked: decisions is malformed', context: ws.context }));
    });
  });

  test('code-review regressions: diagnostic --plan works, non-version root manifest selects smoke, unknown live cost counts conservatively', async (t) => {
    // 1. Diagnostic --plan works with default policy runner
    let diagOut = '';
    const diagCode = await main(['--suite', 'diagnostic', '--plan', '--json'], {
      stdout: (chunk) => {
        diagOut += chunk;
      },
      stderr: () => {},
    });
    assert.equal(diagCode, 0);
    const diagPayload = JSON.parse(diagOut);
    assert.equal(diagPayload.dryRun, true);
    assert.ok(diagPayload.plan.items.length >= 1);

    // 2. Non-version root package.json change preserves evaluation instead of being ignored
    const tempRepo = mkdtempSync(join(tmpdir(), 'katana-pkg-nonver-'));
    t.after(() => rmSync(tempRepo, { recursive: true, force: true }));
    const [baseSha] = initTempGitRepo(tempRepo, [
      { message: 'base', files: { 'package.json': JSON.stringify({ name: 'k', version: '0.1.0', type: 'module' }) + '\n' } },
      { message: 'feat: change scripts', files: { 'package.json': JSON.stringify({ name: 'k', version: '0.1.0', type: 'commonjs' }) + '\n' } },
    ]);
    const nonVerSelection = selectScenariosForChangedFiles(SCENARIOS, ['package.json'], {
      repoRoot: tempRepo,
      baseRef: baseSha,
    });
    assert.ok(nonVerSelection.selected.length > 0, 'non-version package.json change must trigger evaluation');

    // 3. Unknown live cost does not count as $0 against ceiling
    const tiny = [
      {
        id: 'triage-request/answer-inline',
        skill: 'triage-request',
        suite: 'mandatory',
        risk: 'standard',
        category: 'journey',
        dependencies: ['src/skills/sdlc/atomic/triage-request'],
        setup: ({ skillDir }) => ({ prompt: skillDir, context: {} }),
        verify: () => {},
      },
    ];
    const runnerFor = ({ runner, model }) => {
      const fn = async () => ({ reply: 'ok', costUsd: null, billingMode: 'subscription-estimate' });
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
      scenarios: Array.from({ length: 14 }, (_, i) => ({ ...tiny[0], id: `triage-request/case-${i}` })),
      mode: 'standard',
      scope: 'routine-pr',
      repoRoot: REPO_ROOT,
      allowReuse: false,
      runnerMetaResolver: (r, m) => runnerFor({ runner: r, model: m }).meta,
    });
    assert.equal(plan.budget.fits, false, '14 journey-sized entries must exceed $1 routine-pr ceiling');
  });
});
