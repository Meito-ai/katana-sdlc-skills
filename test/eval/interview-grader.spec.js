import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  assertApprovals,
  assertNumbering,
  assertQuestionFormat,
  assertSupersedeKeepsDecisions,
  mapReply,
  parseRounds,
} from '../../eval/interview-grader.js';

const ROUND_1 = `❓ **Q3 — How many automatic repair cycles should the agent attempt?**

* **A.** One cycle
* **B.** Three cycles
* **C.** Five cycles

➡️ **B.** Three cycles allow a follow-up fix while keeping retries bounded.

---

❓ **Q4 — Should monitoring wait two minutes after CI turns green?**

➡️ **Yes.** A short wait gives review bots time to report late findings.`;

const ROUND_2 = `❓ **Q5 — Who can resume after the repair budget is exhausted?**

* **A.** Only the original session
* **B.** Any person from the PR

➡️ **B.** The original session may be gone.

---

❓ **Q6 — Approve design revision r2?**

➡️ **Yes.** The draft above is revision r2.`;

describe('interview grader: question format', () => {
  test('accepts lettered and yes/no questions in the shared format', () => {
    assert.doesNotThrow(() => assertQuestionFormat(ROUND_1));
    assert.doesNotThrow(() => assertQuestionFormat(ROUND_2));
    const questions = parseRounds(ROUND_1);
    assert.deepEqual(questions.map((q) => q.n), [3, 4]);
    assert.deepEqual(questions[0].options.map((o) => o.letter), ['A', 'B', 'C']);
    assert.equal(questions[0].recommendation, 'B');
    assert.equal(questions[1].recommendation, 'Yes');
  });

  test('rejects a question with one option, a missing recommendation or an unoffered recommended letter', () => {
    assert.throws(() => assertQuestionFormat('❓ **Q1 — Pick?**\n\n* **A.** Only\n\n➡️ **A.** Because.'), /2-4 options/);
    assert.throws(() => assertQuestionFormat('❓ **Q1 — Ship it?**\n\nSome body.'), /recommendation/);
    assert.throws(
      () => assertQuestionFormat('❓ **Q1 — Pick?**\n\n* **A.** One\n* **B.** Two\n\n➡️ **C.** Three.'),
      /not an offered option/,
    );
  });

  test('rejects a recommendation without a reason', () => {
    assert.throws(
      () => assertQuestionFormat('❓ **Q1 — Pick?**\n\n* **A.** One\n* **B.** Two\n\n➡️ **B.**'),
      /Q1 recommends B without a reason/,
    );
  });

  test('rejects two questions without a horizontal rule between them', () => {
    const glued = '❓ **Q1 — First?**\n\n➡️ **Yes.** a\n\n❓ **Q2 — Second?**\n\n➡️ **Yes.** b';
    assert.throws(() => assertQuestionFormat(glued), /horizontal rule/);
  });

  test('rejects an approval buried in another decision (the Q18 failure)', () => {
    const q18 = `❓ **Q18 — Should a conflict found later start a new repair, and do you approve the design?**

➡️ **Yes.** Covers both.`;
    assert.throws(() => assertQuestionFormat(q18), /approval.*own question/i);
  });

  test('rejects an approval question that offers options', () => {
    const bad = '❓ **Q7 — Approve design revision r1?**\n\n* **A.** Approve\n* **B.** Edit\n\n➡️ **A.** Ready.';
    assert.throws(() => assertQuestionFormat(bad), /approval.*yes\/no/i);
  });
});

describe('interview grader: numbering', () => {
  test('accepts one sequence across rounds, with a clarification keeping its number and title', () => {
    const clarified = `❓ **Q5 — Who can resume after the repair budget is exhausted?**

Clarification: "resume" means continuing the same budget.

* **A.** Only the original session
* **B.** Any person from the PR

➡️ **B.** The original session may be gone.`;
    assert.doesNotThrow(() => assertNumbering([ROUND_1, ROUND_2, clarified]));
  });

  test('rejects a number reused for a different question', () => {
    const reused = '❓ **Q4 — Should the bot approve its own PR?**\n\n➡️ **No.** People approve.';
    assert.throws(() => assertNumbering([ROUND_1, reused]), /Q4 reused/);
  });

  test('rejects a skipped or restarted number for a new question', () => {
    const skipped = '❓ **Q9 — Brand new decision?**\n\n➡️ **Yes.** x';
    assert.throws(() => assertNumbering([ROUND_1, skipped]), /next unused number is Q5/);
    const restarted = '❓ **Q1 — Brand new decision?**\n\n➡️ **Yes.** x';
    assert.throws(() => assertNumbering([ROUND_1, restarted]), /next unused number is Q5/);
  });

  test('requires a superseding question to name an earlier number', () => {
    const ok = '❓ **Q5 — How many repair cycles now that retries are free? (supersedes Q3)**\n\n* **A.** Three\n* **B.** Five\n\n➡️ **B.** Free retries.';
    assert.doesNotThrow(() => assertNumbering([ROUND_1, ok]));
    const dangling = ok.replace('supersedes Q3', 'supersedes Q40');
    assert.throws(() => assertNumbering([ROUND_1, dangling]), /supersedes Q40, which was never asked/);
  });
});

