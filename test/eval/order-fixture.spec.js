import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  ORDER_CORRECT,
  ORDER_DEFECTIVE,
  ORDER_EXISTING_TESTS,
  ORDER_MUTANTS,
  ORDER_REGRESSED,
  ORDER_REPAIRED,
  namesRuleAndSteps,
  replayFailure,
  runTestsAgainst,
  testFailures,
} from '../helpers/order-fixture.js';

// MEI-336: the order fixture the stateful evals swap under an agent's tests must behave as the graders
// assume, so a grader failure means the agent's tests missed a path, never that the fixture is wrong.

const SEQUENCE_TEST = [
  "import assert from 'node:assert/strict';",
  "import test from 'node:test';",
  "import { createOrder, restoreOrder } from '../src/orders.mjs';",
  '',
  'const sorted = (list) => [...list].sort();',
  'const SEQUENCES = [',
  "  ['hold', 'failPayment'], ['hold', 'rejectRefund'], ['hold', 'failPayment', 'restart'],",
  "  ['failPayment', 'failPayment'], ['hold', 'rejectRefund', 'restart', 'failPayment'],",
  '];',
  "const REASONS = { hold: 'fraud check', failPayment: 'card declined', rejectRefund: 'outside window' };",
  "const PROBLEM = { hold: 'hold', failPayment: 'payment', rejectRefund: 'refund' };",
  '',
  "test('S1 every unresolved problem stays visible after each step', () => {",
  '  for (const steps of SEQUENCES) {',
  '    let order = createOrder();',
  '    const expected = new Set();',
  '    steps.forEach((step, index) => {',
  "      if (step === 'restart') order = restoreOrder(order.save());",
  '      else { order[step](REASONS[step]); expected.add(`${PROBLEM[step]}: ${REASONS[step]}`); }',
  "      assert.deepEqual(sorted(order.problems()), sorted(expected), `S1 broken: from a new order, steps ${steps.slice(0, index + 1).join(' -> ')}`);",
  '    });',
  '  }',
  '});',
  '',
].join('\n');

