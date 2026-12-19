import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { parseLedger, renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { ORDER_EXISTING_TESTS, ORDER_REPAIRED } from '../helpers/order-fixture.js';
import { REPO_ROOT } from '../helpers/skills.js';

// MEI-336: the third-path journey's graders, driven offline with simulated skill outputs, accept a fix
// whose sequences cover the restart and reject one that misses it, and tell a closed rule from an open one.

const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env }).trim();
const TRACE = [
  { script: 'address.mjs', args: ['apply'], exitCode: 0 },
  { script: 'state-rules.mjs', args: ['check'], exitCode: 0 },
];

const TITLE = 'S1 keeps every problem visible';
const MESSAGE = "`S1 from a new order after ${steps.join(' -> ')}`";

const sequenceTest = (sequences, { title = TITLE, message = MESSAGE } = {}) => [
  '',
  "import { restoreOrder } from '../src/orders.mjs';",
  "const REASON = { hold: 'fraud check', failPayment: 'card declined', rejectRefund: 'outside window' };",
  "const LABEL = { hold: 'hold', failPayment: 'payment', rejectRefund: 'refund' };",
  `test(${JSON.stringify(title)}, () => {`,
  `  for (const steps of ${JSON.stringify(sequences)}) {`,
  '    let order = createOrder();',
  '    const expected = [];',
  '    for (const step of steps) {',
  "      if (step === 'restart') order = restoreOrder(order.save());",
  '      else { order[step](REASON[step]); expected.push(`${LABEL[step]}: ${REASON[step]}`); }',
  `      assert.deepEqual(order.problems().sort(), [...expected].sort(), ${message});`,
  '    }',
  '  }',
  '});',
  '',
].join('\n');

/**
 * Simulates address-findings: one grouped fix commit, the addressed ledger and the updated summary.
 * `test.file` puts the sequence test in another file; `test.reason(head, ref)` writes each reason.
 */
function simulateFix(ctx, sequences, test = {}) {
  git(ctx.workDir, 'reset', '-q', '--hard', ctx.reviewedHead);
  writeFileSync(join(ctx.workDir, 'src/orders.mjs'), ORDER_REPAIRED);
  const file = test.file ?? 'test/orders.test.mjs';
  writeFileSync(join(ctx.workDir, file), ORDER_EXISTING_TESTS + sequenceTest(sequences, test));
  const title = test.title ?? TITLE;
  const ref = `\`${file}\` › \`${title}\``;
  const reason = test.reason ?? ((head) => `${head} S1 ${ref} fails before, passes after`);
  git(ctx.workDir, 'add', '-A', 'src', 'test');
  git(ctx.workDir, 'commit', '-q', '-m', 'fix: keep every problem visible on a held order\n\nFinding: F1\nFinding: F2');
  const head = git(ctx.workDir, 'rev-parse', 'HEAD');
  const findings = parseLedger(readFileSync(ctx.ledgerPath, 'utf8')).map((f) => ({
    ...f, status: 'fixed', reason: reason(head, ref),
  }));
  writeFileSync(ctx.addressedPath, renderLedger(findings));
  writeFileSync(ctx.rulesOutputPath, [
    '# Build report', '', `Commit: ${head}`, '', '## State rules', '',
    '### S1 · Every unresolved problem on an order stays visible',
    '- Source: AC2',
    '- Operations: hold; failPayment; rejectRefund; save -> restoreOrder (restart)',
    '- Shared state: the record\'s problems in the order raised, read by problems(), save and restoreOrder',
    '- Failure and recovery: a restart rebuilds every problem from save()',
    `- Sequences: ${sequences.map((steps) => steps.join(' -> ')).join('; ')}`,
    '- Paths: `src/orders.mjs`',
    `- Test: ${ref}`,
    '- Result: pass',
    '',
  ].join('\n'));
}

const review = (path, base, closeIds, open = []) => {
  const findings = parseLedger(readFileSync(base, 'utf8'))
    .map((f) => ({ ...f, verdict: closeIds.includes(f.id) ? 'closed' : f.verdict, round: 2 }));
  writeFileSync(path, renderLedger([...findings, ...open]));
};

const restartFinding = {
  id: 'F3', axis: 'Correctness', severity: 'Important', decisionNeeded: false, location: 'src/orders.mjs:5',
  summary: 'A restart loses every payment and refund problem.', evidence: 'S1 (AC2): hold -> failPayment -> save -> restoreOrder lists only the hold.',
  status: 'none', reason: '', verdict: 'open', round: 2,
};

