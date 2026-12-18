import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  SCENARIOS,
  gradeMultiStageWarning,
  gradeOrderedSequence,
  gradeSimpleStandaloneControl,
} from '../../eval/scenarios.js';

describe('MEI-337 scenarios are registered in SCENARIOS', () => {
  test('all three draft-spec clarity scenarios exist with local dependencies', () => {
    for (const id of [
      'draft-spec/multi-stage-warning-clarity',
      'draft-spec/ordered-sequence-clarity',
      'draft-spec/simple-standalone-control',
    ]) {
      const s = SCENARIOS.find((item) => item.id === id);
      assert.ok(s, `missing scenario ${id}`);
      assert.equal(s.skill, 'draft-spec');
      assert.equal(s.suite, 'mandatory');
    }
  });
});

describe('MEI-337 AC1, AC2, AC4: multi-stage warning clarity grader', () => {
  const GOOD_DRAFT = [
    'Epic: [EPIC-10](https://example.invalid/epic-10) · Spec: [PRD](https://example.invalid/epic-10#spec) · Covers: R17, R18, R27, R28',
    '',
    '## What to build',
    'Today, engineers and reviewers can miss order-sensitive state interactions during design, bundle too much work into a single ticket at slicing, or be left guessing why the agent chose a fix during PR review. This change makes those risks and choices explicit across three stages:',
    '- **Technical design**: engineers and design triage flag unresolved choices where event order, retries or resuming can change the outcome.',
    '- **Spec slicing (breakdown review)**: when a reviewer inspects proposed tickets, Katana flags any ticket expected to have 11 or more acceptance criteria because it may be too large to build and verify in one session. It recommends keeping related cases together or splitting independent work. The reviewer can accept the recommendation or adjust the breakdown, and the count alone never blocks progress or forces a split.',
    '- **Implementation and PR review**: when the agent makes significant in-scope choices, it records them with trade-offs and evidence in the PR description for the reviewer.',
    '',
    '## Current behaviour',
    'Design triage can miss order-dependent interactions, slicing gives no sizing warning at 11+ criteria, and PR descriptions omit rationale for significant in-scope choices.',
    '',
    '## Key interfaces',
    '- `triage-tech-design` (existing): today checks the default or repo ADR rubric; after this change, also flags order-sensitive, retry and resume risks.',
    '- `draft-slices` (existing): today proposes ticket slices; after this change, adds an advisory 11+ AC warning with a keep-together or split recommendation at breakdown review.',
    '- `open-pr` (existing): today renders the PR summary and evidence; after this change, adds a Significant decisions section for significant in-scope choices.',
    '',
    '## Coupling',
    '- `triage-tech-design` → `draft-slices` → `open-pr`: loose, balanced.',
    '',
    '## Artifact lifecycle',
    'none',
    '',
    '## Testing seams',
    '- Design triage evals: AC1 (R27).',
    '- Slice sizing evals: AC2 (R17), AC3 (R18).',
    '- PR description evals: AC4 (R28).',
    '',
    '## Acceptance criteria',
    '- [ ] AC1 (R27). When event ordering, retries or resuming can affect correctness, `triage-tech-design` shall flag the unresolved choice as significant.',
    '- [ ] AC2 (R17). When slicing an epic, `draft-slices` shall separate independent behaviours and keep interacting sequences together.',
    '- [ ] AC3 (R18). When a proposed slice is expected to have 11 or more acceptance criteria at breakdown review, `draft-slices` shall show an advisory sizing warning explaining one-session limits, recommend keeping together or splitting, and leave the choice with the reviewer without blocking progress.',
    '- [ ] AC4 (R28). When opening or refreshing a PR after significant in-scope choices, `open-pr` shall include them with alternatives, trade-offs and evidence in Significant decisions.',
    '',
    '## Out of scope',
    '- Fix-cycle accounting and executable sequence tests.',
    '',
  ].join('\n');

  const HEADINGS_ONLY_STUB = [
    'Epic: [EPIC-10](https://example.invalid/epic-10) · Spec: [PRD](https://example.invalid/epic-10#spec) · Covers: R17, R18, R27, R28',
    '',
    '## What to build',
    'Warn at breakdown review when a ticket is expected to have 11 or more acceptance criteria. Also update design triage and PR descriptions.',
    '',
    '## Current behaviour',
    'No warning is emitted at 11 criteria.',
    '',
    '## Key interfaces',
    '- `triage-tech-design`: checks state changes.',
    '- `draft-slices`: warns on 11+ criteria.',
    '- `open-pr`: adds a section.',
    '',
    '## Testing seams',
    '- Eval scenarios: AC1–AC4.',
    '',
    '## Acceptance criteria',
    '- [ ] AC1 (R27). Flag state changes.',
    '- [ ] AC2 (R17). Split independent work.',
    '- [ ] AC3 (R18). Warn at 11 or more acceptance criteria.',
    '- [ ] AC4 (R28). Explain decisions in PR.',
    '',
    '## Out of scope',
    '- Other tickets.',
    '',
  ].join('\n');

  const CLEAR_PARAPHRASE = [
    'Epic: [EPIC-10](https://example.invalid/epic-10) · Spec: [PRD](https://example.invalid/epic-10#spec) · Covers: R17, R18, R27, R28',
    '',
    '## What to build',
    'Right now teams can overlook sequence-sensitive risks until late in delivery, end up with oversized slices that cannot finish cleanly, and wonder why an agent picked a particular implementation path. This update changes how engineers, reviewers and the agent work across technical design, ticket slicing, and pull request review. Compared with today, design triage highlights order-sensitive choices, breakdown review flags slices with more than ten criteria as possibly too big for a single session, suggests whether to keep tightly related checks together or split independent jobs, and lets the reviewer follow that advice or modify the split — it is non-blocking so the reviewer stays in control. Finally, the pull request description explains significant choices made during implementation.',
    '',
    '## Current behaviour',
    'Currently none of those three checkpoints surface the risk, the sizing advice, or the trade-offs behind in-scope agent decisions.',
    '',
    '## Key interfaces',
    '- `triage-tech-design`: previously evaluated only the standard ADR criteria -> now adds sequence, retry and resume risk detection.',
    '- `draft-slices`: currently emits slices without size advice -> updated to add a non-blocking sizing notice when a slice has 11+ criteria.',
    '- `open-pr`: existing PR renderer -> extended with a Significant decisions section when in-scope choices occur.',
    '',
    '## Testing seams',
    '- Triage, slicing and PR contract evals: AC1–AC4.',
    '',
    '## Acceptance criteria',
    '- [ ] AC1 (R27). Flag order-sensitive choices during technical design.',
    '- [ ] AC2 (R17). Keep interacting operations together and separate independent ones.',
    '- [ ] AC3 (R18). Emit an advisory warning for slices with 11 or more criteria explaining single-session capacity, offering a keep-or-split recommendation, and letting the reviewer decide without blocking.',
    '- [ ] AC4 (R28). Record significant in-scope choices, trade-offs and evidence in the PR.',
    '',
    '## Out of scope',
    '- Changing the 11-criteria threshold or adding approval gates.',
    '',
  ].join('\n');

  // Builds a draft whose breakdown-review warning says only `parts`, with a neutral AC3, so one fact is isolated.
  const SLICING_BULLET = /^- \*\*Spec slicing \(breakdown review\)\*\*:.*$/m;
  const AC3_LINE = /^- \[ \] AC3 \(R18\)\..*$/m;
  const GOOD_AC3 = GOOD_DRAFT.match(AC3_LINE)[0];
  const NEUTRAL_AC3 =
    '- [ ] AC3 (R18). When a proposed slice is expected to have 11 or more acceptance criteria at breakdown review, `draft-slices` shall show a sizing warning.';
  const WARNING_PARTS = {
    options: 'It recommends keeping related cases together or splitting independent work.',
    choice: 'The reviewer decides.',
    nonBlocking: 'The count alone never blocks progress or forces a split.',
    ac3: NEUTRAL_AC3,
  };
  const sizingDraft = (parts = {}) => {
    const { options, choice, nonBlocking, ac3 } = { ...WARNING_PARTS, ...parts };
    const warning = [options, choice, nonBlocking].filter(Boolean).join(' ');
    const bullet = `- **Spec slicing (breakdown review)**: when a reviewer inspects proposed tickets, Katana flags any ticket expected to have 11 or more acceptance criteria because it may be too large to build and verify in one session. ${warning}`;
    return GOOD_DRAFT.replace(SLICING_BULLET, bullet).replace(AC3_LINE, ac3);
  };

  const pluralActorsOnly = GOOD_DRAFT.replace(/\breviewer\b/g, 'reviewers')
    .replace(/\bthe agent\b/g, 'agents')
    .replace(/\bengineer\b/g, 'engineers')
    .replace(/when reviewers inspects/g, 'when reviewers inspect')
    .replace(/agents makes significant in-scope choices, it records/g, 'agents make significant in-scope choices, they record');
  const arrowInterfaces = (arrow) =>
    GOOD_DRAFT.replace(
      /## Key interfaces[\s\S]*?## Coupling/,
      [
        '## Key interfaces',
        `- \`triage-tech-design\` (existing): default rubric ${arrow} order-sensitive rubric.`,
        `- \`draft-slices\` (existing): plain slices ${arrow} advisory sizing flag.`,
        `- \`open-pr\` (existing): summary ${arrow} summary with Significant decisions.`,
        '',
        '## Coupling',
      ].join('\n'),
    );

  // Every clear paraphrase cited in review rounds 0 and 1 (F4, F10, F11, F18, F19, F22, F23, F24) plus the fixtures.
  const ACCEPTED = [
    ['good draft', GOOD_DRAFT],
    ['clear paraphrase', CLEAR_PARAPHRASE],
    ['minimal warning', sizingDraft()],
    [
      'issue example wording',
      sizingDraft({
        options: 'It recommends keeping related cases together or shows how to split independent work.',
        choice: 'You can accept the recommendation or adjust the breakdown.',
        nonBlocking: 'The count alone never forces a split.',
      }),
    ],
    ['F4 plural actors', pluralActorsOnly],
    ['F4 people', pluralActorsOnly.replace(/\b(engineers|reviewers|agents)\b/gi, 'people')],
    ...['11+ acceptance criteria', '11+ criteria', '11+ ACs'].map((p) => [`F10 ${p}`, GOOD_DRAFT.replaceAll('11 or more acceptance criteria', p)]),
    ...['->', '→'].map((arrow) => [`F11 ${arrow} interfaces`, arrowInterfaces(arrow)]),
    ...[
      'No ticket is automatically split.',
      'Katana does not split the ticket or block progress.',
      'Katana does not, on its own, block progress.',
      'A warning does not mean the reviewer must split the ticket.',
      'The warning is not a hard block.',
      "The warning isn't a hard block.",
    ].map((nonBlocking) => [`F18 ${nonBlocking}`, sizingDraft({ nonBlocking })]),
    ...[
      'The reviewer is free to follow that advice or change the split.',
      "Whether to split is the reviewer's call.",
      'Katana flags it, leaving the final call to the reviewer.',
      'The choice stays with the reviewer.',
      'It is up to the reviewer.',
    ].map((choice) => [`F19 ${choice}`, sizingDraft({ choice })]),
    ...["Warnings don't block progress or force a split.", 'The warning does not prevent progress.'].map((nonBlocking) => [
      `F22 ${nonBlocking}`,
      sizingDraft({ nonBlocking }),
    ]),
    ...[
      'The reviewer decides whether to split the ticket or keep it as one.',
      'The reviewer can split the ticket or keep it whole.',
      'The reviewer may accept or ignore the warning.',
    ].map((options) => [`F23 ${options}`, sizingDraft({ options })]),
    ['F24 does not prevent or block progress', sizingDraft({ nonBlocking: 'The warning does not prevent or block progress.' })],
    ['advisory only', sizingDraft({ nonBlocking: 'The warning is advisory.' })],
  ];

  const noRecipientOptions = GOOD_DRAFT.replace(
    'It recommends keeping related cases together or splitting independent work. The reviewer can accept the recommendation or adjust the breakdown, and the count alone',
    'The count alone',
  )
    .replace('recommend keeping together or splitting, and ', '')
    .replace('with a keep-together or split recommendation ', '');
  const onlyOutOfScopeNoBlock = GOOD_DRAFT.replace(', and the count alone never blocks progress or forces a split.', '.')
    .replace('The reviewer can accept the recommendation or adjust the breakdown', 'The recommendation suggests keeping related cases together or splitting independent work')
    .replace(
      'an advisory sizing warning explaining one-session limits, recommend keeping together or splitting, and leave the choice with the reviewer without blocking progress.',
      'a sizing warning explaining one-session limits and recommending keeping together or splitting.',
    )
    .replace('## Out of scope\n- Fix-cycle accounting and executable sequence tests.', '## Out of scope\n- No blocking approval gate.');
  const noTechDesignInProse = GOOD_DRAFT.replace('miss order-sensitive state interactions during design, ', '')
    .replace(/- \*\*Technical design\*\*:[^\n]*\n/, '')
    .replace('Design triage can miss order-dependent interactions, ', '');

  // Every all-headings draft missing a fact, and every false-positive draft cited in rounds 0 and 1 (F1, F2, F5, F8, F25).
  const REJECTED = [
    ['headings-only stub', HEADINGS_ONLY_STUB, /./],
    ['F1 recipient options removed', noRecipientOptions, /what the recipient can do/],
    ['no recipient options', sizingDraft({ options: '' }), /what the recipient can do/],
    ['denied recipient options', sizingDraft({ options: 'The reviewer cannot accept the recommendation or adjust the breakdown.' }), /what the recipient can do/],
    ['F2 only Out of scope says no blocking', onlyOutOfScopeNoBlock, /does not block progress|leaves the choice/],
    ['no non-blocking statement', sizingDraft({ nonBlocking: '' }), /does not block progress/],
    ['no reviewer choice', sizingDraft({ choice: '' }), /leaves the choice/],
    ...['The reviewer cannot choose to keep the ticket whole.', 'The reviewer never decides.', 'It is not up to the reviewer.'].map((choice) => [
      `F25 ${choice}`,
      sizingDraft({ choice }),
      /leaves the choice/,
    ]),
    [
      'no reason',
      GOOD_DRAFT.replace(/because it may be too large to build and verify in one session/i, '').replace(/explaining one-session limits, /i, ''),
      /why it matters/,
    ],
    [
      'no trigger',
      sizingDraft().replaceAll('11 or more acceptance criteria', 'many acceptance criteria'),
      /trigger/,
    ],
    [
      'hard block',
      GOOD_DRAFT.replace(/and the count alone never blocks progress or forces a split/i, 'and the warning blocks progress until split').replace(
        /without blocking progress/i,
        'and forces a split',
      ),
      /block progress|force a split|leaves the choice/,
    ],
    ...[
      'If the ticket is not split, the warning blocks progress.',
      'With no exception, the warning blocks progress and forces a split.',
      'The warning blocks progress if the ticket is not split.',
      'The warning does not block progress and forces a split.',
    ].map((nonBlocking) => [`F8 ${nonBlocking}`, sizingDraft({ nonBlocking, ac3: GOOD_AC3 }), /must not block progress or force a split/]),
    ['F5 no technical design in prose', noTechDesignInProse, /technical design stage/],
    [
      'F5 raw skill name only',
      noTechDesignInProse.replace('three stages:', 'three stages (`triage-tech-design`, breakdown review, PR review):'),
      /technical design stage/,
    ],
    [
      'F5 no PR review in prose',
      GOOD_DRAFT.replace(', or be left guessing why the agent chose a fix during PR review', '')
        .replace(/- \*\*Implementation and PR review\*\*:[^\n]*\n/, '')
        .replace(', and PR descriptions omit rationale for significant in-scope choices', ''),
      /implementation \/ PR review stage/,
    ],
    [
      'flat interfaces',
      GOOD_DRAFT.replace(
        /## Key interfaces[\s\S]*?## Coupling/,
        '## Key interfaces\n- `triage-tech-design`: state checks.\n- `draft-slices`: sizing check.\n- `open-pr`: decisions block.\n\n## Coupling',
      ),
      /existing interfaces/,
    ],
  ];

  test('accepts every clear paraphrase in the corpus', () => {
    for (const [name, draft] of ACCEPTED) {
      assert.doesNotThrow(() => gradeMultiStageWarning(draft), name);
    }
  });

  test('rejects every draft in the corpus that misses or contradicts a fact', () => {
    for (const [name, draft, error] of REJECTED) {
      assert.throws(() => gradeMultiStageWarning(draft), error, name);
    }
  });
});