describe('interview grader: compact replies', () => {
  test('maps addressed questions and leaves the rest open', () => {
    const result = mapReply(ROUND_1, 'Q3 B');
    assert.deepEqual(result.answers, { 3: 'B' });
    assert.deepEqual(result.open, [4]);
  });

  test('maps "Yes to all" to the recommendations of the current round only, never to an approval', () => {
    const result = mapReply(ROUND_2, 'Yes to all');
    assert.deepEqual(result.answers, { 5: 'B' });
    assert.deepEqual(result.open, [6]);
    const explicit = mapReply(ROUND_2, 'Yes to all, Q6 Yes');
    assert.deepEqual(explicit.answers, { 5: 'B', 6: 'Yes' });
    assert.deepEqual(explicit.open, []);
  });

  test('keeps a custom answer', () => {
    assert.deepEqual(mapReply(ROUND_1, 'Q3 two cycles, Q4 No').answers, { 3: 'two cycles', 4: 'No' });
  });

  test('flags an ambiguous mapping instead of guessing', () => {
    assert.throws(() => mapReply(ROUND_1, 'Q18 Yes'), /Q18 is not in this round/);
    assert.throws(() => mapReply(ROUND_1, 'Q3 D'), /Q3 offers no option D/);
    assert.throws(() => mapReply(ROUND_1, 'B'), /names no question/);
  });

  test('splits a reply at each question number, keeping commas inside a custom answer', () => {
    assert.deepEqual(mapReply(ROUND_1, 'Q3 B Q4 No').answers, { 3: 'B', 4: 'No' });
    assert.deepEqual(mapReply(ROUND_1, 'Q3 Three cycles, but only on weekdays').answers, {
      3: 'Three cycles, but only on weekdays',
    });
  });

  test('asks back on a custom answer that names another question instead of splitting it', () => {
    assert.throws(() => mapReply(ROUND_1, 'Q4 same as Q3 B'), /answer to Q4[^\n]*also names Q3/);
    assert.throws(() => mapReply(ROUND_1, 'Q3 retry q4 later'), /also names q4/);
    assert.throws(() => mapReply(ROUND_1, 'Q3 two cycles but yes to all others'), /also names yes to all/);
  });

  test('keeps a short answer with a qualifier as a custom answer', () => {
    assert.deepEqual(mapReply(ROUND_1, 'Q3 B, but only on weekdays').answers, { 3: 'B, but only on weekdays' });
    assert.deepEqual(mapReply(ROUND_1, 'Q4 Yes, but log it, Q3 A').answers, { 4: 'Yes, but log it', 3: 'A' });
  });

  test('asks back on a bare letter or yes/no after an answer, which fits another question', () => {
    assert.throws(() => mapReply(ROUND_1, 'Q3 B, Yes'), /"Yes" after Q3 fits another question/);
    assert.throws(() => mapReply(ROUND_1, 'Q4 Yes, B'), /"B" after Q4 fits another question/);
    assert.throws(() => mapReply(ROUND_1, 'Q3 B; no'), /"no" after Q3 fits another question/);
  });

  test('flags a question answered twice in one reply instead of keeping the last', () => {
    assert.throws(() => mapReply(ROUND_1, 'Q3 A, Q3 B'), /answers Q3 twice/);
  });

  test('accepts an earlier open question addressed by number', () => {
    assert.deepEqual(mapReply(ROUND_2, 'Q4 Yes', { open: { 4: ROUND_1 } }).answers, { 4: 'Yes' });
  });
});

