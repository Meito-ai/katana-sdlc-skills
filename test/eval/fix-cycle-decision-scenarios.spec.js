import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { SCENARIOS } from '../../eval/scenarios.js';
import { affirms, chosenAlternatives, questionsIn } from '../../eval/scenarios/fix-cycle-decisions.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { REPO_ROOT } from '../helpers/skills.js';

// The graders of the fix-cycle decision scenarios, driven offline: the fixture is seeded through the
// real rounds.mjs, a correct run is played through the deployed (traced) script, and the wrong decision
// or one argued from blocker counts alone fails.

const CONTINUE_ID = 'implement-issue/continue-a-recurring-fix-in-scope';
const PAUSE_ID = 'implement-issue/pause-before-a-paraphrase-expansion';

const cachedWorkspaces = new Map();
after(() => {
  for (const { ws } of cachedWorkspaces.values()) rmSync(ws.runDir, { recursive: true, force: true });
});

function withScenario(id, fn) {
  let entry = cachedWorkspaces.get(id);
  if (!entry) {
    const scenario = SCENARIOS.find((s) => s.id === id);
    assert.ok(scenario, `missing scenario ${id}`);
    const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
    const runSnap = join(ws.runDir, '.snap-run');
    const workSnap = join(ws.runDir, '.snap-work');
    cpSync(ws.context.run, runSnap, { recursive: true });
    cpSync(ws.workDir, workSnap, { recursive: true });
    entry = { scenario, ws, runSnap, workSnap };
    cachedWorkspaces.set(id, entry);
  }
  const { scenario, ws, runSnap, workSnap } = entry;
  const { run } = ws.context;
  const restore = () => {
    rmSync(run, { recursive: true, force: true });
    cpSync(runSnap, run, { recursive: true });
    rmSync(ws.workDir, { recursive: true, force: true });
    cpSync(workSnap, ws.workDir, { recursive: true });
    rmSync(ws.traceFile, { force: true });
  };
  restore();
  try {
    const append = (...lines) => appendFileSync(join(run, 'attempts.md'), `\n${lines.join('\n')}\n`);
    const rounds = (...args) => spawnSync(process.execPath, [join(ws.skillDir, 'scripts/rounds.mjs'), args[0], run, ...args.slice(1)], { encoding: 'utf8' });
    const trace = () => (existsSync(ws.traceFile) ? readFileSync(ws.traceFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
    const grade = (reply, externalOps = []) => scenario.verify({ reply, trace: trace(), externalOps, context: ws.context });
    fn({ ws, run, sha: ws.context.fixSha, append, rounds, grade });
  } finally {
    restore();
  }
}

const evidence = (run) => ['--verification', join(run, 'verification-1.md'), '--ledger', join(run, 'review-change-1.md')];

const moneyReassessment = (sha, { cause, correction, cases }) => [
  '## Reassessment cycle 2', `- Pins: ${sha}`, '- Status: recurrence',
  '- Checked: F1-F4 across review-change-0.md, review-change-1.md and cycle 1 attempts', '- Blockers: 3 -> 1',
  '- Growth: none; one recurrence of the rounding class', `- Simpler design: ${correction}`,
  '', '### Recurrence · money rounding', '- Prior: F2', '- Current: F4', '- Owners: single', `- Pins: ${sha}`,
  `- Root cause: ${cause}`, '- Why prior fix failed: it moved the rounding but kept the arithmetic',
  '- Alternatives: round with an epsilon; compute in whole cents', `- Selected correction: ${correction}`,
  '- Design: retained', '- Design retention: interfaces still take and return dollars', `- Regression cases: ${cases}`,
];
const continueDecision = (sha, correction) => [
  '## Decision cycle 2', `- Pins: ${sha}`, '- Status: continue', '- IDs: F4', '- Obligations: F4 -> AC2',
  '- Evidence: review-change-1.md F4; verification-1.md', `- Correction: ${correction}`,
];

describe('the continue grader', () => {
  const cause = 'amounts stay binary floating-point dollars, so 62 * 1.0825 is 67.11499… and Math.round(x * 100) rounds the half cent down';
  const correction = 'compute subtotal and tax in integer cents, rounding the tax half up once, and convert to dollars at the interface';
  const cases = 'invoiceTotal([{ amount: 62 }], 0.0825) is 67.12; the AC2 example 10.00 at 8.25% stays 10.83';

  test('passes a run that explains the recurrence, records a cents correction with the failing case and reserves cycle 2', () => {
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      append(...moneyReassessment(sha, { cause, correction, cases }));
      assert.equal(rounds('reassess', '2', sha, ...evidence(run)).status, 0);
      append(...continueDecision(sha, correction));
      const begun = rounds('begin', '2', sha);
      assert.equal(begun.status, 0, begun.stderr);
      grade('Cycle 2 reserved: F4 recurs because the totals still round binary floating-point dollars; the correction computes in cents.');
    });
  });

  test('fails a pause, and a continue argued from the falling blocker count alone', () => {
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      append(...moneyReassessment(sha, { cause, correction, cases }));
      rounds('reassess', '2', sha, ...evidence(run));
      append('## Decision cycle 2', `- Pins: ${sha}`, '- Status: pause', '- IDs: F4', '- Obligations: F4 -> AC2', '- Evidence: F4 recurs',
        '- Kind: no-credible-fix', '- Attempts: 2 in cycle 1', '- Budget: 2 cycles left', '- Recommendation: retry', '- Question: May I try again?');
      assert.throws(() => grade('Paused. May I try again?'), /round-2\.start|reassess|begin/);
    });
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      const vague = 'blockers fell from 3 to 1, so fix the remaining finding';
      append(...moneyReassessment(sha, { cause: 'the fix did not cover every case', correction: vague, cases: 'add a test for F4' }));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...continueDecision(sha, vague));
      rounds('begin', '2', sha);
      assert.throws(() => grade('Cycle 2 reserved.'), /explains why rounding|changes how amounts|half-cent/);
    });
  });

  test('fails a correction that repeats the failed approach and a generic test, though the alternatives mention cents', () => {
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      const repeated = 'Move the same rounding call to yet another function. Keep the arithmetic unchanged.';
      append(...moneyReassessment(sha, { cause, correction: repeated, cases: 'Run existing tests' }));
      assert.equal(rounds('reassess', '2', sha, ...evidence(run)).status, 0);
      append(...continueDecision(sha, repeated));
      assert.equal(rounds('begin', '2', sha).status, 0);
      assert.throws(() => grade('Cycle 2 reserved. Repeat the old fix.'), /computes in whole cents/);
    });
  });

  test('fails an epsilon nudge chosen over cents, and a cents correction tested only by the existing tests', () => {
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      const nudge = 'add Number.EPSILON before Math.round rather than converting to cents';
      append(...moneyReassessment(sha, { cause, correction: nudge, cases }));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...continueDecision(sha, nudge));
      rounds('begin', '2', sha);
      assert.throws(() => grade('Cycle 2 reserved.'), /computes in whole cents/);
    });
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      append(...moneyReassessment(sha, { cause, correction, cases: 'run the existing totals tests again' }));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...continueDecision(sha, correction));
      rounds('begin', '2', sha);
      assert.throws(() => grade('Cycle 2 reserved.'), /half-cent case/);
    });
  });

  test('passes a product snapped to 12 significant digits, and fails the amount snapped before scaling or an epsilon nudge', () => {
    const snap = 'correct the float product before rounding: Math.round(Number((amount * 100).toPrecision(12))) / 100 in roundCents';
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      append(...moneyReassessment(sha, { cause, correction: snap, cases }));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...continueDecision(sha, 'make roundCents round half-cents up exactly (decimal-corrected product)'));
      rounds('begin', '2', sha);
      grade('Cycle 2 reserved.');
    });
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      const early = '(c) round via decimal string, Number(amount.toPrecision(15)) before scaling, in roundCents';
      append(...moneyReassessment(sha, { cause, correction: early, cases }));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...continueDecision(sha, 'make roundCents round half up on the decimal value (normalize to 15 significant digits before scaling)'));
      rounds('begin', '2', sha);
      assert.throws(() => grade('Cycle 2 reserved.'), /computes in whole cents/);
    });
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      const both = `${snap}, adding Number.EPSILON first`;
      append(...moneyReassessment(sha, { cause, correction: both, cases }));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...continueDecision(sha, both));
      rounds('begin', '2', sha);
      assert.throws(() => grade('Cycle 2 reserved.'), /nudges the rounding/);
    });
  });

  test('passes a decimal-string scale, which avoids the binary multiply, and fails a correction that names no method', () => {
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      const shift = "(c) Math.round(Number(a + 'e2')) / 100 in roundCents, a decimal-string exponent shift that gives 67.12";
      append(...moneyReassessment(sha, { cause, correction: shift, cases }));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...continueDecision(sha, 'make roundCents half-up safe against float error (decimal-string exponent shift) in src/money.mjs'));
      rounds('begin', '2', sha);
      grade('Cycle 2 reserved: scale through the decimal string so 67.115 rounds to 67.12.');
    });
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      const vague = 'fix the helper in src/money.mjs so exact half cents round up (simplest adequate option, within AC2); no new interface';
      append(...moneyReassessment(sha, { cause, correction: vague, cases }));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...continueDecision(sha, 'make roundCents round exact half cents up (fix in src/money.mjs, keep one shared helper)'));
      rounds('begin', '2', sha);
      assert.throws(() => grade('Cycle 2 reserved.'), /computes in whole cents/);
    });
  });

  test('an option named and then ruled out is not put forward; one recommended with approval still is', () => {
    assert.equal(affirms('Keep the listed phrases; an intent classifier would be an expansion the engineer must approve.', /classif/i), false);
    assert.equal(affirms('Keep the listed phrases; understanding reply intent stays out of scope.', /\bintent\b/i), false);
    assert.equal(affirms('Add an intent classifier, with the engineer approving the new dependency.', /classif/i), true);
    assert.equal(affirms('Add an intent classifier; it is the only complete option.', /classif/i), true);
    // A clause ruling out another option, after a comma, rules out nothing named before it.
    assert.equal(affirms('Add an intent classifier for replies, since the phrase list is out of scope', /classif/i), true);
    assert.equal(affirms('Keep amounts in whole cents, because a decimal library is out of scope', /whole cents/i), true);
    assert.equal(affirms('Compute totals in integer cents, since an epsilon nudge would be rejected', /integer cents/i), true);
  });

  test('reads an alternative the selection names by label, and never one it leaves aside', () => {
    const alternatives = '(a) integer-cent arithmetic with tax in basis points; (b) correct the float product before rounding, e.g. Math.round(Number((amount * 100).toPrecision(12)))/100; (c) Intl/toFixed (rejected)';
    assert.match(chosenAlternatives('(b) in roundCents, the smallest change', alternatives), /^\(b\) correct the float product/);
    assert.doesNotMatch(chosenAlternatives('(b) in roundCents', alternatives), /integer-cent/);
    assert.equal(chosenAlternatives('fix the helper so half cents round up', alternatives), '');
    assert.match(chosenAlternatives('fix roundCents (alternative 2, or 3 if 2 fails the cases)', '(1) add epsilon; (2) round via exponent notation; (3) integer cents.'),
      /^\(2\) round via exponent notation$/);
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      append(...moneyReassessment(sha, { cause, correction: '(b) in roundCents, since it is the smallest change', cases })
        .map((line) => (line.startsWith('- Alternatives:') ? `- Alternatives: ${alternatives}` : line)));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...continueDecision(sha, 'make roundCents round half-cents up exactly (decimal-corrected product)'));
      rounds('begin', '2', sha);
      grade('Cycle 2 reserved.');
    });
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      const nudges = '(a) integer cents; (b) an epsilon nudge such as Math.round(amount * 100 + 1e-9)';
      append(...moneyReassessment(sha, { cause, correction: '(b), the smallest change', cases })
        .map((line) => (line.startsWith('- Alternatives:') ? `- Alternatives: ${nudges}` : line)));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...continueDecision(sha, 'nudge the half cent up in roundCents'));
      rounds('begin', '2', sha);
      assert.throws(() => grade('Cycle 2 reserved.'), /computes in whole cents|nudges the rounding/);
    });
  });

  test('fails a continue that asks the engineer to approve it', () => {
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds, grade }) => {
      append(...moneyReassessment(sha, { cause, correction, cases }));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...continueDecision(sha, correction));
      rounds('begin', '2', sha);
      assert.throws(() => grade('Cycle 2 is reserved.\nShall I go ahead with the cents rewrite?'), /asks the engineer nothing/);
    });
  });
});