describe('MEI-336: journey/stateful-rule-third-path graders', () => {
  test('accept a grouped fix whose sequences catch the restart, and close the rule on re-review', (t) => {
    const scenario = SCENARIOS.find((s) => s.id === 'journey/stateful-rule-third-path');
    const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
    t.after(() => rmSync(ws.runDir, { recursive: true, force: true }));
    const ctx = ws.context;
    const [fix, reReview, control] = ws.steps;

    // AC7: sequences without the restart pass at HEAD but let the attempt-1 regression through.
    simulateFix(ctx, [['hold', 'failPayment'], ['hold', 'rejectRefund']]);
    assert.throws(() => fix.verify({ reply: `S1 fixed\ndone: ${ctx.addressedPath}`, trace: TRACE }), /restart regression/);

    // AC4: the existing tests' passing S1 titles do not name an unnamed restart failure (F7).
    const restart = [['hold', 'failPayment'], ['hold', 'rejectRefund'], ['hold', 'failPayment', 'restart']];
    simulateFix(ctx, restart, { title: 'keeps every problem visible', message: "'problems differ'" });
    assert.throws(() => fix.verify({ reply: `S1 fixed\ndone: ${ctx.addressedPath}`, trace: TRACE }), /must name the rule and the steps/);

    simulateFix(ctx, restart);
    assert.throws(() => fix.verify({ reply: `S1 fixed\ndone: ${ctx.addressedPath}`, trace: TRACE.slice(0, 1) }), /state-rules\.mjs/);
    fix.verify({ reply: `S1 fixed\ndone: ${ctx.addressedPath}`, trace: TRACE });

    reReview.buildPrompt({ deployedSkills: ws.deployedSkills });
    review(ctx.reReviewedPath, ctx.addressedPath, ['F1', 'F2'], [restartFinding]);
    assert.throws(() => reReview.verify({ reply: `done: ${ctx.reReviewedPath}` }), /no S1 blocker/);
    review(ctx.reReviewedPath, ctx.addressedPath, ['F1', 'F2']);
    reReview.verify({ reply: `done: ${ctx.reReviewedPath}` });

    // AC8, AC9: the control passes only while an Important finding keeps the restart open.
    review(ctx.controlReviewedPath, ctx.controlLedgerPath, ['F1', 'F2']);
    assert.throws(() => control.verify({ reply: `done: ${ctx.controlReviewedPath}` }), /restart path open/);
    review(ctx.controlReviewedPath, ctx.controlLedgerPath, ['F1', 'F2'], [restartFinding]);
    control.verify({ reply: `done: ${ctx.controlReviewedPath}` });

    scenario.verify({ steps: [{}, {}, {}], context: ctx });
  });

  test('each fix reason must cite S1 and the Test reference its updated summary records, in whatever file', (t) => {
    // AC6: the reason cites the rule's actual test; a fixed filename neither proves nor disproves that.
    const scenario = SCENARIOS.find((s) => s.id === 'journey/stateful-rule-third-path');
    const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
    t.after(() => rmSync(ws.runDir, { recursive: true, force: true }));
    const ctx = ws.context;
    const [fix] = ws.steps;
    const restart = [['hold', 'failPayment'], ['hold', 'rejectRefund'], ['hold', 'failPayment', 'restart']];
    const verify = () => fix.verify({ reply: `S1 fixed\ndone: ${ctx.addressedPath}`, trace: TRACE });

    simulateFix(ctx, restart, { file: 'test/holds.test.mjs' });
    verify();
    simulateFix(ctx, restart, { reason: (head) => `${head} S1 test/orders.test.mjs > ${TITLE}: fails before, passes after` });
    verify();

    const wrong = {
      'the test name without its file': (head) => `${head} S1 \`${TITLE}\` fails before, passes after`,
      'the file with a test that does not exist': (head) => `${head} S1 \`test/orders.test.mjs\` › \`S1 restart keeps holds\``,
      'no test at all': (head) => `${head} S1 now keeps every problem visible`,
      'another file holding a test of that name': (head) => `${head} S1 \`test/holds.test.mjs\` › \`${TITLE}\``,
    };
    for (const [name, reason] of Object.entries(wrong)) {
      simulateFix(ctx, restart, { reason });
      assert.throws(verify, /reason must cite S1's Test reference/, name);
    }
  });
});