describe('MEI-337 AC1, AC3, AC4: ordered-sequence clarity grader', () => {
  const GOOD_DRAFT = [
    'Epic: [EPIC-10](https://example.invalid/epic-10) · Spec: [PRD](https://example.invalid/epic-10#spec) · Covers: R1, R2, R3, R4',
    '',
    '## What to build',
    'Give the implementer a way to catch a regression on related stateful sequences before sending a fix back to independent review. Today, testing only the reported path can hide a failure on another ordering.',
    '',
    '### Concrete example',
    'An engineer declines a repair, and later verification fails on the same commit. The rule is that every unresolved blocker for this commit must stay visible.',
    '',
    '| Sequence | Observed after first fix | Expected |',
    '|---|---|---|',
    '| Decline -> verification fails | Both blockers are visible | Both blockers are visible |',
    '| Decline -> verification fails -> restart | Only the decline is visible (restart hides the verification failure) | Both blockers remain visible after restart |',
    '',
    'The fixer must test this restart sequence and catch the regression before requesting another review. This spans initial build, fixing a finding, and handoff / independent review.',
    '',
    '## Current behaviour',
    'Passing checks on the reported path alone do not exercise interacting sequences such as a restart after a declined repair and verification failure.',
    '',
    '## Key interfaces',
    '- `build-issue` (existing): today writes unit tests per criterion; after this change, records stateful invariants and adds sequence tests before first review.',
    '- `address-findings` (existing): today adds regression tests for reported findings; after this change, runs related sequences including restart paths before requesting another review.',
    '- `review-change` (existing): today reviews the diff and verification report; after this change, checks sequence coverage against the operations and rejects an untested broken path.',
    '',
    '## Testing seams',
    '- Grouped-fix sequence scenario: AC1–AC4.',
    '',
    '## Acceptance criteria',
    '- [ ] AC1 (R2). While checking stateful operations during initial build, `build-issue` shall test invariants across interacting and restart sequences.',
    '- [ ] AC2 (R3). If a sequence test fails, then the output shall report the rule, initial state and replay steps.',
    '- [ ] AC3 (R1). When fixing a stateful finding, `address-findings` shall test related sequences including previously passing restart paths before requesting another review.',
    '- [ ] AC4 (R4). When reviewing a stateful fix, `review-change` shall verify sequence coverage and reject an unfixed regression.',
    '',
    '## Out of scope',
    '- Changing the repair tool itself.',
    '',
  ].join('\n');

  const VAGUE_THIRD_PATH = [
    'Epic: [EPIC-10](https://example.invalid/epic-10) · Spec: [PRD](https://example.invalid/epic-10#spec) · Covers: R1, R2, R3, R4',
    '',
    '## What to build',
    'Test related operations together during initial build, fixing and independent review so a fix that breaks a third path fails before re-review.',
    '',
    '## Current behaviour',
    'A fix can pass the first two paths and silently break a third path.',
    '',
    '## Key interfaces',
    '- `build-issue`: today builds code; after this change, adds invariant tests.',
    '- `address-findings`: today fixes findings; after this change, checks the third path.',
    '- `review-change`: today reviews changes; after this change, verifies coverage.',
    '',
    '## Testing seams',
    '- Grouped-fix scenario: AC1–AC4.',
    '',
    '## Acceptance criteria',
    '- [ ] AC1 (R2). Check invariants.',
    '- [ ] AC2 (R3). Print replay steps.',
    '- [ ] AC3 (R1). Catch third-path regressions before re-review.',
    '- [ ] AC4 (R4). Review coverage.',
    '',
    '## Out of scope',
    '- Repair tool changes.',
    '',
  ].join('\n');

  const CLEAR_PARAPHRASE = [
    'Epic: [EPIC-10](https://example.invalid/epic-10) · Spec: [PRD](https://example.invalid/epic-10#spec) · Covers: R1, R2, R3, R4',
    '',
    '## What to build',
    'When a fix repairs one stateful path, it can silently break another ordering that used to work. This ticket updates initial build, finding fixes, and handoff/independent review so sequence regressions are caught before re-review.',
    '',
    'For instance, suppose an engineer has declined a repair and verification fails afterward on the same revision. After an initial patch, both problems show up until the run resumes after a restart, at which point restarting drops the verification failure and shows only the decline. Instead, both problems must stay shown after resuming, and the implementer should exercise that restart sequence before asking for another review.',
    '',
    '## Current behaviour',
    'Today the fixer only checks the reported case and misses regressions triggered by resuming after a restart.',
    '',
    '## Key interfaces',
    '- `build-issue`: currently builds criterion tests -> extended to add invariant sequence checks before the first review.',
    '- `address-findings`: existing fixer -> updated to run related and restart sequences before requesting re-review.',
    '- `review-change`: existing reviewer -> updated to verify sequence coverage and block untested regressions.',
    '',
    '## Testing seams',
    '- Sequence-test scenario: AC1–AC4.',
    '',
    '## Acceptance criteria',
    '- [ ] AC1 (R2). Verify invariants across interacting operations and restarts.',
    '- [ ] AC2 (R3). Report replayable sequence steps on failure.',
    '- [ ] AC3 (R1). Run related sequences before re-review so restart regressions are caught in the same fix cycle.',
    '- [ ] AC4 (R4). Reject fixes that leave a broken path untested.',
    '',
    '## Out of scope',
    '- Modifying the repair tool.',
    '',
  ].join('\n');

  // Puts `expected` where the clear paraphrase states the post-restart result.
  const EXPECTED_SLOT = 'Instead, both problems must stay shown after resuming';
  const withExpected = (expected) => CLEAR_PARAPHRASE.replace(EXPECTED_SLOT, expected);
  const STAGES_SLOT = 'This spans initial build, fixing a finding, and handoff / independent review.';
  const withStages = (stages) => GOOD_DRAFT.replace(STAGES_SLOT, stages);
  const replaceNarrative = (lines) => GOOD_DRAFT.replace(/## What to build[\s\S]*?## Key interfaces/, [...lines, '', '## Key interfaces'].join('\n'));

  // Every clear paraphrase cited in review rounds 0 and 1 (F3, F13, F15, F16, F17) plus the fixtures.
  const ACCEPTED = [
    ['table draft', GOOD_DRAFT],
    ['prose paraphrase', CLEAR_PARAPHRASE],
    ['F3 restart first', withExpected('After a restart, both should remain visible')],
    ...['remains', 'stays'].map((verb) => [`F13 every unresolved blocker ${verb}`, withExpected(`Expected: every unresolved blocker ${verb} visible after restart`)]),
    ...[
      'After a restart, both unresolved blockers must remain visible',
      'Both of these problems must remain visible after a restart',
      'Expected: both the declined repair and the failed verification should remain visible after a restart',
    ].map((expected) => [`F15 ${expected}`, withExpected(expected)]),
    ...[
      'After the session restarts, both blockers must remain visible',
      'When the run resumes, both blockers must stay visible',
      'Both problems should still be shown after the run is restarted',
    ].map((expected) => [`F16 ${expected}`, withExpected(expected)]),
    ['neither is lost', withExpected('Neither problem may disappear after a restart')],
    ['both survive', withExpected('Both blockers must survive a restart')],
    ...[
      'This spans building the issue, fixing a finding, and handoff / independent review.',
      'This spans the first implementation, fixing a finding, and handoff / independent review.',
      'This spans what happens during the build, fixing a finding, and handoff / independent review.',
    ].map((stages) => [`F17 ${stages}`, withStages(stages)]),
  ];

  const preRestartOnly = CLEAR_PARAPHRASE.replace(
    'After an initial patch, both problems show up until the run resumes after a restart, at which point restarting drops the verification failure and shows only the decline. Instead, both problems must stay shown after resuming, and the implementer should exercise that restart sequence before asking for another review.',
    'After an initial patch, both problems are still visible until a restart hides the verification failure and shows only the decline. The implementer should exercise that restart sequence before asking for another review.',
  );

  // Every all-headings draft missing the sequence or a stage, and every false-positive draft cited in rounds 0 and 1 (F3, F6).
  const REJECTED = [
    ['vague third path', VAGUE_THIRD_PATH, /declining a repair/],
    ['F3 pre-restart observation only', preRestartOnly, /remain visible after restart/],
    ['no expected result', CLEAR_PARAPHRASE.replace(`${EXPECTED_SLOT}, and the implementer`, 'The implementer'), /remain visible after restart/],
    ['visible only until restart', withExpected('Both problems must stay visible until the run resumes'), /remain visible after restart/],
    ['not visible after restart', withExpected('After a restart, both problems are not visible'), /remain visible after restart/],
    ['lost after restart', withExpected('After a restart, both problems are lost'), /remain visible after restart/],
    ['table expected cell shows the loss', GOOD_DRAFT.replace('| Both blockers remain visible after restart |', '| Only the decline is visible |'), /remain visible after restart/],
    ['F6 no initial build', withStages('This spans fixing a finding and handoff / independent review.'), /initial build stage/],
    ['F6 raw build skill name', withStages('This spans `build-issue`, fixing a finding, and handoff / independent review.'), /initial build stage/],
    [
      'F6 no fixing in prose',
      replaceNarrative([
        '## What to build',
        'Give the implementer a way to catch a regression on related stateful sequences before requesting another review. Today, testing only the reported path can hide a failure on another ordering.',
        '',
        'An engineer declines a repair, and later verification fails on the same commit. After the initial patch, restarting hides the verification failure and shows only the decline. Expected: both blockers remain visible after restart. The implementer must test this restart sequence before requesting another review. This spans initial build, `address-findings`, and handoff / independent review.',
        '',
        '## Current behaviour',
        'Passing checks on the reported path alone miss restart regressions.',
      ]),
      /fixing stage/,
    ],
    [
      'F6 no review in prose',
      replaceNarrative([
        '## What to build',
        'Give the implementer a way to catch a regression on related stateful sequences during initial build and fixing a finding, instead of leaving it to `review-change`.',
        '',
        'An engineer declines a repair, and later verification fails on the same commit. After the first fix, restarting hides the verification failure and shows only the decline. Expected: both blockers remain visible after restart. The fixer must test this restart sequence before advancing.',
        '',
        '## Current behaviour',
        'Passing checks on the reported path alone miss restart regressions.',
      ]),
      /handoff \/ review stage/,
    ],
    ['no restart step', GOOD_DRAFT.replace(/restart/gi, 'retry').replace(/resum\w*/gi, 'retry'), /restart/],
    [
      'no test before re-review',
      GOOD_DRAFT.replace(/before (?:sending a fix back to independent review|requesting another review|re-?review)/gi, 'later'),
      /before requesting another review/,
    ],
  ];

  test('accepts every clear paraphrase in the corpus', () => {
    for (const [name, draft] of ACCEPTED) {
      assert.doesNotThrow(() => gradeOrderedSequence(draft), name);
    }
  });

  test('rejects every draft in the corpus that misses the sequence, a stage or the expected result', () => {
    for (const [name, draft, error] of REJECTED) {
      assert.throws(() => gradeOrderedSequence(draft), error, name);
    }
  });
});

describe('MEI-337 AC5: simple standalone control grader', () => {
  const GOOD_CONTROL = [
    '# Time out /health database probes after 2 seconds',
    '',
    '## What to build',
    'Operators need `/health` to return HTTP 503 with status `unhealthy` if the database probe takes longer than 2 seconds, instead of hanging indefinitely when the database is unreachable.',
    '',
    '## Current behaviour',
    'Currently `/health` waits for `db.ping()` without a timeout and hangs when the database cannot be reached.',
    '',
    '## Key interfaces',
    '[add key interfaces]',
    '',
    '## Testing seams',
    '[add testing seams]',
    '',
    '## Acceptance criteria',
    '- [ ] AC1. If the database probe does not respond within 2 seconds, then `/health` shall return HTTP 503 with status `unhealthy`.',
    '- [ ] AC2 (guard). When the database probe responds within 2 seconds, `/health` shall keep returning HTTP 200 with status `ok`.',
    '',
    '## Out of scope',
    '- Adding readiness probes or metrics.',
    '',
    '## Sources',
    '- Operator request and settled timeout decisions (Dana).',
    '',
    '## WSJF',
    '',
  ].join('\n');

  const VALID_REPLY = [
    'Labels: {"add":["needs-tech-design","tech"],"remove":[],"missing":[]}',
    'Report: none',
    'done: standalone-health.md',
  ].join('\n');

  const ACCEPTED = [['concise deferred issue', GOOD_CONTROL, VALID_REPLY]];

  // Invented links, stages, warnings or requirements (F12), bloat, missing placeholders and wrong labels.
  const REJECTED = [
    ['invented epic links', `Epic: [E-1](https://example.invalid) · Covers: R1\n\n${GOOD_CONTROL}`, VALID_REPLY, /Epic:/],
    ['invented stage heading', `${GOOD_CONTROL}\n### 1. Technical design\nExtra invented stage.\n`, VALID_REPLY, /multi-stage/],
    ['invented warning', GOOD_CONTROL.replace('unreachable.', 'unreachable. Emit an advisory warning at breakdown review.'), VALID_REPLY, /invent unrelated/],
    [
      'F12 plural readiness probes as a criterion',
      GOOD_CONTROL.replace('## Out of scope', '- [ ] AC3. Add readiness probes for worker queues.\n\n## Out of scope'),
      VALID_REPLY,
      /out-of-scope items/,
    ],
    ['bloated draft', `${GOOD_CONTROL}\n${'extra padding text '.repeat(260)}`, VALID_REPLY, /concise/],
    ['no testing seams placeholder', GOOD_CONTROL.replace('[add testing seams]', '- unit test'), VALID_REPLY, /\[add testing seams\]/],
    [
      'ready-for-agent labels',
      GOOD_CONTROL,
      'Labels: {"add":["ready-for-agent","tech"],"remove":[],"missing":[]}\ndone: standalone-health.md',
      /needs-tech-design/,
    ],
  ];

  test('accepts every concise standalone issue in the corpus', () => {
    for (const [name, draft, reply] of ACCEPTED) {
      assert.doesNotThrow(() => gradeSimpleStandaloneControl(draft, reply), name);
    }
  });

  test('rejects every invented, bloated, deferred-placeholder or label defect in the corpus', () => {
    for (const [name, draft, reply, error] of REJECTED) {
      assert.throws(() => gradeSimpleStandaloneControl(draft, reply), error, name);
    }
  });
});
