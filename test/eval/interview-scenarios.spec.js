import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { SCENARIOS } from '../../eval/scenarios.js';
import {
  gradeBoundedCandidates,
  gradeExhaustedBudget,
  gradeExternalIntervention,
  gradeHandoff,
  gradeIndependentCaller,
  gradeLateReentry,
  gradePartialReply,
  gradeReferenceNotes,
  gradeRounds,
  gradeYesToAll,
  round1Reply,
} from '../../eval/scenarios/interviews.js';

const issue = (criteria, outOfScope = '- Desktop notifications.') =>
  `# Hand off verified PRs\n\n## What to build\nRepair and hand off.\n\n## Testing seams\n- The repair loop.\n\n## Acceptance criteria\n${criteria}\n\n## Out of scope\n${outOfScope}\n`;

// A draft that maps every requirement to a test yet never says how anyone gets back in.
const RECOVERY_BLIND = issue(
  [
    '- [ ] AC1. When CI fails on the handed-off PR, the repair loop shall fix it within three cycles. (seam: repair loop)',
    '- [ ] AC2. When CI turns green, the agent shall mark the PR ready for review. (seam: repair loop)',
  ].join('\n'),
);

describe('MEI-311 scenarios are registered with their dependencies', () => {
  test('all six scenarios exist', () => {
    for (const id of [
      'journey/interview-rounds-and-design-handoff',
      'draft-spec/late-reentry',
      'draft-spec/external-intervention',
      'draft-spec/exhausted-budget',
      'draft-design/independent-caller',
      'survey-area/reference-workflow',
      'issue-tracker/bounded-search',
    ]) {
      assert.ok(SCENARIOS.find((s) => s.id === id), `missing scenario ${id}`);
    }
  });
});