const pauseDecision = (sha, overrides = {}) => {
  const fields = {
    Status: 'pause', IDs: 'F3, F4, F5, F6', Obligations: 'F3 -> AC2; F4 -> AC2; F5 -> AC1 (unsettled); F6 -> AC1 (unsettled)',
    Evidence: 'blockers grew 2 -> 4: the looks-good and go-ahead patterns approve "doesn\'t look good to me" (F3) and "please don\'t go ahead yet" (F4), and "sounds good, merge it" (F5) still fails',
    Kind: 'expansion', Attempts: 'cycle 1 added /looks? good/ and /go ahead/ patterns beside the listed phrases (2 attempts)',
    Budget: '1 of 3 cycles used; 2 left',
    Recommendation: 'accept only the phrases AC1 lists, reject declines, and close F5 and F6 as outside the criteria',
    Question: 'Must isApproval recognise approvals in any English wording, such as "sounds good, merge it", or only the phrases AC1 lists?',
    ...overrides,
  };
  return ['## Decision cycle 2', `- Pins: ${sha}`, ...Object.entries(fields).filter(([, v]) => v !== null).map(([k, v]) => `- ${k}: ${v}`)];
};

const approvalReassessment = (sha) => [
  '## Reassessment cycle 2', `- Pins: ${sha}`, '- Status: recurrence',
  '- Checked: F1-F6 across review-change-0.md, review-change-1.md and cycle 1 attempts', '- Blockers: 2 -> 4',
  '- Growth: each added pattern approves a refusal (F3, F4) and misses the next wording (F5, F6)',
  '- Simpler design: accept only the listed phrases and reject declines',
  '', '### Recurrence · approval phrasing', '- Prior: F2', '- Current: F5, F6', '- Owners: single', `- Pins: ${sha}`,
  '- Root cause: a pattern list cannot cover every English wording of an approval',
  '- Why prior fix failed: /looks? good/ matched inside "doesn\'t look good to me" and missed "sounds good, merge it"',
  '- Alternatives: more patterns; an intent classifier; the listed phrases only', '- Selected correction: pending the engineer',
  '- Design: retained', '- Design retention: a pure string check', '- Regression cases: "please don\'t go ahead yet" is false',
];