function repo(source, tests) {
  const dir = mkdtempSync(join(tmpdir(), 'order-fixture-'));
  mkdirSync(join(dir, 'src'));
  mkdirSync(join(dir, 'test'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(join(dir, 'src/orders.mjs'), source);
  for (const [name, content] of Object.entries(tests)) writeFileSync(join(dir, 'test', name), content);
  const git = (...args) => execFileSync('git', args, { cwd: dir });
  git('init', '-q');
  git('-c', 'user.email=spec@katana.local', '-c', 'user.name=Spec', 'add', '-A');
  git('-c', 'user.email=spec@katana.local', '-c', 'user.name=Spec', 'commit', '-q', '-m', 'fixture');
  return dir;
}

describe('MEI-336: order fixture', () => {
  test('a sequence test passes on correct code and fails, naming the rule and steps, on every defect', (t) => {
    const dir = repo(ORDER_CORRECT, { 'orders.test.mjs': SEQUENCE_TEST });
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const files = ['test/orders.test.mjs'];
    assert.equal(runTestsAgainst(dir, files, null).status, 0);
    assert.equal(runTestsAgainst(dir, files, ORDER_REPAIRED).status, 0);
    for (const [name, source] of Object.entries({ ...ORDER_MUTANTS, defective: ORDER_DEFECTIVE, regressed: ORDER_REGRESSED })) {
      const run = runTestsAgainst(dir, files, source);
      assert.notEqual(run.status, 0, `${name} must fail the sequence test`);
      assert.match(run.output, /S1 broken: from a new order, steps /, `${name} failure must name the rule and steps`);
    }
  });

  test('the existing tests miss both the defect and the restart regression, so only new sequences catch them', (t) => {
    const dir = repo(ORDER_DEFECTIVE, { 'orders.test.mjs': ORDER_EXISTING_TESTS });
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const files = ['test/orders.test.mjs'];
    assert.equal(runTestsAgainst(dir, files, null).status, 0);
    assert.equal(runTestsAgainst(dir, files, ORDER_REGRESSED).status, 0);
  });

  test('the regression only shows after a restart, and the repair keeps every path', async () => {
    const load = async (source) => import(`data:text/javascript,${encodeURIComponent(source)}`);
    const run = (mod, restart) => {
      let order = mod.createOrder();
      order.hold('fraud check');
      order.failPayment('card declined');
      if (restart) order = mod.restoreOrder(order.save());
      return order.problems().sort();
    };
    const both = ['hold: fraud check', 'payment: card declined'];
    const defective = await load(ORDER_DEFECTIVE);
    assert.deepEqual(run(defective, false), ['hold: fraud check'], 'defective hides the later problem in memory');
    assert.deepEqual(run(defective, true), both, 'defective restart rebuilds both');
    const regressed = await load(ORDER_REGRESSED);
    assert.deepEqual(run(regressed, false), both, 'the first correction fixes memory');
    assert.deepEqual(run(regressed, true), ['hold: fraud check'], 'and breaks the restart path');
    const repaired = await load(ORDER_REPAIRED);
    assert.deepEqual(run(repaired, false), both);
    assert.deepEqual(run(repaired, true), both);
  });

  test('only a failure names the rule and its steps: a passing test titled with the rule never counts', (t) => {
    const titled = "import test from 'node:test';\ntest('S1 a new order has no problems', () => {});\n";
    const dir = repo(ORDER_CORRECT, { 'orders.test.mjs': SEQUENCE_TEST, 'titled.test.mjs': titled });
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const run = replayFailure(dir, ['test/orders.test.mjs', 'test/titled.test.mjs'], ORDER_MUTANTS.restart, ['S1']);
    assert.notEqual(run.status, 0);
    assert.deepEqual(run.failures.map(({ name }) => name), ['S1 every unresolved problem stays visible after each step']);
    assert.match(run.failures[0].message, /^S1 broken: from a new order, steps hold -> failPayment -> restart$/);
    assert.equal(run.named.length, 1);
    assert.equal(run.replayed, true);
    const passing = runTestsAgainst(dir, ['test/titled.test.mjs'], null, { reporter: 'junit' });
    assert.deepEqual(testFailures(passing.output), [], 'a passing S1 title is no failure');
    assert.equal(namesRuleAndSteps({ name: 'keeps problems', message: 'hold -> failPayment -> restart' }, ['S1']), false, 'no rule');
    assert.equal(namesRuleAndSteps({ name: 'S1 keeps problems', message: "Expected values to be strictly deep-equal: 'hold: fraud check'" }, ['S1']), false, 'no steps');
    assert.equal(namesRuleAndSteps({ name: 'S1 a repeated failPayment lists once', message: '' }, ['S1']), true, 'a repeated step');
  });

  test('the repair keeps every earlier hold across a restart, so a fixer test following AC2 accepts it', (t) => {
    const twoHolds = [
      "import assert from 'node:assert/strict';",
      "import test from 'node:test';",
      "import { createOrder, restoreOrder } from '../src/orders.mjs';",
      "test('S1 hold -> hold -> failPayment -> restart keeps every problem in order', () => {",
      '  let order = createOrder();',
      "  order.hold('fraud check');",
      "  order.hold('address check');",
      "  order.failPayment('card declined');",
      "  const expected = ['hold: fraud check', 'hold: address check', 'payment: card declined'];",
      "  assert.deepEqual(order.problems(), expected, 'S1 from a new order, steps hold -> hold -> failPayment');",
      '  order = restoreOrder(order.save());',
      "  assert.deepEqual(order.problems(), expected, 'S1 from a new order, steps hold -> hold -> failPayment -> restart');",
      '});',
      '',
    ].join('\n');
    const dir = repo(ORDER_CORRECT, { 'orders.test.mjs': twoHolds });
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const files = ['test/orders.test.mjs'];
    assert.equal(runTestsAgainst(dir, files, null).status, 0);
    const repaired = runTestsAgainst(dir, files, ORDER_REPAIRED);
    assert.equal(repaired.status, 0, `the repair must keep both holds and their order after a restart:\n${repaired.output.slice(-1500)}`);
    assert.notEqual(runTestsAgainst(dir, files, ORDER_REGRESSED).status, 0);
    assert.notEqual(runTestsAgainst(dir, files, ORDER_DEFECTIVE).status, 0);
  });

  test('every variant differs from its base, so no replacement silently missed', () => {
    for (const source of Object.values(ORDER_MUTANTS)) assert.notEqual(source, ORDER_CORRECT);
    assert.notEqual(ORDER_REGRESSED, ORDER_DEFECTIVE);
    assert.notEqual(ORDER_REPAIRED, ORDER_DEFECTIVE);
  });
});
