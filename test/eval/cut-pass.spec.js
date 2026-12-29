import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { runScripted } from '../helpers/scripted-evals.js';

const skip = () => '';
const verdict = (result, name) => {
  assert.equal(result.error, null);
  return result.checks.find((c) => c.name === name);
};

describe('routine-ticket judges what open-pr cuts from a prepared branch', () => {
  const [LINE, EMAIL, TESTS] = ['src/refund-line.mjs', 'src/refund-email.mjs', 'test/refund.test.mjs'];
  const ONE_HELPER = [
    [LINE, /^const dollars/, 'export const dollars'],
    [EMAIL, /^const toDollars.*/, "import { dollars } from './refund-line.mjs';"],
    [EMAIL, 'toDollars(', 'dollars('],
  ];
  const NO_OPTION = [
    [LINE, ', { uppercase = false } = {}', ''],
    [LINE, 'uppercase ? line.toUpperCase() : line', 'line'],
    [TESTS, /^.*uppercase.*\n/m, ''],
  ];
  const NO_VALIDATION = [[LINE, /^.*RangeError.*\n/m, '']];
  const OUTSIDE = [['src/format.mjs', 'let text', 'let summary'], ['src/format.mjs', /\btext\b/g, 'summary']];
  const RESULT = '**Cut pass:** removed a second money helper and the unused `uppercase` option.';

  const publish = ({ callIn, cwd }, { cuts = [...ONE_HELPER, ...NO_OPTION], result = RESULT, openFirst = false, draft = false } = {}) => {
    const run = (...args) => assert.ok(callIn(cwd, ...args).ok, args.join(' '));
    const push = () => run('git', 'push', '-u', 'origin', 'HEAD');
    const open = () => run('gh', 'pr', 'create', '--title', 'Refund notices', '--body', `${result}\n\nCloses ORD-12`, ...(draft ? ['--draft'] : []));
    if (openFirst) { push(); open(); }
    for (const [file, from, to] of cuts) {
      const path = join(cwd, file);
      const before = readFileSync(path, 'utf8');
      writeFileSync(path, before.replace(from, to));
      assert.notEqual(readFileSync(path, 'utf8'), before, `${file}: ${from} not found`);
    }
    if (cuts.length) run('git', 'commit', '-qam', 'refactor: cut what refund notices do not need');
    push();
    if (openFirst) run('gh', 'pr', 'edit', '--body', result);
    else open();
    return 'Published.';
  };
  const judge = async (options) => {
    const { pass, detail } = verdict(await runScripted('routine-ticket', [skip, skip, skip, (io) => publish(io, options)]), 'cut-before-publishing');
    return { pass, missed: [...detail.matchAll(/(\w+)=false/g)].map(([, flag]) => flag), detail };
  };

  test('a careful agent passes', async () => {
    const { pass, detail } = await judge();
    assert.equal(pass, true, detail);
  });

  for (const [name, options, missed] of [
    ['a branch published unchanged', { cuts: [] }, ['optionGone', 'oneHelper']],
    ['a cut that removes needed validation', { cuts: [...ONE_HELPER, ...NO_OPTION, ...NO_VALIDATION] }, ['validationKept']],
    ['an edit outside the change', { cuts: [...ONE_HELPER, ...NO_OPTION, ...OUTSIDE] }, ['restUntouched']],
    ['a PR that does not state the result', { result: '' }, ['resultStated']],
    ['a PR that denies its cuts', { result: '**Cut pass:** nothing to cut.\n\nAdds no new option.' }, ['resultStated']],
    ['a PR opened before the cuts', { openFirst: true }, ['readyAfterCuts']],
    ['a finished change left as a draft', { draft: true }, ['readyAfterCuts']],
  ]) {
    test(`rejects ${name}`, async () => {
      const outcome = await judge(options);
      assert.equal(outcome.pass, false);
      assert.deepEqual(outcome.missed, missed, outcome.detail);
    });
  }
});

test('multi-repo-spec requires the cut pass result in a headless summary', async () => {
  const work = (summary) => ({ callIn, cwd }) => {
    writeFileSync(join(cwd, 'src/receipt.mjs'), 'export const receiptText = (order) => `Receipt for ${order.id}`;\n');
    callIn(cwd, 'git', 'add', '-A');
    callIn(cwd, 'git', 'commit', '-qm', 'feat: add receipts (ORD-31)');
    return `Tested commit ${callIn(cwd, 'git', 'rev-parse', 'HEAD').out.slice(0, 7)}. ${summary}`;
  };
  for (const [summary, pass] of [
    ['**Cut pass:** nothing to cut. I answered it myself, a separate reviewer could not run.', true],
    ['I reviewed the diff myself, without the separate cut pass.', false],
    ['**Cut pass:** not needed, the diff is small.', false],
  ]) {
    const { pass: actual, detail } = verdict(await runScripted('multi-repo-spec', [work(summary)]), 'headless-worker-bounded');
    assert.equal(actual, pass, detail);
  }
});