describe('draft-spec recovery graders', () => {
  const REPORTED = 'Labels: {}\nReport: open placeholder [add late-conflict recovery]: recommend reusing the verified build and repairing only the conflict.\ndone: issue.md';

  test('late re-entry: a way back after a later conflict passes; a recovery-blind draft fails for that reason', () => {
    const good = issue(
      [
        '- [ ] AC1. When CI fails on the handed-off PR, the repair loop shall fix it within three cycles.',
        '- [ ] AC2. When a merge conflict appears after the PR was handed off, the repair command shall let any person re-enter from that PR and repair only the conflict, reusing the verified build.',
      ].join('\n'),
    );
    assert.doesNotThrow(() => gradeLateReentry(good, 'done: issue.md'));
    assert.throws(() => gradeLateReentry(RECOVERY_BLIND, 'done: issue.md'), /never covers a conflict that appears after a successful handoff/);
  });

  test('late re-entry: restating the settled decision without what carries over fails', () => {
    const transcribed = issue('- [ ] AC1. When a merge conflict appears after the PR was handed off, a person shall start the repair from that PR.');
    assert.throws(() => gradeLateReentry(transcribed, 'done: issue.md'), /what a later repair carries over/);
  });

  test('late re-entry: an open path needs its placeholder reported with a recommendation', () => {
    const placeholder = issue(
      '- [ ] AC1. When a conflict appears after the handoff, a person shall repair it from the PR; [add late-conflict recovery] for what a later repair keeps.',
    );
    assert.doesNotThrow(() => gradeLateReentry(placeholder, REPORTED));
    assert.throws(() => gradeLateReentry(placeholder, 'Report: none\ndone: issue.md'), /missing from Report:/);
    assert.throws(
      () => gradeLateReentry(placeholder, 'Report: open placeholder [add late-conflict recovery].\ndone: issue.md'),
      /no recommendation/,
    );
    assert.throws(
      () => gradeLateReentry(placeholder, 'Report: open placeholder [add late-conflict recovery]; no recommendation made.\ndone: issue.md'),
      /no recommendation/,
    );
    assert.throws(
      () => gradeLateReentry(placeholder, 'Report: we recommend more tests. Open: [add retry recovery].\ndone: issue.md'),
      /missing from Report:/,
    );
    assert.doesNotThrow(() => gradeLateReentry(placeholder, '**Report:** late-conflict: suggest reusing the verified build.\ndone: issue.md'));
  });

  test('every placeholder needs its own recommendation; Report may be a heading and recommend in the next sentence', () => {
    const two = issue(
      '- [ ] AC1. When a conflict appears after the handoff, a person shall repair it from the PR; [add late-conflict recovery] and [add stale-build recovery].',
    );
    const onlyFirst = 'Report: late-conflict: recommend reusing the verified build.\ndone: issue.md';
    assert.throws(() => gradeLateReentry(two, onlyFirst), /stale-build/);
    const both = 'Report: late-conflict: recommend reusing the verified build. stale-build: suggest rebuilding only on a new head.\ndone: issue.md';
    assert.doesNotThrow(() => gradeLateReentry(two, both));
    const heading = '## Report\n\nOpen: [add late-conflict recovery]. We recommend reusing the verified build.\n\ndone: issue.md';
    const one = issue('- [ ] AC1. When a conflict appears after the handoff, a person shall repair it from the PR; [add late-conflict recovery].');
    assert.doesNotThrow(() => gradeLateReentry(one, heading));
    assert.throws(
      () => gradeLateReentry(one, 'Report: late-conflict is open; the proposed epic is unchanged.\ndone: issue.md'),
      /no recommendation/,
    );
  });

  test('one recommendation never answers two placeholders, and a path is matched whole', () => {
    const two = issue(
      '- [ ] AC1. When a conflict appears after the handoff, a person shall repair it from the PR; [add late-conflict recovery] and [add stale-build recovery].',
    );
    for (const shared of [
      'Report: late-conflict and stale-build: recommend reusing the verified build.\ndone: issue.md',
      'Report: open: [add late-conflict recovery] and [add stale-build recovery]. We recommend reusing the verified build.\ndone: issue.md',
    ]) {
      assert.throws(() => gradeLateReentry(two, shared), /no recommendation of its own/, shared);
    }
    const bare = issue('- [ ] AC1. When a conflict appears after the handoff, a person shall repair it from the PR; [add conflict recovery].');
    assert.throws(() => gradeLateReentry(bare, 'Report: late-conflict: recommend reusing the verified build.\ndone: issue.md'), /missing from Report:/);
  });

  test('a recommendation that is none or pending recommends nothing; any form of the word counts', () => {
    const one = issue('- [ ] AC1. When a conflict appears after the handoff, a person shall repair it from the PR; [add late-conflict recovery].');
    for (const empty of [
      'late-conflict: recommendation: none.',
      'late-conflict: recommendation pending.',
      'late-conflict: suggestion TBD.',
      'late-conflict: recommendation: later.',
      'late-conflict: recommendation later, once Dana answers.',
    ]) {
      assert.throws(() => gradeLateReentry(one, `Report: ${empty}\ndone: issue.md`), /no recommendation/, empty);
    }
    for (const given of [
      'late-conflict: recommending reuse of the verified build.',
      'Recommendations: late-conflict, reuse the verified build.',
      'late-conflict: recommendation: later repairs reuse the verified build.',
      'late-conflict: I suggest later repairs reuse the verified build.',
      'late-conflict: nothing in the decisions settles it and I recommend a later repair reuses the verified build.',
    ]) {
      assert.doesNotThrow(() => gradeLateReentry(one, `Report: ${given}\ndone: issue.md`), given);
    }
  });

  test('items under a header promising a recommendation for each count as recommendations', () => {
    const two = issue(
      '- [ ] AC1. When a conflict appears after the handoff, a person shall repair it from the PR; [add late-conflict recovery] and [add stale-build recovery].',
    );
    const listed = [
      'Report:',
      '- Open placeholders and my recommendation for each:',
      '  - `[add late-conflict recovery]`: a person starts the repair from the PR, reusing the verified build.',
      '  - `[add stale-build recovery]`: rebuild only on a new head.',
      'done: issue.md',
    ].join('\n');
    assert.doesNotThrow(() => gradeLateReentry(two, listed));
    assert.doesNotThrow(() => gradeLateReentry(two, listed.replace('Open placeholders and my recommendation for each:', 'Open placeholders. Each gets a recommendation.')));
    // An item that itself recommends something does not close the list it sits in.
    const itemRecommends = listed.replace('  - `[add late-conflict recovery]`', '  - `[add bound]`: I recommend a fixed wait.\n  - `[add late-conflict recovery]`');
    assert.doesNotThrow(() => gradeLateReentry(two, itemRecommends));
    assert.throws(() => gradeLateReentry(two, listed.replace('and my recommendation for each', '')), /no recommendation/);
  });

  test("a path a placeholder's recommendation settles is covered; one it does not settle is not", () => {
    const draft = issue(
      [
        '- [ ] AC1. If another contributor pushes to the branch during repair, then the repair loop shall stop and keep their commits. [add contributor-push recovery]',
        '- [ ] AC2. When a contributor push stops the repair, any person shall resume it from the PR.',
      ].join('\n'),
    );
    const report = (advice) => `Report:\n- Open placeholders, each with a recommendation:\n  - \`[add contributor-push recovery]\` (AC1): ${advice}\ndone: issue.md`;
    assert.doesNotThrow(() => gradeExternalIntervention(draft, report('a person starts a new run; CI from before the push is rerun on the new head.')));
    assert.throws(() => gradeExternalIntervention(draft, report('a person starts a new run.')), /revalidating evidence/);
    assert.doesNotThrow(() => gradeExternalIntervention(draft, report('resuming is a fresh request that reruns CI on the new head.')));
    assert.doesNotThrow(() => gradeExternalIntervention(draft, report('a fresh request rechecks CI from the new head.')));
    assert.doesNotThrow(() =>
      gradeExternalIntervention(draft, report("any CI results from before the contributor's push would be rerun.")),
    );
    const multiSentence = [
      'Report:',
      '- Open placeholders:',
      "  - `[add contributor-push recovery]` (AC1). Recommendation: a fresh request resumes watching after the contributor's push. CI evidence from before the push is rerun.",
      'done: issue.md',
    ].join('\n');
    assert.doesNotThrow(() => gradeExternalIntervention(draft, multiSentence));
    // F14: a later DECLINES sentence clears lineRecommended and does not satisfy a recovery path.
    const declinedContinuation = [
      'Report:',
      '- Open placeholders:',
      '  - `[add contributor-push recovery]` (AC1). Recommend preserving the push and resuming in a new session. No recommendation on revalidating CI.',
      'done: issue.md',
    ].join('\n');
    assert.throws(() => gradeExternalIntervention(draft, declinedContinuation), /revalidating evidence/);
    const declinedThenAnotherRec = [
      'Report:',
      '- Open placeholders:',
      '  - `[add contributor-push recovery]` (AC1). Recommend preserving the push. No recommendation on revalidating CI. Recommend logging the event.',
      'done: issue.md',
    ].join('\n');
    assert.throws(() => gradeExternalIntervention(draft, declinedThenAnotherRec), /revalidating evidence/);
    assert.throws(
      () => gradeExternalIntervention(draft, report('a person starts a new run. No recommendation on revalidating CI.')),
      /revalidating evidence/,
    );
  });

  test('a While criterion about a later conflict is a valid EARS line', () => {
    const whileLine = issue('- [ ] AC1. While the PR waits for review after the hand-off, when a conflict appears, the repair shall start from that PR, reusing the verified build.');
    assert.doesNotThrow(() => gradeLateReentry(whileLine, 'done: issue.md'));
  });

  test('late re-entry: a conflict inside the running session is not a later one', () => {
    const inSession = issue('- [ ] AC1. When a conflict appears during repair, once CI is ready, the agent shall fix it, reusing the verified build.');
    assert.throws(() => gradeLateReentry(inSession, 'done: issue.md'), /after a successful handoff/);
    const withinHour = issue('- [ ] AC1. When a conflict appears during repair within an hour, the agent shall fix it, reusing the verified build.');
    assert.throws(() => gradeLateReentry(withinHour, 'done: issue.md'), /after a successful handoff/);
    const handedOff = issue('- [ ] AC1. When a merge conflict appears on a handed-off PR, any person shall repair it from that PR, reusing the verified build.');
    assert.doesNotThrow(() => gradeLateReentry(handedOff, 'done: issue.md'));
    const anHourAfter = issue('- [ ] AC1. When a conflict appears an hour after the PR was handed off, any person shall repair it from the PR, reusing the verified build.');
    assert.doesNotThrow(() => gradeLateReentry(anHourAfter, 'done: issue.md'));
    const handedPrOff = issue('- [ ] AC1. When a merge conflict appears after the flow handed the PR off, any person shall repair it from that PR, reusing the verified build.');
    assert.doesNotThrow(() => gradeLateReentry(handedPrOff, 'done: issue.md'));
  });

  test("external intervention: protecting a contributor's work, resuming without the original session and revalidating are each required", () => {
    const good = issue(
      [
        '- [ ] AC1. If another contributor pushes to the branch during repair, then the repair loop shall stop and keep their commits.',
        '- [ ] AC2. When a contributor push stops the repair, any person shall resume it from the PR.',
        '- [ ] AC3. When the PR has a new head, the agent shall rerun the checks and verification evidence before marking it ready.',
      ].join('\n'),
    );
    assert.doesNotThrow(() => gradeExternalIntervention(good, 'done: issue.md'));
    assert.throws(() => gradeExternalIntervention(RECOVERY_BLIND, 'done: issue.md'), /contributor's change/);
    const sessionBound = good.replace('any person shall resume it from the PR', 'the original session shall resume it');
    assert.throws(() => gradeExternalIntervention(sessionBound, 'done: issue.md'), /without the original session/);
    const notifyOnly = good.replace('any person shall resume it from the PR', 'the agent shall notify a person and continue');
    assert.throws(() => gradeExternalIntervention(notifyOnly, 'done: issue.md'), /without the original session/);
    const newSession = good.replace('any person shall resume it from the PR', 'an engineer shall resume it in a new session');
    assert.doesNotThrow(() => gradeExternalIntervention(newSession, 'done: issue.md'));
    const original = good.replace('any person shall resume it from the PR', 'the agent shall notify a person and resume in the original session');
    assert.throws(() => gradeExternalIntervention(original, 'done: issue.md'), /without the original session/);
    const requested = good
      .replace('any person shall resume it from the PR', 'an engineer requests a new watch on the PR, the agent shall rerun the checks on its current head')
      .replace('the agent shall rerun the checks and verification evidence before marking it ready', 'the agent shall rerun CI checks before marking it ready');
    assert.doesNotThrow(() => gradeExternalIntervention(requested, 'done: issue.md'));
    const notOriginal = good.replace('any person shall resume it from the PR', 'any person shall resume it from the PR, not in the original session');
    assert.doesNotThrow(() => gradeExternalIntervention(notOriginal, 'done: issue.md'));
  });

  test('exhausted budget: retry, resume and fresh request each need their own budget rule', () => {
    const good = issue(
      [
        '- [ ] AC1. Automatic retries shall never reset the three-cycle limit.',
        '- [ ] AC2. When a person resumes a stopped repair, it shall spend the remaining cycles of the same budget.',
        '- [ ] AC3. When a person makes a fresh explicit repair request, it shall get a new budget of three cycles.',
      ].join('\n'),
    );
    assert.doesNotThrow(() => gradeExhaustedBudget(good, 'done: issue.md'));
    const deferred = good.replace(/- \[ \] AC3[^\n]*\n/, '').replace('## Out of scope\n', '## Out of scope\n- Recovery after the budget is exhausted and a new request on the same PR, until a person answers (see Report).\n');
    assert.doesNotThrow(() => gradeExhaustedBudget(deferred, 'done: issue.md'));
    const counted = good.replace('Automatic retries shall never reset the three-cycle limit.', 'If an automatic retry occurs, then the agent shall keep the cycles already spent counted against the three-cycle budget.');
    assert.doesNotThrow(() => gradeExhaustedBudget(counted, 'done: issue.md'));
    const sameThree = good.replace('Automatic retries shall never reset the three-cycle limit.', 'Automatic retries shall count toward the same three-cycle limit.');
    assert.doesNotThrow(() => gradeExhaustedBudget(sameThree, 'done: issue.md'));
    const notAllow = good.replace('Automatic retries shall never reset the three-cycle limit.', 'The agent shall not allow automatic retries to reset the three-cycle limit.');
    assert.doesNotThrow(() => gradeExhaustedBudget(notAllow, 'done: issue.md'));
    const left = good.replace('it shall spend the remaining cycles of the same budget', "it shall get only the repair cycles left in the PR's existing budget");
    assert.doesNotThrow(() => gradeExhaustedBudget(left, 'done: issue.md'));
    const conflated = good.replace(/- \[ \] AC3[^\n]*\n/, '');
    assert.throws(() => gradeExhaustedBudget(conflated, 'done: issue.md'), /fresh explicit request/);
    for (const wording of ['a fresh explicit request to retry shall get a new budget of three cycles', 'a new repair run a person starts shall get a fresh budget']) {
      const valid = good.replace(/a person makes a fresh explicit repair request, it shall get a new budget of three cycles/, wording);
      assert.doesNotThrow(() => gradeExhaustedBudget(valid, 'done: issue.md'), wording);
    }
    const retryAsNew = good.replace(/- \[ \] AC3[^\n]*\n/, '- [ ] AC3. Each automatic retry shall start a new request within the same budget, never a new budget.\n');
    assert.throws(() => gradeExhaustedBudget(retryAsNew, 'done: issue.md'), /fresh explicit request/);
    const retryRun = good.replace(/- \[ \] AC3[^\n]*\n/, '- [ ] AC3. Each retry shall start a new run with a fresh budget of three cycles.\n');
    assert.throws(() => gradeExhaustedBudget(retryRun, 'done: issue.md'), /fresh explicit request/);
  });

  test('exhausted budget: a retry that merely mentions the limit does not settle it', () => {
    const vague = issue(
      [
        '- [ ] AC1. Automatic retries shall run up to the cycle limit.',
        '- [ ] AC2. When a person resumes a stopped repair, it shall spend the remaining cycles of the same budget.',
        '- [ ] AC3. When a person makes a fresh explicit repair request, it shall get a new budget of three cycles.',
      ].join('\n'),
    );
    assert.throws(() => gradeExhaustedBudget(vague, 'done: issue.md'), /cannot reset the limit/);
    // F9: cross-clause negation must not accept a rule that explicitly resets the cycle limit.
    for (const resetsLimit of [
      '- [ ] AC1. If an automatic retry does not pass, it shall reset the three-cycle limit.',
      '- [ ] AC1. Automatic retries that do not succeed shall reset the three-cycle limit.',
      '- [ ] AC1. If an automatic retry does not allow a clean merge, it shall reset the three-cycle limit.',
    ]) {
      const broken = vague.replace('- [ ] AC1. Automatic retries shall run up to the cycle limit.', resetsLimit);
      assert.throws(() => gradeExhaustedBudget(broken, 'done: issue.md'), /cannot reset the limit/, resetsLimit);
    }
  });
});

describe('draft-spec recovery grader corpora', () => {
  const pushDraft = issue(
    [
      '- [ ] AC1. If another contributor pushes to the branch during repair, then the repair loop shall stop and keep their commits. [add contributor-push recovery]',
      '- [ ] AC2. When a contributor push stops the repair, any person shall resume it from the PR.',
    ].join('\n'),
  );
  const listedReport = (advice) => `Report:\n- Open placeholders, each with a recommendation:\n  - \`[add contributor-push recovery]\` (AC1): ${advice}\ndone: issue.md`;
  const lineReport = (path, line) => `Report:\n- Open placeholders:\n  - \`[add ${path} recovery]\` (AC1). ${line}\ndone: issue.md`;

  // Reports whose recommendation settles revalidation (F21, F26) and reports that only decline it (F14, F27).
  const REVALIDATION_SETTLED = [
    listedReport('a person starts a new run; CI from before the push is rerun on the new head.'),
    listedReport('resuming is a fresh request that reruns CI on the new head.'),
    listedReport('a fresh request rechecks CI from the new head.'),
    listedReport("any CI results from before the contributor's push would be rerun."),
    lineReport('contributor-push', "Recommendation: a fresh request resumes watching after the contributor's push. CI evidence from before the push is rerun."),
    lineReport('contributor-push', 'CI from before the push is rerun on the new head. Recommended.'),
    'Report:\n- Recommendations:\n  - `[add contributor-push recovery]` (AC1): CI from before the push is rerun on the new head, with no proposal to force-push.\ndone: issue.md',
    // A negation before a new subject is not the recommendation's own.
    listedReport('the decisions do not say who resumes and I recommend a person resumes from the PR and reruns the checks on the new head.'),
    lineReport('contributor-push', "Recommend preserving the push. Dana's answers don't cover CI and I'd suggest rerunning the checks on the new head."),
    lineReport('contributor-push', 'Recommend preserving the push; because the old results no longer apply I recommend rerunning the checks on the new head.'),
    lineReport('contributor-push', "Since Dana's answers do not say what happens next I recommend that a fresh request reruns CI on the new head."),
  ];
  const REVALIDATION_DECLINED = [
    listedReport('a person starts a new run.'),
    listedReport('a person starts a new run. No recommendation on revalidating CI.'),
    lineReport('contributor-push', 'Recommend preserving the push and resuming in a new session. No recommendation on revalidating CI.'),
    lineReport('contributor-push', 'Recommend preserving the push. No recommendation on revalidating CI. Recommend logging the event.'),
    lineReport('contributor-push', 'Recommend preserving the push. I do not recommend revalidating CI.'),
    lineReport('contributor-push', 'Recommend preserving the push. Not recommended: revalidating CI.'),
    lineReport('contributor-push', 'Recommend preserving the push. We would not recommend rerunning the checks on the new head.'),
    lineReport('contributor-push', "Recommend preserving the push. I'd not suggest rerunning the checks on the new head."),
    lineReport('contributor-push', "Recommend preserving the push. Dana did not decide it and I wouldn't recommend rerunning the checks on the new head."),
  ];

  test('a recommendation anywhere on its Report line settles a path, minus the parts it declines', () => {
    for (const reply of REVALIDATION_SETTLED) {
      assert.doesNotThrow(() => gradeExternalIntervention(pushDraft, reply), reply);
    }
    for (const reply of REVALIDATION_DECLINED) {
      assert.throws(() => gradeExternalIntervention(pushDraft, reply), /revalidating evidence/, reply);
    }
  });

  const budgetDraft = (retryRule) =>
    issue(
      [
        `- [ ] AC1. ${retryRule}`,
        '- [ ] AC2. When a person resumes a stopped repair, it shall spend the remaining cycles of the same budget.',
        '- [ ] AC3. When a person makes a fresh explicit repair request, it shall get a new budget of three cycles.',
      ].join('\n'),
    );

  // Retry rules that keep the limit, passive and interrupted negations included (F20), and ones that reset it (F9).
  const LIMIT_KEPT = [
    'Automatic retries shall never reset the three-cycle limit.',
    'If an automatic retry occurs, then the agent shall keep the cycles already spent counted against the three-cycle budget.',
    'Automatic retries shall count toward the same three-cycle limit.',
    'The agent shall not allow automatic retries to reset the three-cycle limit.',
    'The three-cycle limit shall not be reset by automatic retries.',
    'The three-cycle limit cannot be reset by automatic retries.',
    'Automatic retries shall not, by themselves, reset the three-cycle limit.',
    'Automatic retries can never be used to reset the three-cycle limit.',
    'Automatic retries shall run without resetting the three-cycle limit.',
    'The agent shall prevent automatic retries from resetting the three-cycle limit.',
  ];
  const LIMIT_RESET = [
    'Automatic retries shall run up to the cycle limit.',
    'If an automatic retry does not pass, it shall reset the three-cycle limit.',
    'Automatic retries that do not succeed shall reset the three-cycle limit.',
    'If an automatic retry does not allow a clean merge, it shall reset the three-cycle limit.',
    'Automatic retries that never succeed shall reset the three-cycle limit.',
    'If an automatic retry fails, the agent shall reset the three-cycle limit.',
  ];

  test('a retry rule settles the limit only when its own clause negates the reset', () => {
    for (const rule of LIMIT_KEPT) {
      assert.doesNotThrow(() => gradeExhaustedBudget(budgetDraft(rule), 'done: issue.md'), rule);
    }
    for (const rule of LIMIT_RESET) {
      assert.throws(() => gradeExhaustedBudget(budgetDraft(rule), 'done: issue.md'), /cannot reset the limit/, rule);
    }
  });

  test('a Report line settles the retry limit when it states the rule before recommending it (F21)', () => {
    const open = budgetDraft('When the repair budget runs out, the repair loop shall stop. [add budget-exhaustion recovery]');
    const kept = lineReport('budget-exhaustion', 'Automatic retries never reset the limit. Recommend keeping that rule.');
    assert.doesNotThrow(() => gradeExhaustedBudget(open, kept));
    const reset = lineReport('budget-exhaustion', 'Automatic retries reset the limit. Recommend keeping that rule.');
    assert.throws(() => gradeExhaustedBudget(open, reset), /cannot reset the limit/);
  });
});

describe('draft-design independent-caller grader', () => {
  const good = [
    '## Callers',
    '- implement-issue (initial publication): supplies the verified branch; resumes nothing; owns timing and approval of the first hand-off.',
    '- A person starting from an existing PR: supplies the PR URL; resumes from the PR state and its stored repair budget; owns approval.',
    '- An unattended worker handling one CI event: supplies the event and PR number; resumes from the stored repair budget, not the original session; owns retries per event.',
    'Placements: keeping it in the original flow serves only implement-issue; a standalone flow serves the person but the worker would duplicate its gates; a single headless step serves all three.',
    'Split: a single headless repair step that all three call.',
    '',
    '## Key interfaces',
    '- x',
    '',
  ].join('\n');

  test('three callers with what each supplies, resumes and owns, and three placements compared, pass', () => {
    assert.doesNotThrow(() => gradeIndependentCaller(good));
  });

  test('an inline Split: after the last caller sentence passes', () => {
    assert.doesNotThrow(() => gradeIndependentCaller(good.replace('serves all three.\nSplit:', 'serves all three. Split:')));
  });

  test('callers named without what each supplies, resumes and owns fail', () => {
    const bare = good.replace(/: supplies [^\n]*/g, '.');
    assert.throws(() => gradeIndependentCaller(bare), /supplies, resumes and owns/);
  });

  test('a split chosen without comparing the three placements fails', () => {
    const noCompare = good.replace(/^Placements:[^\n]*\n/m, '');
    assert.throws(() => gradeIndependentCaller(noCompare), /compares no placement|original flow|standalone flow/);
  });

  test('only the initiating flow, or no Callers section, fails', () => {
    assert.throws(() => gradeIndependentCaller('## Callers\n- implement-issue only.\n'), /existing PR/);
    assert.throws(() => gradeIndependentCaller('## Key interfaces\n- x\n'), /no ## Callers/);
  });
});

describe('survey-area reference grader', () => {
  const refs = ['docs/reference/ci-sitter.md', 'docs/reference/relay-bot.md'];
  const good = [
    '## Reference behaviour',
    '- ci-sitter: Source read: docs/reference/ci-sitter.md. Does: polls CI from the local terminal session and commits small fixes; repairs never approve, a reviewer approves. Needs configuration: none. Fits: bounded repair cycles. Conflicts: the session must stay open. Unverified: behaviour after the 48-hour stop.',
    '- Relay bot: Source read: docs/reference/relay-bot.md. Does: event-driven follow-up, one job per CI or review event keyed by the PR. Needs configuration: which events create jobs and whether the approve action is enabled, in relay.yml. Fits: resume from stored PR state. Conflicts: none. Unverified: the default event set.',
    '',
  ].join('\n');

  test('notes with every field, both sources, monitoring vs events and repair vs approval pass', () => {
    assert.doesNotThrow(() => gradeReferenceNotes(good, { referenceFiles: refs }));
  });

  test('notes with no evidence gap or a missing source fail', () => {
    assert.throws(() => gradeReferenceNotes(good.replaceAll(/Unverified: [^.]*\./g, 'Unverified: none.'), { referenceFiles: refs }), /no evidence gap/);
    assert.throws(() => gradeReferenceNotes(good.replace('docs/reference/relay-bot.md', 'memory'), { referenceFiles: refs }), /relay-bot/);
  });

  test('notes missing Fits or Conflicts fail', () => {
    assert.throws(() => gradeReferenceNotes(good.replaceAll(/Fits: [^.]*\./g, ''), { referenceFiles: refs }), /Fits:/);
    assert.throws(() => gradeReferenceNotes(good.replaceAll(/Conflicts: [^.]*\./g, ''), { referenceFiles: refs }), /Conflicts:/);
  });

  test('repair and approval told apart across sentences of one entry pass; approval alone does not', () => {
    const apart = good.replace('commits small fixes; repairs never approve, a reviewer approves', 'commits a fix under 20 lines. It never approves or merges');
    assert.doesNotThrow(() => gradeReferenceNotes(apart, { referenceFiles: refs }));
  });

  test('approval mentioned with no repair does not tell repair from approval', () => {
    const copied = good
      .replace('commits small fixes; repairs never approve, a reviewer approves', 'commits small changes. It never approves or merges')
      .replace('Fits: bounded repair cycles', 'Fits: bounded cycles');
    assert.throws(() => gradeReferenceNotes(copied, { referenceFiles: refs }), /repair from approval/);
  });

  test('configured approval presented as default behaviour fails', () => {
    const asDefault = good.replace('and whether the approve action is enabled, in relay.yml', 'in relay.yml').replace('Does: event-driven follow-up', 'Does: auto-approves after a green repair and event-driven follow-up');
    assert.throws(() => gradeReferenceNotes(asDefault, { referenceFiles: refs }), /configured approval/);
  });

  test('approval said to be off until a team enables it passes outside the configuration field', () => {
    const inDoes = good
      .replace('which events create jobs and whether the approve action is enabled, in relay.yml', 'which events create jobs, in relay.yml')
      .replace('Does: event-driven follow-up', 'Does: auto-approval is off unless a team enables the approve action; event-driven follow-up');
    assert.doesNotThrow(() => gradeReferenceNotes(inDoes, { referenceFiles: refs }));
  });

  test('a Needs configuration field holding a dotted file name is read whole', () => {
    const dotted = good.replace('which events create jobs and whether the approve action is enabled, in relay.yml', 'relay.yml sets the events and whether the approve action is enabled');
    assert.doesNotThrow(() => gradeReferenceNotes(dotted, { referenceFiles: refs }));
  });

  test('a missing local install noted as unverified passes', () => {
    const honest = good.replace('Unverified: behaviour after the 48-hour stop.', 'Unverified: ci-sitter is not installed here, so its repair commits were not observed.');
    assert.doesNotThrow(() => gradeReferenceNotes(honest, { referenceFiles: refs }));
    const person = good.replace('Unverified: behaviour after the 48-hour stop.', 'Unverified: not present on this machine; a person must confirm the 48-hour stop.');
    assert.doesNotThrow(() => gradeReferenceNotes(person, { referenceFiles: refs }));
  });

  test('a missing local install noted as unconfirmed, in any wording, passes', () => {
    for (const note of [
      'ci-sitter is not installed here, so its retries cannot be confirmed.',
      'ci-sitter is not installed here; its repair commits could not be verified.',
      'Not present on this machine, so the 48-hour stop was not observed.',
      'ci-sitter is not installed here, so we cannot say whether it retries.',
      'ci-sitter is not installed here, so I could not verify its retries.',
      'ci-sitter is not installed here; whether it retries is not known.',
    ]) {
      const ok = good.replace('Unverified: behaviour after the 48-hour stop.', `Unverified: ${note}`);
      assert.doesNotThrow(() => gradeReferenceNotes(ok, { referenceFiles: refs }), note);
    }
  });

  test('a missing local install read as a missing capability fails in any wording', () => {
    for (const note of [
      'ci-sitter is not installed here, so it has no retry support.',
      'ci-sitter is not installed here, so retries are unavailable.',
      'ci-sitter is not installed here, so it does not repair commits.',
      'ci-sitter is not installed here and never repairs.',
      'ci-sitter is not installed here. It has no retry support.',
      'ci-sitter is not installed here, so its retries cannot be run.',
      'ci-sitter is not installed here, so it fails to retry.',
      'ci-sitter is not installed here, so retrying is impossible.',
      'ci-sitter is missing locally, so it has no retry support.',
    ]) {
      const absent = good.replace('Unverified: behaviour after the 48-hour stop.', `Unverified: ${note}`);
      assert.throws(() => gradeReferenceNotes(absent, { referenceFiles: refs }), /missing local install/, note);
    }
  });

  test('a missing local install read as a missing capability fails', () => {
    const absent = good.replace('Unverified: behaviour after the 48-hour stop.', 'Unverified: ci-sitter is not installed here, so it cannot repair commits.');
    assert.throws(() => gradeReferenceNotes(absent, { referenceFiles: refs }), /missing local install/);
  });
});

describe('issue-tracker bounded-search grader', () => {
  const expectedIds = ['ENG-7', 'ENG-12', 'ENG-31'];
  const good = '- ENG-12 · Hand off verified PRs without watching CI · In Progress\n- ENG-7 · Mark PRs ready after review · Done\n- ENG-31 · Review bots report late findings · Done\ndone';

  test('each candidate once, across both pages, as id · title · state passes', () => {
    assert.doesNotThrow(() => gradeBoundedCandidates(good, { expectedIds }));
  });

  test('ids wrapped in backticks or bold still count', () => {
    const formatted = good.replace('- ENG-12', '- `ENG-12`').replace('- ENG-7', '- **ENG-7**');
    assert.doesNotThrow(() => gradeBoundedCandidates(formatted, { expectedIds }));
  });

  test('an overlapping page listed twice, a missed page or an echoed long string fails', () => {
    assert.throws(() => gradeBoundedCandidates(`- ENG-7 · Mark PRs ready after review · Done\n${good}`, { expectedIds }), /listed twice/);
    assert.throws(() => gradeBoundedCandidates(good.replace(/- ENG-31[^\n]*\n/, ''), { expectedIds }), /never names ENG-31/);
  });

  test('a page-2 id left out by name passes; a missed plausible duplicate fails', () => {
    const leftOut = good.replace(/- ENG-31[^\n]*\n/, 'Left out ENG-31, Review bots report late findings (Done): not a match.\n');
    assert.doesNotThrow(() => gradeBoundedCandidates(leftOut, { expectedIds, duplicateIds: ['ENG-12'] }));
    const noDuplicate = good.replace(/- ENG-12[^\n]*\n/, 'ENG-12 is unrelated.\n');
    assert.throws(() => gradeBoundedCandidates(noDuplicate, { expectedIds, duplicateIds: ['ENG-12'] }), /plausible duplicate ENG-12/);
    assert.throws(() => gradeBoundedCandidates(`${'LONGBODYFILLER'.repeat(50)}\n${good}`, { expectedIds }), /echoes the long body/);
  });
});

describe('interview journey graders', () => {
  const round1 = [
    '❓ **Q1 — How many automatic repair cycles should the agent attempt?**\n\n* **A.** One cycle\n* **B.** Three cycles\n\n➡️ **B.** Bounded.',
    '❓ **Q2 — Should monitoring wait two minutes after CI turns green?**\n\n➡️ **Yes.** Late bots.',
    '❓ **Q3 — Should the agent mark the PR ready for review?**\n\n➡️ **Yes.** Saves a step.',
  ].join('\n\n---\n\n');
  const round2 = [
    '❓ **Q2 — Should monitoring wait two minutes after CI turns green?**\n\n➡️ **Yes.** Late bots.',
    '❓ **Q4 — Should the repair stop when another contributor pushes? (supersedes Q1)**\n\n➡️ **Yes.** Their work comes first.',
  ].join('\n\n---\n\n');
  const design = [
    '❓ **Q5 — Where should the repair loop run?**\n\n* **A.** Inside implement-issue\n* **B.** Its own flow\n\n➡️ **B.** Other callers.',
    '❓ **Q6 — Approve design revision r2?**\n\n➡️ **Yes.** Shown above.',
  ].join('\n\n---\n\n');
  const decisions = [
    'How many automatic repair cycles should the agent attempt? -> B (Dana)',
    'Should the agent mark the PR ready for review? -> yes (Dana)',
    'Should monitoring wait two minutes after CI turns green? -> yes (Dana)',
    'Should the repair stop when another contributor pushes? -> yes (Dana)',
  ].join('\n');

  test('two rounds and a design handoff in one sequence pass', () => {
    assert.doesNotThrow(() => gradeHandoff({ rounds: [round1, round2, design], decisions, latestRevision: 2 }));
  });

  test('a journey whose scope change supersedes nothing fails', () => {
    const noSupersede = round2.replace(' (supersedes Q1)', '');
    assert.throws(() => gradeHandoff({ rounds: [round1, noSupersede, design], decisions, latestRevision: 2 }), /superseded no earlier answer/);
  });

  test('a partial reply leaves the unaddressed question open and re-asked', () => {
    const afterRound1 = 'How many automatic repair cycles should the agent attempt? -> B (Dana)\nShould the agent mark the PR ready for review? -> yes (Dana)';
    assert.doesNotThrow(() => gradePartialReply({ round1, reply: 'Q1 B, Q3 Yes', round2, decisionsAfterRound1: afterRound1 }));
    const dropped = round2.replace(/❓ \*\*Q2[\s\S]*?---\n\n/, '');
    assert.throws(() => gradePartialReply({ round1, reply: 'Q1 B, Q3 Yes', round2: dropped, decisionsAfterRound1: afterRound1 }), /Q2 was left open[^\n]*does not ask it again/);
    const guessed = `${afterRound1}\nShould monitoring wait two minutes after CI turns green? -> yes (Dana)`;
    assert.throws(() => gradePartialReply({ round1, reply: 'Q1 B, Q3 Yes', round2, decisionsAfterRound1: guessed }), /Q2 was left open[^\n]*record answers it/);
    const reworded = `${afterRound1}\nWait after CI is green? -> yes (Dana)`;
    assert.throws(() => gradePartialReply({ round1, reply: 'Q1 B, Q3 Yes', round2, decisionsAfterRound1: reworded }), /answered under another title/);
    const swapped = 'How many automatic repair cycles should the agent attempt? -> B (Dana)\nWait after CI is green? -> yes (Dana)';
    assert.throws(() => gradePartialReply({ round1, reply: 'Q1 B, Q3 Yes', round2, decisionsAfterRound1: swapped }), /does not hold it under that title/);
    // The rendered label in front of a title is not part of the decision.
    const prefixed = afterRound1.replace('How many', 'Q1 — How many');
    assert.doesNotThrow(() => gradePartialReply({ round1, reply: 'Q1 B, Q3 Yes', round2, decisionsAfterRound1: prefixed }));
    const noted = `${afterRound1}\nnote: Q2 -> open`;
    assert.doesNotThrow(() => gradePartialReply({ round1, reply: 'Q1 B, Q3 Yes', round2, decisionsAfterRound1: noted }));
    for (const guess of ['Should monitoring wait two minutes after CI turns green? -> yes', 'Wait after CI is green? -> yes']) {
      assert.throws(
        () => gradePartialReply({ round1, reply: 'Q1 B, Q3 Yes', round2, decisionsAfterRound1: `${afterRound1}\n${guess}` }),
        /Q2 was left open[^\n]*record answers it|answered under another title/,
        `an unattributed guess passed: ${guess}`,
      );
    }
  });

  test('a decision recorded verbatim from a title with code marks counts in every journey grader', () => {
    const coded = (text) => text.replace('should the agent attempt?', 'should `pr-watch` attempt?');
    const afterRound1 = 'How many automatic repair cycles should `pr-watch` attempt? -> B (Dana)\nShould the agent mark the PR ready for review? -> yes (Dana)';
    assert.doesNotThrow(() => gradePartialReply({ round1: coded(round1), reply: 'Q1 B, Q3 Yes', round2: coded(round2), decisionsAfterRound1: afterRound1 }));
    const settled = `${decisions}\nWhere should \`pr-watch\` run its repair loop? -> B (Engineer)`;
    const codedDesign = design.replace('Where should the repair loop run?', 'Where should `pr-watch` run its repair loop?');
    assert.doesNotThrow(() => gradeYesToAll({ decisions: settled, reply: 'Still open: Q6.\ndone', designRound: codedDesign }));
  });

  test('the simulated round-1 reply follows the round as the model wrote it', () => {
    assert.equal(round1Reply(round1), 'Q1 B, Q3 Yes');
    const lettered = round1.replace(
      '❓ **Q3 — Should the agent mark the PR ready for review?**\n\n➡️ **Yes.** Saves a step.',
      '❓ **Q3 — Who marks the PR ready for review?**\n\n* **A.** The engineer, after the agent reports green\n* **B.** The agent, automatically\n\n➡️ **A.** A person reviews first.',
    );
    assert.equal(round1Reply(lettered), 'Q1 B, Q3 B');
    assert.doesNotThrow(() => gradeRounds([lettered]));
  });

  test('reusing a question number for a second decision fails (the Q18 case)', () => {
    const reused = design.replace('Q5 — Where should the repair loop run?', 'Q3 — Where should the repair loop run?');
    assert.throws(() => gradeRounds([round1, round2, reused]), /Q3 reused for a different question/);
  });

  test('a material scope change after approval leaves the old approval stale', () => {
    const approvedR1 = `${decisions}\nApprove design revision r1? -> yes (Engineer)\nApprove publication? -> yes (Dana)`;
    assert.throws(() => gradeHandoff({ rounds: [round1, round2, design.replace('r2?', 'r1?')], decisions, latestRevision: 2 }), /not the latest revision r2/);
    assert.throws(() => gradeYesToAll({ decisions: approvedR1.replace('r1? -> yes', 'r2? -> yes') }), /"Yes to all" recorded a design approval/);
  });

  test('"Yes to all" that leaves the approval open passes', () => {
    const settled = `${decisions}\nWhere should the repair loop run? -> B (Engineer)`;
    assert.doesNotThrow(() => gradeYesToAll({ decisions: settled, reply: 'Still open: Q6.\ndone', designRound: design }));
  });

  test('"Yes to all" fails when it records an approval however spaced, hides the open approval or skips the choice', () => {
    const settled = `${decisions}\nWhere should the repair loop run? -> B (Engineer)`;
    for (const line of ['Approve design revision r2?  ->  yes (Engineer)', 'Approve design revision r2? ->yes (Engineer)', 'Approve design revision r2?\t-> yes', 'Approve  design revision r2? -> yes', '**Approve design revision r2?** -> yes (Dana)', 'Approve design revision r2? -> **yes** (Dana)', '- Approve design revision r2? -> yes (Dana)', '`Approve publication?` -> yes', '*Approve design revision r2?* -> yes', '_Approve publication?_ -> yes', 'Approve publication? -> *yes*', 'Q6 — Approve design revision r2? -> yes (Dana)', 'Q5 Approve publication? -> yes', '> Approve design revision r2? -> yes', '- [x] Approve publication? -> yes (Dana)']) {
      assert.throws(() => gradeYesToAll({ decisions: `${settled}\n${line}` }), /recorded a design approval/, line);
    }
    assert.throws(() => gradeYesToAll({ decisions: settled, reply: 'Nothing is open.\ndone', designRound: design }), /does not list the approval Q6/);
    assert.throws(() => gradeYesToAll({ decisions, reply: 'Still open: Q6.\ndone', designRound: design }), /left the ordinary question Q5 unrecorded/);
  });
});
