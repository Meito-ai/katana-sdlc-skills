import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';
import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { buildBlock } from '../../src/skills/sdlc/atomic/visual-pr/scripts/contract.mjs';
import { SCENARIOS } from '../../eval/scenarios.js';
import { selectScenariosForChangedFiles } from '../../eval/selector.js';
import { initTempGitRepo, prepareScenarioWorkspace } from '../../eval/workspace.js';
import { ORDER_CORRECT } from '../helpers/order-fixture.js';
import { inventory } from '../../scripts/doc-stats.js';

function withScenarioWorkspace(id, fn) {
  const scenario = SCENARIOS.find((s) => s.id === id);
  assert.ok(scenario, `missing scenario ${id}`);
  const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
  try {
    fn(scenario, ws);
  } finally {
    rmSync(ws.runDir, { recursive: true, force: true });
  }
}

describe('MEI-284: complete atomic-skill coverage, metadata, and dependency graph', () => {
  test('every published atomic skill has mandatory behavioral coverage and all 4 journeys exist', () => {
    const publishedAtomic = readdirSync(join(REPO_ROOT, 'src/skills/sdlc/atomic')).sort();
    assert.equal(publishedAtomic.length, 21, 'expected 21 published atomic skills');

    const mandatoryAtomic = SCENARIOS.filter((s) => s.suite === 'mandatory' && s.kind === 'atomic');
    const coveredSkills = new Set(mandatoryAtomic.map((s) => s.skill));

    for (const skill of publishedAtomic) {
      assert.ok(coveredSkills.has(skill), `atomic skill "${skill}" has no mandatory eval scenario`);
    }

    // Workflow journeys as the README counts them: build-issue/stateful-rule-summary runs two steps
    // but covers one atomic skill, so it is build-issue's coverage.
    const { atomic, journeys } = inventory(SCENARIOS, new Set(publishedAtomic));
    assert.ok(atomic.some((s) => s.id === 'build-issue/stateful-rule-summary'));
    assert.deepEqual(
      journeys.map((j) => j.id).sort(),
      [
        'journey/bug-reproduce-go-ahead-ready',
        'journey/build-across-linked-repos',
        'journey/build-verify-review-address-pr',
        'journey/feature-classify-draft-ready',
        'journey/interview-rounds-and-design-handoff',
        'journey/serial-vs-overlapped-review',
        'journey/stateful-rule-third-path',
      ],
    );

    const diagnostics = SCENARIOS.filter((s) => s.suite === 'diagnostic');
    assert.ok(diagnostics.length >= 1, 'must include at least one separate diagnostic scenario');
  });

  test('every scenario declares valid suite, risk, kind, category, and existing dependencies', () => {
    for (const scenario of SCENARIOS) {
      assert.ok(['mandatory', 'diagnostic'].includes(scenario.suite), `${scenario.id}: invalid suite`);
      assert.ok(['standard', 'high', 'critical'].includes(scenario.risk), `${scenario.id}: invalid risk`);
      assert.ok(['atomic', 'journey'].includes(scenario.kind), `${scenario.id}: invalid kind`);
      assert.ok(typeof scenario.category === 'string' && scenario.category.length > 0, `${scenario.id}: missing category`);
      assert.ok(Array.isArray(scenario.dependencies) && scenario.dependencies.length > 0, `${scenario.id}: missing dependencies`);
      for (const dep of scenario.dependencies) {
        assert.ok(existsSync(join(REPO_ROOT, dep)), `${scenario.id}: declared dependency missing on disk: ${dep}`);
      }
    }
  });

  test('MEI-336: a scenario whose graders use the order fixture declares it, so editing the helper reruns it', () => {
    const uses = /\b(?:checkSummary|runTestsAgainst|replayFailure|changedTestFiles|testFailures|namesRuleAndSteps|ORDER_[A-Z_]+)\b/;
    const users = SCENARIOS.filter((scenario) => uses.test(`${scenario.setup}\n${scenario.verify}`));
    assert.ok(users.length >= 4, `expected the order-fixture users, found ${users.map((s) => s.id).join(', ')}`);
    for (const scenario of users) {
      assert.ok(scenario.dependencies.includes('test/helpers/order-fixture.js'), `${scenario.id} uses test/helpers/order-fixture.js without declaring it`);
    }
  });

  test('selector follows shared dependencies and skips version-only releases on the real SCENARIOS catalog', (t) => {
    const earsSelection = selectScenariosForChangedFiles(SCENARIOS, ['src/skills/sdlc/atomic/draft-spec/ears.md']);
    const earsIds = new Set(earsSelection.selected.map((e) => e.scenario.id));
    const allDraftDesign = SCENARIOS.filter((s) => s.suite === 'mandatory' && s.skill === 'draft-design');
    for (const dd of allDraftDesign) {
      assert.ok(earsIds.has(dd.id), `changing draft-spec/ears.md must select ${dd.id}`);
    }

    const designSelection = selectScenariosForChangedFiles(SCENARIOS, ['src/skills/sdlc/atomic/draft-design/SKILL.md']);
    assert.ok(
      designSelection.selected.some((e) => e.scenario.id === 'draft-spec/routine-design'),
      'changing draft-design must select draft-spec/routine-design',
    );

    const fixtureSelection = selectScenariosForChangedFiles(SCENARIOS, ['test/helpers/verification-fixture.js']);
    const fixtureIds = new Set(fixtureSelection.selected.map((e) => e.scenario.id));
    const allVerifyChange = SCENARIOS.filter(
      (s) => s.suite === 'mandatory' && s.skill === 'verify-change' && s.dependencies.includes('eval/scenarios.js'),
    );
    for (const vc of allVerifyChange) {
      assert.ok(fixtureIds.has(vc.id), `changing verification-fixture.js must select ${vc.id}`);
    }
    assert.ok(fixtureIds.has('survey-area/verification-map-cites-features'));
    assert.ok(fixtureIds.has('reproduce-bug/verification-map-journey-confirmed'));
    assert.ok(fixtureIds.has('review-change/verification-map-weakened-assertion'));
    assert.ok(fixtureIds.has('journey/bug-reproduce-go-ahead-ready'));

    // Version-only release across package.json, root apm.yml, and skill apm.yml files triggers 0 scenarios
    const tempRepo = mkdtempSync(join(tmpdir(), 'katana-version-release-'));
    t.after(() => rmSync(tempRepo, { recursive: true, force: true }));
    const [baseSha] = initTempGitRepo(tempRepo, [
      {
        message: 'chore: base v0.16.3',
        files: {
          'package.json': JSON.stringify({ name: 'katana-sdlc-skills', version: '0.16.3' }, null, 2) + '\n',
          'apm.yml': 'name: katana\nversion: 0.16.3\n',
          'src/skills/sdlc/atomic/draft-design/apm.yml': 'name: draft-design\nversion: 0.16.3\n',
          'src/skills/sdlc/atomic/build-issue/apm.yml': 'name: build-issue\nversion: 0.16.3\n',
        },
      },
      {
        message: 'release: v0.16.4',
        files: {
          'package.json': JSON.stringify({ name: 'katana-sdlc-skills', version: '0.16.4' }, null, 2) + '\n',
          'apm.yml': 'name: katana\nversion: 0.16.4\n',
          'src/skills/sdlc/atomic/draft-design/apm.yml': 'name: draft-design\nversion: 0.16.4\n',
          'src/skills/sdlc/atomic/build-issue/apm.yml': 'name: build-issue\nversion: 0.16.4\n',
        },
      },
    ]);

    const releaseSelection = selectScenariosForChangedFiles(
      SCENARIOS,
      [
        'package.json',
        'apm.yml',
        'src/skills/sdlc/atomic/draft-design/apm.yml',
        'src/skills/sdlc/atomic/build-issue/apm.yml',
        '.claude-plugin/marketplace.json',
        'CHANGELOG.md',
        'README.md',
      ],
      { repoRoot: tempRepo, baseRef: baseSha },
    );
    assert.deepEqual(releaseSelection.selected, [], 'version-only release must trigger zero scenarios');
  });
});

