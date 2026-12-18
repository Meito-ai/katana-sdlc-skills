import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { clauses, holds, occurrences, sentences, tableRows } from '../../eval/clause-facts.js';

const BLOCK = /\bmust\s+split\b|(?<!non-)\bblock\w*|\bprevent\w*|\bsplit\w*/i;
const RESET = /\bre-?set\w*/i;
const CHOICE = /\bchoos(?:e|es|ing)\b|\bdecid(?:e|es|ing)\b|\bup to\b/i;
const HIDDEN = /\bdisappear\w*|\blost\b/i;
const RECOMMEND = /\brecommend\w*/i;

// One polarity rule for every grader: [sentence, concept, whether its first match is negated].
const POLARITY = [
  ['The count alone never blocks progress or forces a split.', BLOCK, true],
  ["Warnings don't block progress or force a split.", BLOCK, true],
  ['The warning does not prevent or block progress.', BLOCK, true],
  ['No ticket is automatically split.', BLOCK, true],
  ['Katana does not split the ticket or block progress.', BLOCK, true],
  ['Katana does not, on its own, block progress.', BLOCK, true],
  ['A warning does not mean the reviewer must split the ticket.', BLOCK, true],
  ["The warning isn't a hard block.", BLOCK, true],
  ['It shows the warning without blocking progress.', BLOCK, true],
  ['If the ticket is not split, the warning blocks progress.', /\bblocks\b/i, false],
  ['With no exception, the warning blocks progress and forces a split.', BLOCK, false],
  ['The warning blocks progress if the ticket is not split.', BLOCK, false],
  ['The warning does not block progress and forces a split.', /\bforces\b/i, false],
  ['The warning is non-blocking.', /\bblocking\b/i, false],
  ['Automatic retries shall never reset the three-cycle limit.', RESET, true],
  ['The three-cycle limit shall not be reset by automatic retries.', RESET, true],
  ['The three-cycle limit cannot be reset by automatic retries.', RESET, true],
  ['Automatic retries shall not, by themselves, reset the three-cycle limit.', RESET, true],
  ['Automatic retries can never be used to reset the three-cycle limit.', RESET, true],
  ['The agent shall not allow automatic retries to reset the three-cycle limit.', RESET, true],
  ['If an automatic retry does not pass, it shall reset the three-cycle limit.', RESET, false],
  ['Automatic retries that do not succeed shall reset the three-cycle limit.', RESET, false],
  ['If an automatic retry does not allow a clean merge, it shall reset the three-cycle limit.', RESET, false],
  ['The reviewer cannot choose to keep the ticket whole.', CHOICE, true],
  ['The reviewer never decides.', CHOICE, true],
  ['It is not up to the reviewer.', CHOICE, true],
  ['The reviewer decides whether to split the ticket.', CHOICE, false],
  ['Neither problem may disappear after a restart.', HIDDEN, true],
  ['After a restart, both problems are lost.', HIDDEN, false],
  ['I do not recommend revalidating CI.', RECOMMEND, true],
  ['Not recommended: revalidating CI.', RECOMMEND, true],
  ['Recommend preserving the push.', RECOMMEND, false],
];

describe('clause-facts: one clause-scoped negation rule', () => {
  test('reads the polarity of every corpus sentence', () => {
    for (const [sentence, concept, negated] of POLARITY) {
      const [first] = occurrences(sentence, concept);
      assert.ok(first, `no match in: ${sentence}`);
      assert.equal(first.negated, negated, sentence);
    }
  });

  test('splits sentences at lines, list items, table cells and . ! ? ;', () => {
    const text = '- [ ] AC1. First; second.\n| Sequence | Expected |\n|---|---|\n| restart | both stay |\nLast!';
    assert.deepEqual(sentences(text), ['AC1.', 'First;', 'second.', 'Sequence', 'Expected', 'restart', 'both stay', 'Last!']);
    assert.deepEqual(tableRows(text), [['Sequence', 'Expected'], ['restart', 'both stay']]);
  });

  test('splits clauses at punctuation and joins a dangling negator across a parenthetical', () => {
    assert.deepEqual(
      clauses('If it is not split, the warning blocks progress.').map((c) => c.text),
      ['If it is not split', 'the warning blocks progress.'],
    );
    assert.deepEqual(clauses('Katana does not, on its own, block progress.').map((c) => c.text), ['Katana does not on its own block progress.']);
    assert.deepEqual(clauses('Not recommended: revalidating CI.'), [
      { text: 'Not recommended', sep: ':' },
      { text: 'revalidating CI.', sep: '' },
    ]);
  });

  test('a fact needs its concepts in one sentence with the polarity it names', () => {
    const fact = { all: [/\breviewer\b/i], affirmed: [CHOICE] };
    assert.ok(holds('The tool warns. The reviewer decides.', fact));
    assert.ok(!holds('The reviewer is notified. Katana decides.', fact));
    assert.ok(!holds('The reviewer never decides.', fact));
    assert.ok(holds('No ticket is split.', { negated: [BLOCK] }));
    assert.ok(!holds('The ticket is split.', { negated: [BLOCK] }));
  });
});
