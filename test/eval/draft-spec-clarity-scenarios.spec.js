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

  // The breakdown-review bullet and AC3 with one warning fact left out, so the draft keeps every heading.
  const SLICING_BULLET = /^- \*\*Spec slicing \(breakdown review\)\*\*:.*$/m;
  const AC3_LINE = /^- \[ \] AC3 \(R18\)\..*$/m;
  const NEUTRAL_AC3 =
    '- [ ] AC3 (R18). When a proposed slice is large at breakdown review, `draft-slices` shall show a sizing warning.';
  const WARNING_PARTS = {
    trigger: 'Katana flags any ticket expected to have 11 or more acceptance criteria',
    reason: ' because it may be too large to build and verify in one session.',
    options: ' It recommends keeping related cases together or splitting independent work. The reviewer can accept the recommendation or adjust the breakdown.',
    nonBlocking: ' The count alone never blocks progress or forces a split.',
  };
  const sizingDraft = (parts = {}) => {
    const p = { ...WARNING_PARTS, ...parts };
    const bullet = `- **Spec slicing (breakdown review)**: when a reviewer inspects proposed tickets, ${p.trigger}${p.reason}${p.options}${p.nonBlocking}`;
    return GOOD_DRAFT.replace(SLICING_BULLET, bullet).replace(AC3_LINE, NEUTRAL_AC3);
  };

  // Representative clear drafts: the fixture-style draft, a prose paraphrase, and the issue's own example wording.
  const ACCEPTED = [
    ['good draft', GOOD_DRAFT],
    ['clear paraphrase', CLEAR_PARAPHRASE],
    [
      'issue example wording',
      sizingDraft({
        options: ' It recommends keeping related cases together or shows how to split independent work. You can accept the recommendation or adjust the breakdown.',
        nonBlocking: ' The count alone never forces a split.',
      }),
    ],
    // Plain synonyms for the choice and the non-blocking status.
    ...[
      ' The reviewers can accept the recommendation or adjust the breakdown.',
      ' The reviewer is free to follow that advice or adjust the breakdown.',
      " Whether to follow the recommendation or adjust the breakdown is the reviewer's call.",
      ' The reviewer decides whether to split the ticket or keep it as one.',
      ' The reviewer can split the ticket or keep it whole.',
    ].map((options) => [`choice: ${options.trim()}`, sizingDraft({ options })]),
    // The reason given only in AC3's own wording (F48).
    ['reason: one-session limits', sizingDraft({ reason: '.' }).replace(NEUTRAL_AC3, GOOD_DRAFT.match(AC3_LINE)[0])],
    ...[" Warnings don't block progress.", ' The warning is not a hard block.', ' Katana does not split the ticket or block progress.'].map((nonBlocking) => [
      `non-blocking: ${nonBlocking.trim()}`,
      sizingDraft({ nonBlocking }),
    ]),
  ];

  // Every heading kept, one required fact missing.
  const REJECTED = [
    ['headings-only stub', HEADINGS_ONLY_STUB, /./],
    [
      'no technical design stage',
      GOOD_DRAFT.replace('miss order-sensitive state interactions during design, ', '')
        .replace(/- \*\*Technical design\*\*:[^\n]*\n/, '')
        .replace('Design triage can miss order-dependent interactions, ', ''),
      /technical design stage/,
    ],
    [
      'no PR review stage',
      GOOD_DRAFT.replace(', or be left guessing why the agent chose a fix during PR review', '')
        .replace(/- \*\*Implementation and PR review\*\*:[^\n]*\n/, '')
        .replace(', and PR descriptions omit rationale for significant in-scope choices', ''),
      /implementation \/ PR review stage/,
    ],
    ['no comparison with today', GOOD_DRAFT.replace('Today, engineers', 'Engineers'), /compared with today/],
    // A raw skill name is not a plain-language stage (F51, F52).
    [
      'PR review stage only as a raw skill name',
      GOOD_DRAFT.replace(', or be left guessing why the agent chose a fix during PR review', '')
        .replace(/- \*\*Implementation and PR review\*\*:[^\n]*\n/, '- open-pr is unchanged here.\n')
        .replace(', and PR descriptions omit rationale for significant in-scope choices', ''),
      /implementation \/ PR review stage/,
    ],
    [
      'slicing stage only as a raw skill name',
      GOOD_DRAFT.replace(' at slicing', '')
        .replace('**Spec slicing (breakdown review)**: when a reviewer inspects proposed tickets,', '**draft-slices**: when a reviewer inspects the plan,')
        .replace('slicing gives no sizing warning', 'draft-slices gives no sizing warning')
        .replace('or adjust the breakdown', 'or adjust the plan'),
      /slicing \/ breakdown review stage/,
    ],
    [
      'flat interfaces',
      GOOD_DRAFT.replace(
        /## Key interfaces[\s\S]*?## Coupling/,
        '## Key interfaces\n- `triage-tech-design`: state checks.\n- `draft-slices`: sizing check.\n- `open-pr`: decisions block.\n\n## Coupling',
      ),
      /existing interfaces/,
    ],
    ['no trigger', sizingDraft({ trigger: 'Katana flags any large ticket' }), /trigger/],
    ['no reason', sizingDraft({ reason: '.' }), /why it matters/],
    ['no recipient options', sizingDraft({ options: ' The reviewer decides.' }), /what the recipient can do/],
    // The warning's own keep-or-split recommendation is not what the recipient can do (F45).
    [
      'recipient options only as the recommendation in AC3',
      sizingDraft({ options: ' The reviewer decides.' }).replace(NEUTRAL_AC3, GOOD_DRAFT.match(AC3_LINE)[0]),
      /what the recipient can do/,
    ],
    [
      'recipient options only as the slicing rule in AC2',
      sizingDraft({ options: ' The reviewer decides.' }).replace(
        'shall separate independent behaviours and keep interacting sequences together.',
        'shall split independent behaviours or keep interacting sequences together.',
      ),
      /what the recipient can do/,
    ],
    ['no non-blocking statement', sizingDraft({ nonBlocking: '' }), /does not block progress/],
    // A negated stop or block about something other than progress or a split is not the statement (F44).
    ...[
      ['Today, engineers', "Today, breakdown review doesn't stop oversized tickets, and engineers"],
      ['shall flag the unresolved choice as significant.', 'shall flag the unresolved choice as significant without stopping the design.'],
      ['in the PR description for the reviewer.', "in the PR description so reviewers don't have to stop and ask the agent why."],
    ].map(([from, to]) => [`non-blocking only about another stage: ${to}`, sizingDraft({ nonBlocking: '' }).replace(from, to), /does not block progress/]),
    [
      'no reviewer choice',
      sizingDraft({ options: ' It recommends keeping related cases together or splitting independent work. Katana can accept the recommendation.' }),
      /leaves the choice/,
    ],
  ];

  test('accepts each representative clear draft', () => {
    for (const [name, draft] of ACCEPTED) {
      assert.doesNotThrow(() => gradeMultiStageWarning(draft), name);
    }
  });

  test('rejects a draft with every heading but one missing fact', () => {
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

  const STAGES_SLOT = 'This spans initial build, fixing a finding, and handoff / independent review.';
  const withStages = (stages) => GOOD_DRAFT.replace(STAGES_SLOT, stages);
  const EXPECTED_ROW = '| Decline -> verification fails -> restart | Only the decline is visible (restart hides the verification failure) | Both blockers remain visible after restart |';
  const withRestartRow = (row) => GOOD_DRAFT.replace(EXPECTED_ROW, row);

  // Representative clear drafts: the table draft, a prose paraphrase, and the issue's own AC3 wording.
  const ACCEPTED = [
    ['table draft', GOOD_DRAFT],
    ['prose paraphrase', CLEAR_PARAPHRASE],
    [
      'issue example wording',
      GOOD_DRAFT.replace(
        /\| Sequence \|[\s\S]*?\n\n/,
        'The first fix shows both problems until a restart hides the failure. Both should remain visible after restart.\n\n',
      ),
    ],
    ...['After the session restarts, both blockers must remain visible', 'When the run resumes, both blockers must stay visible'].map((expected) => [
      `expected: ${expected}`,
      CLEAR_PARAPHRASE.replace('Instead, both problems must stay shown after resuming', expected),
    ]),
  ];

  // Every heading kept, one required fact missing.
  const REJECTED = [
    ['vague third path', VAGUE_THIRD_PATH, /declining a repair/],
    ['no initial build stage', withStages('This spans fixing a finding and handoff / independent review.'), /initial build stage/],
    ['build stage only as a skill name', withStages('This spans `build-issue`, fixing a finding, and handoff / independent review.'), /initial build stage/],
    // A raw, unquoted skill name is not a plain-language stage either (F49, F50).
    [
      'fixing stage only as a raw skill name',
      withStages('This spans initial build, address-findings, and handoff / independent review.')
        .replace('The fixer must test', 'The engineer must test')
        .replace('Passing checks on the reported path alone', 'Passing checks on one path alone'),
      /fixing stage/,
    ],
    [
      'review stage only as a raw skill name',
      withStages('This spans initial build, fixing a finding, and review-change.')
        .replace('before sending a fix back to independent review', 'early')
        .replace('before requesting another review', 'before advancing'),
      /handoff \/ review stage/,
    ],
    [
      'no fixing stage',
      withStages('This spans initial build and handoff / independent review.')
        .replace('The fixer must test', 'The engineer must test')
        .replace('Passing checks on the reported path alone', 'Passing checks on one path alone'),
      /fixing stage/,
    ],
    [
      'no review stage',
      withStages('This spans initial build and fixing a finding.')
        .replace('before sending a fix back to independent review', 'early')
        .replace('before requesting another review', 'before advancing'),
      /handoff \/ review stage/,
    ],
    [
      'no declined repair',
      GOOD_DRAFT.replace('An engineer declines a repair, and later', 'Later,')
        .replace(/\| Decline -> /g, '| Start -> ')
        .replace('after a declined repair and', 'after a'),
      /declining a repair/,
    ],
    ['no verification failure', GOOD_DRAFT.replace(/verification fail\w*/gi, 'checks run'), /verification failing/],
    ['no restart step', GOOD_DRAFT.replace(/restart/gi, 'retry').replace(/resum\w*/gi, 'retry'), /restart/],
    [
      'no observed failure',
      withRestartRow('| Decline -> verification fails -> restart | Not yet checked | Both blockers remain visible after restart |'),
      /observed failure/,
    ],
    [
      'no expected result',
      withRestartRow('| Decline -> verification fails -> restart | Only the decline is visible (restart hides the verification failure) | Not yet decided |'),
      /remain visible after restart/,
    ],
    // A state that lasts only until the restart is the observed result, not the expected one (F57).
    ...['Both blockers stay visible after the fix until a restart.', 'Both problems remain visible after the fix, until restart hides one.'].map((preRestart) => [
      `expected only before restart: ${preRestart}`,
      withRestartRow('| Decline -> verification fails -> restart | Only the decline is visible (restart hides the verification failure) | Not yet decided |').replace(
        'The rule is that every unresolved blocker for this commit must stay visible.',
        preRestart,
      ),
      /remain visible after restart/,
    ]),
    [
      'no test before re-review',
      GOOD_DRAFT.replace(/before (?:sending a fix back to independent review|requesting another review|re-?review)/gi, 'later'),
      /before requesting another review/,
    ],
    [
      'tested only before the first review',
      GOOD_DRAFT.replace(/before (?:sending a fix back to independent review|requesting another review|re-?review)/gi, 'later').replace(
        '`build-issue` shall test invariants across interacting and restart sequences.',
        '`build-issue` shall record invariants and add sequence tests before the first review.',
      ),
      /before requesting another review/,
    ],
  ];

  test('accepts each representative clear draft', () => {
    for (const [name, draft] of ACCEPTED) {
      assert.doesNotThrow(() => gradeOrderedSequence(draft), name);
    }
  });

  test('rejects a draft with every heading but one missing fact', () => {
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
