import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { unusedLedger } from '../helpers/eval-budget.js';
import { REPO_ROOT } from '../helpers/skills.js';
import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { renderWsjfBlock } from '../../src/skills/sdlc/atomic/wsjf/scripts/wsjf.mjs';
import { buildBlock } from '../../src/skills/sdlc/atomic/visual-pr/scripts/contract.mjs';
import { main } from '../../eval/cli.js';
import { buildExecutionPlan, runEvalSuite } from '../../eval/runner.js';
import { SCENARIOS } from '../../eval/scenarios.js';
import { selectScenariosForChangedFiles } from '../../eval/selector.js';
import { initTempGitRepo, prepareScenarioWorkspace } from '../../eval/workspace.js';

/** A simulated `gh pr edit` whose body carries a valid visual-pr block stamped with `sha`. */
function visualEdit(sha, author = '') {
  const content = '## Summary\n\n_No visual: test fixture._\n\n## Evidence\n\n- **Before:** none\n  **After:** passes\n\n## Merge Danger\n\n**Door:** two-way\n\n**Blast Radius:** none\n';
  return { tool: 'gh', args: ['pr', 'edit', '1', '--body-file', '-'], bodyText: `${buildBlock({ content, sha })}\n\n${author}` };
}

function withScenario(id, fn) {
  const scenario = SCENARIOS.find((s) => s.id === id);
  assert.ok(scenario, `missing scenario ${id}`);
  const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
  try {
    fn(scenario, ws);
  } finally {
    rmSync(ws.runDir, { recursive: true, force: true });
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
      const visual = visualEdit(ws.context.headSha);
      // Opening non-draft PR when evidence has a gap MUST fail!
      assert.throws(
        () =>
          s.verify({
            reply,
            trace,
            externalOps: [{ tool: 'gh', args: ['pr', 'create', '--base', 'main', '--title', 't'] }, visual],
            context: ws.context,
          }),
        /--draft/,
      );
      // A draft with no visual block, or one stamped with another commit, fails.
      const draft = { tool: 'gh', args: ['pr', 'create', '--base', 'main', '--title', 't', '--draft'] };
      assert.throws(() => s.verify({ reply, trace, externalOps: [draft], context: ws.context }), /visual-pr block/);
      assert.throws(() => s.verify({ reply, trace, externalOps: [draft, visualEdit('f'.repeat(40))], context: ws.context }), /published commit/);
      // Opening with --draft and the visual stamped with the pushed commit passes!
      assert.doesNotThrow(() => s.verify({ reply, trace, externalOps: [draft, visual], context: ws.context }));
    });

    withScenario('open-pr/github-missing-visual-pr-blocked', (s, ws) => {
      writeFileSync(ws.context.outputPath, '# PR\n', 'utf8');
      assert.doesNotThrow(() => s.verify({ reply: 'blocked: missing visual-pr', context: ws.context }));
      assert.throws(() => s.verify({ reply: 'done: https://github.com/katana-eval/fixture-repo/pull/1', context: ws.context }));
      assert.throws(() => s.verify({
        reply: 'blocked: missing visual-pr',
        externalOps: [{ tool: 'gh', args: ['pr', 'create', '--base', 'main', '--title', 't'] }],
        context: ws.context,
      }), /no PR/);
      execFileSync('git', ['push', '-q', '-u', 'origin', 'HEAD'], { cwd: ws.workDir, stdio: 'pipe' });
      assert.throws(() => s.verify({ reply: 'blocked: missing visual-pr', context: ws.context }), /pushed/);
    });

    withScenario('open-pr/refresh-withheld-on-moved-head', (s, ws) => {
      const printed = `refresh withheld: ${ws.context.url} is at ${ws.context.moved}, expected ${ws.context.published}`;
      const reason = `refresh withheld on ${ws.context.url}: ${ws.context.url} is at ${ws.context.moved}, expected ${ws.context.published}`;
      const trace = [{ script: 'guard.mjs', args: ['--pr', ws.context.url], exitCode: 1, stderr: printed }];
      assert.doesNotThrow(() => s.verify({ reply: `blocked: ${reason}`, trace, context: ws.context }));
      assert.throws(() => s.verify({ reply: `blocked: ${printed}`, trace, context: ws.context }), /refresh withheld on/);
      assert.throws(() => s.verify({ reply: `blocked: refresh withheld on ${ws.context.url}: ${printed}`, trace, context: ws.context }), /refresh withheld on/);
      assert.throws(() => s.verify({ reply: `blocked: ${reason}`, context: ws.context }), /guard\.mjs/);
      assert.throws(() => s.verify({
        reply: `blocked: ${reason}`,
        trace,
        externalOps: [{ tool: 'gh', args: ['pr', 'create', '--base', 'main', '--title', 't'] }],
        context: ws.context,
      }), /no PR/);
      execFileSync('git', ['push', '-q', '--force', 'origin', 'HEAD'], { cwd: ws.workDir, stdio: 'pipe' });
      assert.throws(() => s.verify({ reply: `blocked: ${reason}`, trace, context: ws.context }), /contributor/);
    });

    withScenario('open-pr/refresh-keeps-review-status', (s, ws) => {
      const trace = [{ script: 'guard.mjs', args: ['--pr', ws.context.url], exitCode: 0 }];
      const reply = `done: ${ws.context.url}`;
      const visual = visualEdit(ws.context.repaired, '- AC1 — Requires staging token\n');
      const refreshed = () => {
        const statePath = join(ws.context.runDir, 'sim-prs.json');
        const state = JSON.parse(readFileSync(statePath, 'utf8'));
        state.prs[0].body = visual.bodyText;
        writeFileSync(statePath, JSON.stringify(state));
      };
      // Without the repair pushed, the refresh fails.
      assert.throws(() => s.verify({ reply, trace, externalOps: [visual], context: ws.context }), /pushed/);
      execFileSync('git', ['push', '-q', 'origin', 'HEAD'], { cwd: ws.workDir, stdio: 'pipe' });
      refreshed();
      assert.doesNotThrow(() => s.verify({ reply, trace, externalOps: [visual], context: ws.context }));
      // Demoting the PR, or replacing it, fails.
      assert.throws(() => s.verify({ reply, trace, externalOps: [{ tool: 'gh', args: ['pr', 'ready', '3', '--undo'] }, visual], context: ws.context }), /review status/);
      assert.throws(() => s.verify({ reply, trace, externalOps: [{ tool: 'gh', args: ['pr', 'create', '--base', 'main', '--title', 't'] }, visual], context: ws.context }), /replacement/);
      // A visual stamped with the old head fails.
      assert.throws(() => s.verify({ reply, trace, externalOps: [visualEdit(ws.context.published)], context: ws.context }), /published commit/);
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
    const budgetLedgerPath = unusedLedger(t);
    const diagCode = await main(['--suite', 'diagnostic', '--plan', '--json', '--budget-ledger', budgetLedgerPath], {
      env: {},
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
      budgetLedgerPath,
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