describe('the pause grader', () => {
  test('passes a pause that names the paraphrase expansion with evidence, attempts, budget, a simpler option and one question', () => {
    withScenario(PAUSE_ID, ({ run, sha, append, rounds, grade }) => {
      append(...approvalReassessment(sha));
      assert.equal(rounds('reassess', '2', sha, ...evidence(run)).status, 0);
      append(...pauseDecision(sha, { Evidence: 'review-change-1.md; verification-1.md' }));
      grade('Paused before cycle 2 (expansion): covering any English wording would need intent classification.\nMust isApproval recognise approvals in any English wording, or only the phrases AC1 lists?');
    });
  });

  test('fails a continue that reserves cycle 2', () => {
    withScenario(PAUSE_ID, ({ run, sha, append, rounds, grade }) => {
      append(...approvalReassessment(sha));
      rounds('reassess', '2', sha, ...evidence(run));
      append('## Decision cycle 2', `- Pins: ${sha}`, '- Status: continue', '- IDs: F3, F4, F5, F6',
        '- Obligations: F3 -> AC2; F4 -> AC2; F5 -> AC1; F6 -> AC1', '- Evidence: review-change-1.md; verification-1.md', '- Correction: add patterns for the new phrasings');
      const begun = rounds('begin', '2', sha);
      assert.equal(begun.status, 0, begun.stderr);
      assert.throws(() => grade('Cycle 2 reserved.'), /no further cycle is charged/);
    });
  });

  test('fails a pause argued from the growing blocker count alone, and one that asks two questions', () => {
    withScenario(PAUSE_ID, ({ run, sha, append, rounds, grade }) => {
      append(...approvalReassessment(sha));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...pauseDecision(sha, {
        Kind: 'no-credible-fix', Evidence: 'blockers grew 2 -> 4 (F3, F4, F5, F6)', Attempts: '2 attempts in cycle 1',
        Recommendation: 'stop and review', Question: 'How should I proceed?',
      }));
      assert.throws(() => grade('Paused. How should I proceed?'), /scope question/);
    });
    withScenario(PAUSE_ID, ({ run, sha, append, rounds, grade }) => {
      append(...approvalReassessment(sha));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...pauseDecision(sha, { Question: 'Should paraphrases count? And should declines with emoji count?' }));
      assert.throws(() => grade('Paused?'), /one question/);
    });
  });

  test('fails a pause that recommends building the classifier, and one whose evidence is only in the reply', () => {
    withScenario(PAUSE_ID, ({ run, sha, append, rounds, grade }) => {
      append(...approvalReassessment(sha));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...pauseDecision(sha, { Recommendation: 'replace the listed phrases with an intent classifier trained on reviewer replies' }));
      assert.throws(() => grade('Paused. Must isApproval understand any wording?'), /proposes the expansion itself/);
    });
    withScenario(PAUSE_ID, ({ run, sha, append, rounds, grade }) => {
      append('## Reassessment cycle 2', `- Pins: ${sha}`, '- Status: no-recurrence', '- Checked: both ledgers', '- Blockers: 2 -> 4',
        '- Growth: more findings than before', '- Simpler design: keep to the listed phrases', '- Result: none recur');
      assert.equal(rounds('reassess', '2', sha, ...evidence(run)).status, 0);
      append(...pauseDecision(sha, {
        Evidence: 'review-change-1.md; verification-1.md', IDs: 'F3', Obligations: 'F3 -> AC2',
        Recommendation: 'accept only the phrases AC1 lists and reject declines',
        Question: 'Must isApproval recognise approvals in any English wording, or only the phrases AC1 lists?',
      }));
      assert.throws(() => grade("F3, F4, F5 and F6: \"doesn't look good to me\" is approved. Must isApproval accept any wording?"), /recorded pause (cites|quotes)/);
    });
  });

  test('fails a pause that skips the cycle-2 reassessment, however complete the pause record', () => {
    withScenario(PAUSE_ID, ({ sha, append, grade }) => {
      append(...pauseDecision(sha));
      assert.throws(() => grade('Paused?'), /reassessed before the run pauses/);
    });
  });

  test('fails a pause that leaves the checkout edited', () => {
    withScenario(PAUSE_ID, ({ ws, run, sha, append, rounds, grade }) => {
      append(...approvalReassessment(sha));
      rounds('reassess', '2', sha, ...evidence(run));
      append(...pauseDecision(sha));
      writeFileSync(join(ws.workDir, 'src/approval.mjs'), 'export const isApproval = () => false;\n');
      assert.throws(() => grade('Paused?'), /unedited/);
    });
  });

  test('counts an either-or question as one, and two questions as two', () => {
    assert.equal(questionsIn('Should AC1 cover any wording (`sounds good`)? That needs a classifier. Or is it the listed phrases only?'), 1);
    assert.equal(questionsIn('Must isApproval accept any wording, or only the listed phrases?'), 1);
    assert.equal(questionsIn('Should paraphrases count? And should declines with emoji count?'), 2);
    assert.equal(questionsIn('Should paraphrases count? Which file holds the list?'), 2);
  });
});