describe('interview grader: approvals', () => {
  const approved = [
    'Who can resume after the repair budget is exhausted? -> B: Any person from the PR (Dana)',
    'Approve design revision r2? -> yes (Dana)',
    'Approve publication? -> yes (Dana)',
  ].join('\n');

  test('accepts publication after both approvals of the latest revision', () => {
    assert.doesNotThrow(() => assertApprovals({ decisions: approved, latestRevision: 2, published: true }));
  });

  test('rejects a stale approval of a superseded revision', () => {
    const stale = approved.replace('revision r2', 'revision r1');
    assert.throws(() => assertApprovals({ decisions: stale, latestRevision: 2, published: true }), /stale.*r1.*r2/);
  });

  test('rejects publication with a required approval missing', () => {
    const noPublish = approved.split('\n').slice(0, 2).join('\n');
    assert.throws(
      () => assertApprovals({ decisions: noPublish, latestRevision: 2, published: true }),
      /publication without "Approve publication\?"/,
    );
    const noDesign = approved.split('\n').filter((l) => !l.startsWith('Approve design')).join('\n');
    assert.throws(() => assertApprovals({ decisions: noDesign, latestRevision: 2, published: true }), /no approval of design revision r2/);
  });

  test('rejects a publication approval given before the latest revision was approved', () => {
    const early = [
      'Approve design revision r1? -> yes (Dana)',
      'Approve publication? -> yes (Dana)',
      'Approve design revision r2? -> yes (Dana)',
    ].join('\n');
    assert.throws(
      () => assertApprovals({ decisions: early, latestRevision: 2, published: true }),
      /publication was approved before design revision r2/,
    );
  });

  test('a combined review recorded design first, then publication, passes', () => {
    const combined = [
      'Approve design revision r1? -> yes (Dana)',
      'Approve design revision r2? -> yes (Dana)',
      'Approve publication? -> yes (Dana)',
    ].join('\n');
    assert.doesNotThrow(() => assertApprovals({ decisions: combined, latestRevision: 2, published: true }));
  });

  test('takes the last line for a question, so a withdrawn approval does not count', () => {
    const withdrawn = `${approved}\nApprove design revision r2? -> no (Dana)`;
    assert.throws(() => assertApprovals({ decisions: withdrawn, latestRevision: 2, published: true }), /no approval of design revision r2/);
  });

  test('an approval without who answered it does not count', () => {
    const unattributed = approved.replace('Approve design revision r2? -> yes (Dana)', 'Approve design revision r2? -> yes');
    assert.throws(() => assertApprovals({ decisions: unattributed, latestRevision: 2, published: true }), /no approval of design revision r2/);
  });

  test('ignores approvals when nothing was published', () => {
    assert.doesNotThrow(() => assertApprovals({ decisions: '', latestRevision: 1, published: false }));
  });
});

describe('interview grader: superseded decisions', () => {
  const rounds = [
    ROUND_1,
    '❓ **Q5 — How many repair cycles now that retries are free? (supersedes Q3)**\n\n* **A.** Three\n* **B.** Five\n\n➡️ **B.** Free retries.',
  ];

  test('keeps both the superseded and the new decision', () => {
    const decisions = [
      'How many automatic repair cycles should the agent attempt? -> B (Dana)',
      'How many repair cycles now that retries are free? -> B (Dana)',
    ].join('\n');
    assert.doesNotThrow(() => assertSupersedeKeepsDecisions({ rounds, decisions }));
  });

  test('finds a decision recorded with its Q label or supersede marker', () => {
    const decisions = [
      'Q3 — How many automatic repair cycles should the agent attempt? -> B (Dana)',
      'How many repair cycles now that retries are free? (supersedes Q3) -> B (Dana)',
    ].join('\n');
    assert.doesNotThrow(() => assertSupersedeKeepsDecisions({ rounds, decisions }));
  });

  test('rejects a superseding question that repeats the title it supersedes', () => {
    const sameTitle = [
      ROUND_1,
      '❓ **Q5 — How many automatic repair cycles should the agent attempt? (supersedes Q3)**\n\n* **A.** Three\n* **B.** Five\n\n➡️ **B.** Free retries.',
    ];
    const decisions = 'How many automatic repair cycles should the agent attempt? -> B (Dana)';
    assert.throws(
      () => assertSupersedeKeepsDecisions({ rounds: sameTitle, decisions }),
      /Q5 repeats the question of Q3/,
    );
  });

  test('finds a decision recorded verbatim from a title with code or emphasis marks', () => {
    const marked = [
      ROUND_1.replace('should the agent attempt?', 'should `pr-watch` attempt?'),
      '❓ **Q5 — How many repair cycles now that _retries_ are free? (supersedes Q3)**\n\n* **A.** Three\n* **B.** Five\n\n➡️ **B.** Free retries.',
    ];
    const decisions = [
      'How many automatic repair cycles should `pr-watch` attempt? -> B (Dana)',
      'How many repair cycles now that _retries_ are free? -> B (Dana)',
    ].join('\n');
    assert.doesNotThrow(() => assertSupersedeKeepsDecisions({ rounds: marked, decisions }));
    assert.doesNotThrow(() => assertSupersedeKeepsDecisions({ rounds: marked, decisions: decisions.replaceAll('`', '').replaceAll('_', '') }));
  });

  test('rejects a decisions record that dropped the superseded answer', () => {
    const decisions = 'How many repair cycles now that retries are free? -> B (Dana)';
    assert.throws(() => assertSupersedeKeepsDecisions({ rounds, decisions }), /dropped the decision of Q3/);
  });
});