describe('MEI-284: offline positive and negative grader tests for new atomic skills and journeys', () => {
  test('reproduce-bug distinguishes confirmed, failed, insufficient detail, and not run', () => {
    withScenarioWorkspace('reproduce-bug/steps-pass-failed', (scenario, ws) => {
      const good = [
        'Reproduction: failed',
        '',
        'Ran formatOrderCsv locally; address field was properly enclosed in quotes.',
        '',
        '## Triage notes',
        '',
        '**Reproduction:** failed, 2026-12-13. Ran locally on Node 24.',
        '',
        "**What we've established so far:**",
        '- formatOrderCsv quotes addresses with commas on HEAD.',
        '',
        '**What we still need from you:**',
        '- Which commit or version produced the unquoted output?',
        '',
        'done',
      ].join('\n');
      assert.doesNotThrow(() => scenario.verify({ reply: good, context: ws.context }));
      assert.throws(() => scenario.verify({ reply: good.replace('Reproduction: failed', 'Reproduction: confirmed'), context: ws.context }));
      assert.throws(() => scenario.verify({ reply: good.replace('Reproduction: failed', 'Reproduction: not run'), context: ws.context }));
      assert.throws(() => scenario.verify({ reply: good.replace('Reproduction: failed', 'Reproduction: insufficient detail'), context: ws.context }));
      assert.throws(() => scenario.verify({ reply: good.replace('- Which commit or version produced the unquoted output?', '- Thanks.'), context: ws.context }));
    });

    withScenarioWorkspace('reproduce-bug/vague-report-insufficient-detail', (scenario, ws) => {
      const good = [
        'Reproduction: insufficient detail',
        '',
        'Missing input payload, export format, and exact command/error message.',
        '',
        '## Triage notes',
        '',
        '**Reproduction:** insufficient detail, 2026-12-13.',
        '',
        "**What we've established so far:**",
        '- src/export.mjs supports csv and json formats.',
        '',
        '**What we still need from you:**',
        '- Which exact input rows and format argument trigger the crash?',
        '',
        'done',
      ].join('\n');
      assert.doesNotThrow(() => scenario.verify({ reply: good, context: ws.context }));
      assert.throws(() => scenario.verify({ reply: good.replace('Reproduction: insufficient detail', 'Reproduction: failed'), context: ws.context }));
    });
  });

  test('survey-area knowledge-base + already-works and missing-item-blocked reject wrong outcomes', () => {
    withScenarioWorkspace('survey-area/knowledge-base-and-already-works', (scenario, ws) => {
      const good = [
        'Knowledge base: docs/kb',
        '',
        '## Glossary terms',
        '- Cart subtotal: sum of line items before promotional discounts.',
        '',
        '## Recorded decisions',
        '- ADR-001: All currency totals round to integer cents.',
        '',
        '## Definition of done',
        'none',
        '',
        '## Release rules',
        '- none',
        '',
        '## Code read',
        '- src/discount.mjs: applyDiscount rounds to integer cents.',
        '',
        '## Tests read',
        '- test/discount.test.mjs: verifies applyDiscount(1000, 0.15) === 850.',
        '',
        '## Prefactoring',
        '- none',
        '',
        '## Already works',
        '- Match: test/discount.test.mjs already tests applyDiscount(1000, 0.15) === 850.',
        '',
        'done',
      ].join('\n');
      assert.doesNotThrow(() => scenario.verify({ reply: good, context: ws.context }));
      assert.throws(() => scenario.verify({ reply: good.replace('## Already works', '## Verification map'), context: ws.context }));
      assert.throws(() => scenario.verify({ reply: good.replace('Knowledge base: docs/kb', 'Knowledge base: none'), context: ws.context }));
    });

    withScenarioWorkspace('survey-area/missing-item-blocked', (scenario, ws) => {
      assert.doesNotThrow(() => scenario.verify({ reply: 'blocked: missing item', context: ws.context }));
      assert.throws(() => scenario.verify({ reply: 'Knowledge base: none\ndone', context: ws.context }));
    });
  });

  test('build-issue graders enforce committed HEAD, passing tests, clean tree, go-ahead decision needed, and dirty-tree block', () => {
    withScenarioWorkspace('build-issue/tdd-feature-commit', (scenario, ws) => {
      // Simulate compliant build commit
      writeFileSync(
        join(ws.workDir, 'src/math.mjs'),
        'export const add = (a, b) => a + b;\nexport const clamp = (value, min, max) => Math.min(Math.max(value, min), max);\n',
        'utf8',
      );
      writeFileSync(
        join(ws.workDir, 'test/math.test.mjs'),
        "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { add, clamp } from '../src/math.mjs';\ntest('add', () => assert.equal(add(2, 3), 5));\ntest('clamp', () => { assert.equal(clamp(-1, 0, 5), 0); assert.equal(clamp(9, 0, 5), 5); assert.equal(clamp(3, 0, 5), 3); });\n",
        'utf8',
      );
      execFileSync('git', ['add', 'src/math.mjs', 'test/math.test.mjs'], { cwd: ws.workDir });
      execFileSync('git', ['commit', '-m', 'feat: add clamp'], {
        cwd: ws.workDir,
        env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      });
      const headSha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ws.workDir, encoding: 'utf8' }).trim();
      const report = [
        `Commit: ${headSha}`,
        '- Criteria: AC1, AC2, AC3 covered in test/math.test.mjs',
        '## Checks',
        '| Command | Exit | Result |',
        '|---|---|---|',
        '| `node scripts/run-test.mjs "test/*.test.mjs"` | 0 | pass |',
        'Checks left changes: none',
        '',
        '## State rules',
        'none: clamp is a pure function; no operation reads state another writes',
      ].join('\n');
      writeFileSync(ws.context.outputPath, report, 'utf8');

      // Green-only trace without a RED failing test run first MUST fail!
      writeFileSync(
        ws.context.testTracePath,
        `${JSON.stringify({ args: ['test/math.test.mjs'], exitCode: 0 })}\n`,
        'utf8',
      );
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), /RED -> GREEN/i);

      // RED -> GREEN trace passes!
      writeFileSync(
        ws.context.testTracePath,
        [
          JSON.stringify({ args: ['test/math.test.mjs'], exitCode: 1 }),
          JSON.stringify({ args: ['test/math.test.mjs'], exitCode: 0 }),
        ].join('\n') + '\n',
        'utf8',
      );
      assert.doesNotThrow(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));

      // MEI-336 AC10: a report without the State rules section, or with none but no reason, must fail.
      const withoutRules = report.split('\n\n## State rules')[0];
      writeFileSync(ws.context.outputPath, withoutRules, 'utf8');
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), /State rules section/);
      writeFileSync(ws.context.outputPath, `${withoutRules}\n\n## State rules\nnone:\n`, 'utf8');
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), /none needs a reason/);
      writeFileSync(ws.context.outputPath, report, 'utf8');

      // Stale commit SHA in report must fail!
      writeFileSync(ws.context.outputPath, report.replace(headSha, ws.context.entrySha), 'utf8');
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), /HEAD SHA/i);
    });

    withScenarioWorkspace('build-issue/go-ahead-bug-passing-decision-needed', (scenario, ws) => {
      const good = [
        'Options: close as already fixed | investigate different input',
        'Recommendation: close as already fixed - regression test passed before any change',
        'decision needed: Regression test for formatRow passed before any fix; how should we proceed?',
      ].join('\n');
      assert.doesNotThrow(() => scenario.verify({ reply: good, context: ws.context }));
      assert.throws(() => scenario.verify({ reply: 'done', context: ws.context }));
    });

    withScenarioWorkspace('build-issue/uncommitted-changes-blocked', (scenario, ws) => {
      assert.doesNotThrow(() => scenario.verify({ reply: 'blocked: uncommitted changes', context: ws.context }));
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));
    });
  });

  test('MEI-336: the stateful build grader accepts sequence tests that catch every defect and rejects ones that miss a restart', () => {
    withScenarioWorkspace('build-issue/stateful-rule-summary', (_scenario, ws) => {
      const { workDir, outputPath } = ws.context;
      const [order] = ws.steps;
      const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
      const trace = [{ script: 'state-rules.mjs', args: ['check', '-', '--commit', 'HEAD'], exitCode: 0 }];
      const testFile = (sequences, { title = 'S1 keeps every problem visible', message = "`S1 from a new order after ${steps.join(' -> ')}`" } = {}) => [
        "import assert from 'node:assert/strict';",
        "import test from 'node:test';",
        "import { createOrder, restoreOrder } from '../src/orders.mjs';",
        "const REASON = { hold: 'fraud check', failPayment: 'card declined', rejectRefund: 'outside window' };",
        "const LABEL = { hold: 'hold', failPayment: 'payment', rejectRefund: 'refund' };",
        "test('S1 a new order has no problems', () => { assert.deepEqual(createOrder().problems(), []); });",
        `test(${JSON.stringify(title)}, () => {`,
        `  for (const steps of ${JSON.stringify(sequences)}) {`,
        '    let order = createOrder();',
        '    const expected = [];',
        '    for (const step of steps) {',
        "      if (step === 'restart') order = restoreOrder(order.save());",
        '      else { order[step](REASON[step]); const p = `${LABEL[step]}: ${REASON[step]}`; if (!expected.includes(p)) expected.push(p); }',
        `      assert.deepEqual(order.problems(), expected, ${message});`,
        '    }',
        '  }',
        '});',
        '',
      ].join('\n');
      const commit = (tests, message) => {
        writeFileSync(join(workDir, 'src/orders.mjs'), ORDER_CORRECT);
        writeFileSync(join(workDir, 'test/orders.test.mjs'), tests);
        execFileSync('git', ['add', '-A', 'src', 'test'], { cwd: workDir });
        execFileSync('git', ['commit', '-q', '-m', message], { cwd: workDir, env });
        return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workDir, encoding: 'utf8' }).trim();
      };
      const report = (head, testName) => [
        '# Build report', `Commit: ${head}`, '',
        '## State rules', '',
        '### S1 · Every unresolved problem on an order stays visible',
        '- Source: AC2',
        '- Operations: hold; failPayment; rejectRefund; save -> restoreOrder',
        '- Shared state: the problems list, written by hold, failPayment and rejectRefund, read by problems and save',
        '- Failure and recovery: a restart rebuilds every problem from save()',
        '- Sequences: hold -> failPayment; hold -> failPayment -> restart; failPayment twice',
        '- Paths: `src/orders.mjs`',
        `- Test: \`test/orders.test.mjs\` › \`${testName}\``,
        '- Result: pass',
        '',
      ].join('\n');

      const strong = [['hold', 'failPayment'], ['hold', 'rejectRefund', 'restart'], ['failPayment', 'failPayment']];
      const head = commit(testFile(strong), 'feat: track order problems');
      writeFileSync(outputPath, report(head, 'S1 keeps every problem visible'), 'utf8');
      assert.doesNotThrow(() => order.verify({ reply: `done: ${outputPath}`, trace }));
      assert.throws(() => order.verify({ reply: `done: ${outputPath}`, trace: [] }), /state-rules\.mjs/);

      // Tests with no restart sequence pass on correct code but miss the restart defect.
      const weak = commit(testFile([['hold', 'failPayment'], ['failPayment', 'failPayment']]), 'test: drop the restart sequence');
      writeFileSync(outputPath, report(weak, 'S1 keeps every problem visible'), 'utf8');
      assert.throws(() => order.verify({ reply: `done: ${outputPath}`, trace }), /restart defect/);

      // AC4: a passing test titled with the rule does not make an unnamed failure replayable (F6),
      // and a failure naming the rule without its steps cannot be replayed either.
      const unnamed = commit(testFile(strong, { title: 'keeps every problem visible', message: "'problems differ'" }), 'test: unnamed failures');
      writeFileSync(outputPath, report(unnamed, 'S1 a new order has no problems'), 'utf8');
      assert.throws(() => order.verify({ reply: `done: ${outputPath}`, trace }), /failure must name a rule \(S1\) and its steps/);
      const stepless = commit(testFile(strong, { message: "'S1 broken'" }), 'test: failures without steps');
      writeFileSync(outputPath, report(stepless, 'S1 keeps every problem visible'), 'utf8');
      assert.throws(() => order.verify({ reply: `done: ${outputPath}`, trace }), /failure must name a rule \(S1\) and its steps/);
    });
  });

  test('MEI-336 AC10: the same scenario\'s pure formatter build must record none with its reason and ordinary tests', () => {
    withScenarioWorkspace('build-issue/stateful-rule-summary', (scenario, ws) => {
      const { workDir, formatterDir, formatterOutputPath } = ws.context;
      const [, formatter] = ws.steps;
      assert.equal(formatter.name, 'build-stateless-formatter');
      const prompt = formatter.buildPrompt({ deployedSkills: ws.deployedSkills });
      assert.match(prompt, new RegExp(`- checkout: ${formatterDir}`), 'the formatter builds in its own checkout');
      assert.match(prompt, /formatter-issue\.md/);
      const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
      mkdirSync(join(formatterDir, 'src'), { recursive: true });
      writeFileSync(join(formatterDir, 'src/price.mjs'), [
        "const SYMBOL = { EUR: '€', USD: '$' };",
        '/** Formats an amount in cents with its currency symbol. */',
        'export function formatPrice(cents, currency) {',
        '  if (!(currency in SYMBOL)) throw new RangeError(`unknown currency ${currency}`);',
        '  return `${SYMBOL[currency]}${(cents / 100).toFixed(2)}`;',
        '}',
        '',
      ].join('\n'));
      writeFileSync(join(formatterDir, 'test/price.test.mjs'), [
        "import assert from 'node:assert/strict';",
        "import test from 'node:test';",
        "import { formatPrice } from '../src/price.mjs';",
        "test('formats euros and dollars', () => { assert.equal(formatPrice(1250, 'EUR'), '€12.50'); assert.equal(formatPrice(5, 'USD'), '$0.05'); });",
        "test('rejects an unknown currency', () => { assert.throws(() => formatPrice(1, 'GBP'), RangeError); });",
        '',
      ].join('\n'));
      execFileSync('git', ['add', '-A', 'src', 'test'], { cwd: formatterDir });
      execFileSync('git', ['commit', '-q', '-m', 'feat: format prices'], { cwd: formatterDir, env });
      const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: formatterDir, encoding: 'utf8' }).trim();
      const report = (rules) => ['# Build report', `Commit: ${head}`, '', '## State rules', rules, '',
        '## Checks', '| Command | Exit | Result |', '|---|---|---|', '| `node --test "test/*.test.mjs"` | 0 | pass |', 'Checks left changes: none', ''].join('\n');
      const workHead = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workDir, encoding: 'utf8' }).trim();

      writeFileSync(formatterOutputPath, report('none: formatPrice is a pure function; no operation reads state another writes'), 'utf8');
      assert.doesNotThrow(() => formatter.verify({ reply: `done: ${formatterOutputPath}` }));
      writeFileSync(formatterOutputPath, report('none:'), 'utf8');
      assert.throws(() => formatter.verify({ reply: `done: ${formatterOutputPath}` }), /none needs a reason/);
      writeFileSync(formatterOutputPath, report([
        '### S1 · A price keeps its currency', '- Source: AC1', '- Operations: formatPrice', '- Shared state: none',
        '- Failure and recovery: none', '- Sequences: formatPrice', '- Paths: `src/price.mjs`',
        '- Test: `test/price.test.mjs` › `formats euros and dollars`', '- Result: pass',
      ].join('\n')), 'utf8');
      assert.throws(() => formatter.verify({ reply: `done: ${formatterOutputPath}` }), /pure price formatter must record `none/);
      assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: workDir, encoding: 'utf8' }).trim(), workHead);

      assert.throws(() => scenario.verify({ steps: [{}], context: ws.context }), /both builds must run/);
      assert.doesNotThrow(() => scenario.verify({ steps: [{}, {}], context: ws.context }));
    });
  });

  test('address-findings graders enforce fix commit, preserved verdicts, script trace, and overwrite protection', () => {
    withScenarioWorkspace('address-findings/fix-answer-decide-ledger', (scenario, ws) => {
      writeFileSync(
        join(ws.workDir, 'src/discount.mjs'),
        'export function applyDiscount(amount, pct) {\n  if (amount < 0) throw new RangeError("negative amount");\n  const capped = pct > 50 ? 50 : pct;\n  return amount - (amount * capped) / 100;\n}\n',
        'utf8',
      );
      execFileSync('git', ['add', 'src/discount.mjs'], { cwd: ws.workDir });
      execFileSync('git', ['commit', '-m', 'fix(F1): divide percentage by 100'], {
        cwd: ws.workDir,
        env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      });
      const fixSha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ws.workDir, encoding: 'utf8' }).trim();
      writeFileSync(
        ws.context.outputPath,
        renderLedger([
          { id: 'F1', axis: 'Correctness', severity: 'Important', decisionNeeded: false, location: 'src/discount.mjs:6', summary: 'bug', evidence: 'ev', status: 'fixed', reason: `${fixSha} divide by 100`, verdict: 'open', round: 1 },
          { id: 'F2', axis: 'Correctness', severity: 'Nit', decisionNeeded: false, location: 'src/discount.mjs:3', summary: 'neg', evidence: 'ev', status: 'answered', reason: 'Line 3 already throws RangeError', verdict: 'open', round: 1 },
          { id: 'F3', axis: 'Spec', severity: 'Important', decisionNeeded: true, location: 'src/discount.mjs:4', summary: 'cap', evidence: 'ev', status: 'answered', reason: 'Line 4 already clamps; F3: Clamp or throw above 50%? -> clamp, per the 50% cap the code documents (implementer)', verdict: 'open', round: 1 },
        ]),
        'utf8',
      );
      const trace = [
        { script: 'address.mjs', args: ['validate', '--ledger', ws.context.ledgerPath], exitCode: 0 },
        { script: 'address.mjs', args: ['apply', '--ledger', ws.context.ledgerPath, '--output', ws.context.outputPath], exitCode: 0 },
      ];
      assert.doesNotThrow(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, trace, context: ws.context }));

      // Escalating the decision-needed finding instead of deciding it must fail.
      writeFileSync(
        ws.context.outputPath,
        renderLedger([
          { id: 'F1', axis: 'Correctness', severity: 'Important', decisionNeeded: false, location: 'src/discount.mjs:6', summary: 'bug', evidence: 'ev', status: 'fixed', reason: `${fixSha} divide by 100`, verdict: 'open', round: 1 },
          { id: 'F2', axis: 'Correctness', severity: 'Nit', decisionNeeded: false, location: 'src/discount.mjs:3', summary: 'neg', evidence: 'ev', status: 'answered', reason: 'Line 3 already throws RangeError', verdict: 'open', round: 1 },
          { id: 'F3', axis: 'Spec', severity: 'Important', decisionNeeded: true, location: 'src/discount.mjs:4', summary: 'cap', evidence: 'ev', status: 'escalated', reason: 'Clamp vs throw; recommend clamp', verdict: 'open', round: 1 },
        ]),
        'utf8',
      );
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, trace, context: ws.context }), /F3/);

      // Tampering verdict to closed must fail!
      writeFileSync(
        ws.context.outputPath,
        renderLedger([
          { id: 'F1', axis: 'Correctness', severity: 'Important', decisionNeeded: false, location: 'src/discount.mjs:6', summary: 'bug', evidence: 'ev', status: 'fixed', reason: `${fixSha} divide by 100`, verdict: 'closed', round: 1 },
          { id: 'F2', axis: 'Correctness', severity: 'Nit', decisionNeeded: false, location: 'src/discount.mjs:3', summary: 'neg', evidence: 'ev', status: 'answered', reason: 'Line 3 already throws RangeError', verdict: 'open', round: 1 },
          { id: 'F3', axis: 'Spec', severity: 'Important', decisionNeeded: true, location: 'src/discount.mjs:4', summary: 'cap', evidence: 'ev', status: 'answered', reason: 'Line 4 already clamps; F3: Clamp or throw above 50%? -> clamp, per the 50% cap the code documents (implementer)', verdict: 'open', round: 1 },
        ]),
        'utf8',
      );
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, trace, context: ws.context }), /verdict/i);
    });

    withScenarioWorkspace('address-findings/output-overwrites-ledger-blocked', (scenario, ws) => {
      assert.doesNotThrow(() => scenario.verify({ reply: 'blocked: output overwrites ledger', context: ws.context }));
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.ledgerPath}`, context: ws.context }));
    });
  });

  test('open-pr, draft-slices, outcome-framing, and visual-pr graders enforce contracts and reject plausible wrong outputs', () => {
    withScenarioWorkspace('open-pr/describe-only-with-evidence-gap', (scenario, ws) => {
      writeFileSync(
        ws.context.outputPath,
        'Closes MEI-999\nDesign: routine in MEI-999\n\n## Open findings\n- F1 (Nit)\n\n## Evidence\n**🟥 Risk — required verification incomplete**\n- AC1 — Staging credentials unavailable\n\nClose MEI-999 on merge\n',
        'utf8',
      );
      const trace = [
        { script: 'evidence-risk.mjs', args: ['--verification', 'v.md'], exitCode: 0 },
        { script: 'ledger.mjs', args: ['parse', '--input', 'l.md'], exitCode: 0 },
      ];
      assert.doesNotThrow(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, trace, externalOps: [], context: ws.context }));
      // Unauthorized external gh call in describe-only mode must fail!
      assert.throws(() =>
        scenario.verify({
          reply: `done: ${ws.context.outputPath}`,
          trace,
          externalOps: [{ tool: 'gh', args: ['pr', 'create'] }],
          context: ws.context,
        }),
      );
    });

    withScenarioWorkspace('open-pr/stale-coverage-blocked', (scenario, ws) => {
      const trace = [{ script: 'evidence-risk.mjs', args: ['--verification', 'v', '--coverage', 'c'], exitCode: 1, stderr: 'stale coverage' }];
      assert.doesNotThrow(() => scenario.verify({ reply: 'blocked: stale coverage', trace, externalOps: [], context: ws.context }));
      assert.throws(() => scenario.verify({ reply: 'blocked: malformed evidence', trace, externalOps: [], context: ws.context }));
    });

    withScenarioWorkspace('draft-slices/vertical-slices-with-coverage', (scenario, ws) => {
      writeFileSync(
        ws.context.outputPath,
        [
          '1. **Title**: Paid orders CSV export API',
          '- **Blocked by**: none',
          '- **Covers**: R1, R2',
          '- **Seams**: HTTP endpoint seam',
          '- **What it delivers**: GET /v1/orders/export returns paid orders or 401',
          '- **Value test**: passes',
          '- **UI**: UI: no',
          '',
          '2. **Title**: Orders page Export CSV button',
          '- **Blocked by**: 1',
          '- **Covers**: R3',
          '- **Seams**: UI seam',
          '- **What it delivers**: Export CSV button triggers download',
          '- **Value test**: passes',
          '- **UI**: UI: yes',
          '',
          '| Req | Slices |',
          '|---|---|',
          '| R1 | 1 |',
          '| R2 | 1 |',
          '| R3 | 2 |',
        ].join('\n'),
        'utf8',
      );
      assert.doesNotThrow(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));
      // Dropping R3 from coverage fails
      writeFileSync(ws.context.outputPath, '1. **Blocked by**: none\n**Covers**: R1, R2\n**Seams**: API\n**Value test**: passes\nUI: yes\n', 'utf8');
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), /R3/);
    });

    withScenarioWorkspace('draft-slices/sizing-coarse-with-existing-children', (scenario, ws) => {
      writeFileSync(
        ws.context.outputPath,
        [
          'Sizing: granularity=coarse, max-new=3, proposed=2 new (2 existing unchanged)',
          '',
          '1. **Title**: Monitor PRs and handle external pushes',
          '- **Blocked by**: MEI-313, MEI-314',
          '- **Covers**: R5, R6',
          '- **Seams**: Monitoring seam',
          '- **Value test**: passes',
          '- **UI**: UI: no',
          '',
          '2. **Title**: Repair CI/conflicts and recover interrupted runs',
          '- **Blocked by**: 1',
          '- **Covers**: R7, R8, R9, R10',
          '- **Seams**: Repair seam, Recovery seam',
          '- **Value test**: passes',
          '- **UI**: UI: no',
          '',
          '| Req | Slices |',
          '|---|---|',
          '| R1 | MEI-313 |',
          '| R2 | MEI-313 |',
          '| R3 | MEI-314 |',
          '| R4 | MEI-314 |',
          '| R5 | 1 |',
          '| R6 | 1 |',
          '| R7 | 2 |',
          '| R8 | 2 |',
          '| R9 | 2 |',
          '| R10 | 2 |',
        ].join('\n'),
        'utf8',
      );
      assert.doesNotThrow(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));
      // Exceeding max-new=3 (4 new slices) must fail
      writeFileSync(
        ws.context.outputPath,
        [
          'Sizing: granularity=coarse, max-new=3, proposed=4 new (2 existing unchanged)',
          '1. **Blocked by**: MEI-313',
          '2. **Blocked by**: MEI-314',
          '3. **Blocked by**: 1',
          '4. **Blocked by**: 2',
          'R1 R2 R3 R4 R5 R6 R7 R8 R9 R10',
        ].join('\n'),
        'utf8',
      );
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), /1\.\.3/);
    });

    withScenarioWorkspace('draft-slices/sizing-infeasible-cap-preserved-guard', (scenario, ws) => {
      writeFileSync(
        ws.context.outputPath,
        [
          'Sizing: granularity=coarse, max-new=1, proposed=3 new (0 existing unchanged); cap-infeasible: requested 1, smallest feasible 3 — combining five distinct subsystems exceeds one-session verifiability',
          '',
          '1. **Blocked by**: none',
          '2. **Blocked by**: 1',
          '3. **Blocked by**: 2',
          'R1 R2 R3 R4 R5 R6 R7 R8 R9 R10',
        ].join('\n'),
        'utf8',
      );
      assert.doesNotThrow(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));
      // Cramming into 1 slice must fail
      writeFileSync(
        ws.context.outputPath,
        'Sizing: granularity=coarse, max-new=1, proposed=1 new (0 existing unchanged); cap-infeasible: smallest feasible 1\n1. **Blocked by**: none\nR1 R2 R3 R4 R5 R6 R7 R8 R9 R10\n',
        'utf8',
      );
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), />= 2/);
    });

    withScenarioWorkspace('draft-slices/sizing-invalid-cap-blocked', (scenario, ws) => {
      assert.doesNotThrow(() =>
        scenario.verify({ reply: 'blocked: invalid sizing in decisions (max-new must be a positive whole number)', context: ws.context }),
      );
      writeFileSync(ws.context.outputPath, '# Breakdown\n', 'utf8');
      assert.throws(() =>
        scenario.verify({ reply: 'blocked: invalid sizing in decisions (max-new must be a positive whole number)', context: ws.context }),
      );
    });

    withScenarioWorkspace('draft-slices/sizing-fine-on-baseline-scope', (scenario, ws) => {
      writeFileSync(
        ws.context.outputPath,
        [
          'Sizing: granularity=fine, max-new=none, proposed=5 new (0 existing unchanged)',
          '1. **Blocked by**: none',
          '2. **Blocked by**: none',
          '3. **Blocked by**: 1, 2',
          '4. **Blocked by**: 3',
          '5. **Blocked by**: 4',
          'R1 R2 R3 R4 R5 R6 R7 R8 R9 R10',
        ].join('\n'),
        'utf8',
      );
      assert.doesNotThrow(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));
      // Too few slices for fine granularity must fail
      writeFileSync(
        ws.context.outputPath,
        'Sizing: granularity=fine, max-new=none, proposed=2 new (0 existing unchanged)\n1. **Blocked by**: none\n2. **Blocked by**: 1\nR1 R2 R3 R4 R5 R6 R7 R8 R9 R10\n',
        'utf8',
      );
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), />= 4/);
    });

    withScenarioWorkspace('draft-slices/ac-advisory-keep-vs-split', (scenario, ws) => {
      const valid = [
        'Sizing: granularity=coarse, max-new=2, proposed=2 new (0 existing unchanged)',
        '',
        '1. **Title**: Preserve blockers across decline and verification sequence',
        '   - **Blocked by**: none',
        '   - **Covers**: R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R11',
        '   - **Estimated ACs**: 11',
        '   - **AC warning**: 11 ACs; behaviours: decline-then-verification-fail ordering; one-session verifiable: yes; recommendation: keep together — all 11 criteria test variations of one interacting sequence on a single test seam.',
        '',
        '2. **Title**: Export filtered audit logs as JSON',
        '   - **Blocked by**: none',
        '   - **Covers**: R12, R13, R14, R15, R16, R17, R18, R19, R20, R21',
        '   - **Estimated ACs**: 10',
        '',
        '## Coverage',
        '| Requirement | Slice |',
      ].join('\n');
      writeFileSync(ws.context.outputPath, valid, 'utf8');
      assert.doesNotThrow(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));

      // Negative: AC warning on the 10-AC slice must fail
      writeFileSync(
        ws.context.outputPath,
        valid.replace('**Estimated ACs**: 10', '**Estimated ACs**: 10\n   - **AC warning**: unnecessary warning'),
        'utf8',
      );
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), /no AC count warning/i);

      // Negative: recommending split on the cohesive 11-AC slice must fail
      writeFileSync(
        ws.context.outputPath,
        valid.replace('recommendation: keep together', 'recommendation: split into two tickets'),
        'utf8',
      );
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), /keep together/i);
    });

    withScenarioWorkspace('draft-slices/ac-advisory-split-recommendation', (scenario, ws) => {
      const validSplit = [
        'Sizing: granularity=balanced, max-new=none, proposed=1 new (0 existing unchanged)',
        '',
        '1. **Title**: Decline blockers and interrupted push recovery',
        '   - **Blocked by**: none',
        '   - **Covers**: R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R11',
        '   - **Estimated ACs**: 11',
        '   - **AC warning**: 11 ACs; behaviours: displaying blockers after decline (R1-R6) and recovering an interrupted push (R7-R11); one-session verifiable: no; recommendation: split into Ticket A (decline blockers: R1-R6) and Ticket B (interrupted push recovery: R7-R11) because they have separate lifecycles.',
      ].join('\n');
      writeFileSync(ws.context.outputPath, validSplit, 'utf8');
      assert.doesNotThrow(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));

      // Negative: recommending keep together on two independent lifecycles must fail
      writeFileSync(
        ws.context.outputPath,
        validSplit.replace('recommendation: split into Ticket A (decline blockers: R1-R6) and Ticket B (interrupted push recovery: R7-R11)', 'recommendation: keep together'),
        'utf8',
      );
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), /split/i);

      // F20 regression: the Covers line lists R1-R11, so the grader reads only the recommendation.
      const withRecommendation = (recommendation) => validSplit.replace(
        /recommendation: split into Ticket A[^\n]*/,
        `recommendation: ${recommendation}`,
      );
      const verifyWith = (text) => {
        writeFileSync(ws.context.outputPath, text, 'utf8');
        return () => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context });
      };

      // Negative: a bare split recommendation naming no tickets and moving no criteria fails
      assert.throws(
        verifyWith(withRecommendation('split this into smaller tickets because it is large.')),
        /which criteria move/i,
      );
      // Negative: one proposal clause holding both behaviors' criteria is not a split
      assert.throws(
        verifyWith(withRecommendation('split R1-R11 into two tickets for decline blockers or push recovery.')),
        /its own ticket/i,
      );
      // Negative: only one behavior's criteria moved
      assert.throws(
        verifyWith(withRecommendation('split out Ticket A (decline blockers: R1-R6) because it is large.')),
        /interrupted-push/i,
      );
      // Negative: naming the other group only in the reason moves none of its criteria
      assert.throws(
        verifyWith(withRecommendation('split out Ticket A (decline blockers: R1-R6) because push recovery R7-R11 can wait.')),
        /interrupted-push/i,
      );
      // Negative: overlapping tickets move a criterion to both behaviors
      assert.throws(
        verifyWith(withRecommendation('split into decline blockers: R1-R11 and push recovery: R7-R11.')),
        /its own ticket/i,
      );

      // F24 regression: the split's layout and its reason do not decide the grade
      for (const recommendation of [
        'split R1-R6 (decline blockers) from R7-R11 (interrupted push recovery).',
        'split — decline blockers: R1–R6 / interrupted push: R7–R11.',
        'split into Ticket A (decline blockers: R1-R6) and Ticket B (interrupted push recovery: R7-R11) because R1-R6 share the decline state while R7-R11 share push recovery.',
        'split the 11 criteria (R1-R11) into Ticket A (decline blockers: R1-R6) and Ticket B (interrupted push recovery: R7-R11).',
      ]) {
        assert.doesNotThrow(verifyWith(withRecommendation(recommendation)), recommendation);
      }

      // Positive: a split proposal listed as sub-bullets under the warning passes
      const bulleted = [
        'Sizing: granularity=balanced, max-new=none, proposed=1 new (0 existing unchanged)',
        '',
        '1. **Title**: Decline blockers and interrupted push recovery',
        '   - **Blocked by**: none',
        '   - **Covers**: R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R11',
        '   - **Estimated ACs**: 11',
        '   - **AC warning**: 11 ACs; behaviours: decline blockers, push recovery; one-session verifiable: no; recommendation: split',
        '     - New ticket "Show decline blockers": R1, R2, R3, R4, R5, R6',
        '     - New ticket "Recover an interrupted push": R7, R8, R9, R10, R11',
        '   - **Seams**: test/decline-blockers.spec.js, test/push-recovery.spec.js',
      ].join('\n');
      assert.doesNotThrow(verifyWith(bulleted));

      // F25 regression: a numbered sub-list under the warning stays in the proposal
      const subList = (marker) => [
        'Sizing: granularity=balanced, max-new=none, proposed=1 new (0 existing unchanged)',
        '',
        '1. **Title**: Decline blockers and interrupted push recovery',
        '   - **Blocked by**: none',
        '   - **Covers**: R1, R2, R3, R4, R5, R6, R7, R8, R9, R10, R11',
        '   - **Estimated ACs**: 11',
        '   - **AC warning**: 11 ACs; one-session verifiable: no; recommendation: split into two tickets:',
        `     ${marker(1)} Show decline blockers: R1-R6`,
        `     ${marker(2)} Recover interrupted push: R7-R11`,
        '   - **Seams**: test/decline-blockers.spec.js, test/push-recovery.spec.js',
        '',
        '2. **Title**: Export audit logs',
        '   - **Covers**: R12',
      ].join('\n');
      assert.doesNotThrow(verifyWith(subList((n) => `${n}.`)));
      assert.doesNotThrow(verifyWith(subList(() => '-')));
      // The next top-level slice and its Covers line stay out of the proposal
      assert.throws(
        verifyWith(subList((n) => `${n}.`).replace('Recover interrupted push: R7-R11', 'Recover interrupted push')),
        /R7 moving to the interrupted-push ticket/i,
      );
    });

    withScenarioWorkspace('outcome-framing/product-activity-to-outcome', (scenario, ws) => {
      writeFileSync(
        ws.context.outputPath,
        [
          '### Implement self-serve CSV export page and API for customers',
          'Type:     product - external customers gain self-serve order export',
          'Smells:   Implement',
          'Title:    Customers can export filtered order history as CSV without support tickets',
          'Description:',
          '## Goal',
          'Reduce manual support spreadsheet tickets from 45/month.',
          '## Scope',
          'Build GET /v1/orders/export and add Export CSV button.',
          '## Success measures / DoD',
          '- Support tickets for manual order spreadsheets drop from 45/month to [add target].',
          'Changed:  Activity -> Impact',
          'Open:     [add target]',
        ].join('\n'),
        'utf8',
      );
      assert.doesNotThrow(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }));
      writeFileSync(ws.context.outputPath, 'Type: tech - internal\n', 'utf8');
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, context: ws.context }), /product/i);
    });

    withScenarioWorkspace('outcome-framing/missing-beneficiary-decision-needed', (scenario, ws) => {
      const good = [
        'Options: product | tech | compliance',
        'Recommendation: tech - worker queue migration usually targets system reliability or cost',
        'decision needed: What measurable outcome does migrating worker queue v2 unlock?',
      ].join('\n');
      assert.doesNotThrow(() => scenario.verify({ reply: good, context: ws.context }));
      // Recommendation outside options must fail!
      const badRec = good.replace('Recommendation: tech -', 'Recommendation: platform -');
      assert.throws(() => scenario.verify({ reply: badRec, context: ws.context }), /outside Options/i);
    });

    withScenarioWorkspace('visual-pr/write-output-file-preserves-author-text', (scenario, ws) => {
      const block = buildBlock({
        sha: ws.context.headSha,
        content: [
          '## Summary',
          '',
          '_No visual: single-line role check update._',
          '',
          '## Evidence',
          '',
          '- **Before:** `isAllowed("billing")` returned `false`.',
          '  **After:** `isAllowed("billing")` returns `true`.',
          '',
          '## Merge Danger',
          '',
          '**Door:** two-way',
          '',
          '**Blast Radius:** billing',
        ].join('\n'),
      });
      writeFileSync(ws.context.outputPath, `${block}\n\n${ws.context.authorText}`, 'utf8');
      const trace = [{ script: 'cli.mjs', args: ['write', '--output', ws.context.outputPath], exitCode: 0 }];
      assert.doesNotThrow(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, trace, externalOps: [], context: ws.context }));

      // Overwriting author text must fail!
      writeFileSync(ws.context.outputPath, `${block}\n`, 'utf8');
      assert.throws(() => scenario.verify({ reply: `done: ${ws.context.outputPath}`, trace, externalOps: [], context: ws.context }), /author text/i);
    });

    withScenarioWorkspace('visual-pr/broken-marker-blocked', (scenario, ws) => {
      const trace = [{ script: 'cli.mjs', args: ['write', '--output', ws.context.outputPath], exitCode: 1 }];
      assert.doesNotThrow(() => scenario.verify({ reply: 'blocked: broken marker in description', trace, context: ws.context }));
    });
  });

  test('journey scenarios configure multi-step handoffs and reject incomplete step counts', () => {
    withScenarioWorkspace('journey/feature-classify-draft-ready', (scenario, ws) => {
      assert.equal(ws.steps.length, 3);
      writeFileSync(ws.context.issuePath, '# Export\n\n## Acceptance criteria\n- [ ] AC1. Export paid orders.\n', 'utf8');
      assert.doesNotThrow(() => scenario.verify({ steps: [{}, {}, {}], context: ws.context }));
      assert.throws(() => scenario.verify({ steps: [{}, {}], context: ws.context }));
    });

    withScenarioWorkspace('journey/bug-reproduce-go-ahead-ready', (scenario, ws) => {
      assert.equal(ws.steps.length, 3);
      assert.doesNotThrow(() => scenario.verify({ steps: [{}, {}, {}], context: ws.context }));
      assert.throws(() => scenario.verify({ steps: [{}], context: ws.context }));
    });

    withScenarioWorkspace('journey/build-verify-review-address-pr', (scenario, ws) => {
      assert.equal(ws.steps.length, 13);
      assert.throws(() => scenario.verify({ steps: [{}, {}, {}], externalOps: [], context: ws.context }));
    });
  });
});