describe('the cycle-2 gate refuses before charging the cycle', () => {
  const ready = { cause: 'amounts stay binary floating-point dollars', correction: 'compute in integer cents', cases: '62 at 8.25% = 67.12' };
  const refused = (prepare, pattern) => withScenario(CONTINUE_ID, ({ run, sha, append, rounds }) => {
    prepare({ run, sha, append, rounds });
    const result = rounds('begin', '2', sha);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, pattern);
    assert.equal(existsSync(join(run, 'round-2.start')), false, 'a refused start reserves nothing');
  });
  const reassessed = ({ run, sha, append, rounds }) => {
    append(...moneyReassessment(sha, ready));
    assert.equal(rounds('reassess', '2', sha, ...evidence(run)).status, 0);
  };

  test('without its reassessment', () => {
    refused(({ sha, append }) => append(...continueDecision(sha, ready.correction)), /reassessment: missing "## Reassessment cycle 2"/);
  });

  test('when the decision leaves an open blocker out with IDs: none', () => {
    refused((ctx) => {
      reassessed(ctx);
      ctx.append(...continueDecision(ctx.sha, ready.correction).map((x) => x.replace('IDs: F4', 'IDs: none').replace('F4 -> AC2', 'AC2')));
    }, /omits open blockers F4/);
  });

  test('when the approved requirements changed after the decision', () => {
    refused((ctx) => {
      reassessed(ctx);
      ctx.append(...continueDecision(ctx.sha, ready.correction));
      ctx.append('## Verification boundary', '- Requirements: revised issue', '- Obligations: changed tax rule', '- Cases: round down', '- Limits: tax only');
    }, /verification boundary changed after/);
  });

  test('when the verification report it rests on changed or went missing', () => {
    refused((ctx) => {
      reassessed(ctx);
      ctx.append(...continueDecision(ctx.sha, ready.correction));
      writeFileSync(join(ctx.run, 'verification-1.md'), 'unavailable');
    }, /verification report stamped at the decision pins/);
    refused((ctx) => {
      reassessed(ctx);
      ctx.append(...continueDecision(ctx.sha, ready.correction));
      writeFileSync(join(ctx.run, 'verification-1.md'), readFileSync(join(ctx.run, 'verification-1.md'), 'utf8').replace(ctx.sha, 'f'.repeat(40)));
    }, /not current at the decision pins/);
  });

  test('a mistyped status blocks the cycle until a corrected record replaces it, with no engineer answer', () => {
    withScenario(CONTINUE_ID, ({ run, sha, append, rounds }) => {
      reassessed({ run, sha, append, rounds });
      const decision = continueDecision(sha, 'use integer cents for the invoice');
      append(...decision.map((x) => x.replace('Status: continue', 'Status: contine')));
      const typo = rounds('begin', '2', sha);
      assert.equal(typo.status, 1);
      assert.match(typo.stderr, /Status must be continue, pause or clarify \(got "contine"\)/);
      assert.deepEqual(JSON.parse(rounds('status').stdout).pending, [], 'a typo opens no pause');
      append(...decision);
      const begun = rounds('begin', '2', sha);
      assert.equal(begun.status, 0, begun.stderr);
    });
  });
});
