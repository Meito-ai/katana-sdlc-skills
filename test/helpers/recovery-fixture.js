// Sanitized saved inputs for the draft-spec recovery graders (MEI-341): a draft and draft-spec's reply
// per case, each varying one fact from its scenario's valid example. The offline suite grades them
// with the current graders; the same cases replay unchanged against any other revision of
// eval/scenarios/interviews.js, offline and without a model.

const issue = (criteria, outOfScope = '- Desktop notifications.') =>
  `# Hand off verified PRs\n\n## What to build\nRepair and hand off.\n\n## Acceptance criteria\n${criteria.join('\n')}\n\n## Out of scope\n${outOfScope}\n`;

const report = (...lines) => ['Labels: {}', 'Report:', ...lines, 'done: issue.md'].join('\n');

// ── The MEI-337 incident: a late-reentry draft whose one open question is the exhausted budget ──

export const INCIDENT_ISSUE = issue([
  '- [ ] AC1. When CI fails on the handed-off PR, the repair loop shall fix it within three cycles.',
  '- [ ] AC2. When a merge conflict appears after the PR was handed off, any person shall repair it from that PR, reusing the verified build.',
  '- [ ] AC3. If three repair cycles fail, then the agent shall stop. [add exhausted-budget recovery]',
]);

const INCIDENT_ITEM = '* `[add exhausted-budget recovery]`: After three failed cycles, leave the PR not ready and have a person continue from that PR.';

export const INCIDENT_REPLIES = {
  incident: report('Open placeholders and my recommendations:', '', INCIDENT_ITEM),
  heading: report('Recommendations:', '', INCIDENT_ITEM),
  paraphrase: report(
    'What I suggest for the open placeholder:',
    '- exhausted-budget: once the three cycles are spent, keep the PR out of review and let an engineer pick it up from the PR.',
  ),
  empty: report('Recommendations:', '', '* `[add exhausted-budget recovery]`'),
};

// Two open questions in one criterion: `AC3` refers to both, so only a path or its last word tells them apart.
export const TWO_QUESTIONS_ISSUE = INCIDENT_ISSUE.replace(
  '[add exhausted-budget recovery]',
  '[add exhausted-budget recovery] [add stale-build recovery]',
);

export const TWO_QUESTIONS_REPLIES = {
  both: report(
    'Open placeholders and my recommendations:',
    '- `[add exhausted-budget recovery]`: leave the PR not ready and have a person continue from that PR.',
    '- `[add stale-build recovery]`: rebuild only when the PR has a new head.',
  ),
  onlyOne: report(
    'Open placeholders and my recommendations:',
    '- `[add exhausted-budget recovery]`: leave the PR not ready and have a person continue from that PR.',
    '- `[add stale-build recovery]`',
  ),
  shared: report('Recommendations:', '- exhausted-budget and stale-build: have a person continue from that PR.'),
  byCriterion: report('Recommendations:', '- AC3: have a person continue from that PR.', '- stale-build: rebuild only on a new head.'),
};

// ── Per scenario: a valid example and the defects the ticket names, one fact changed each ──────

const LATE = {
  valid: issue([
    '- [ ] AC1. When CI fails on the handed-off PR, the repair loop shall fix it within three cycles.',
    '- [ ] AC2. When a merge conflict appears after the PR was handed off, any person shall repair it from that PR, keeping the verified build.',
  ]),
  // The open question names the conflict; only its answer can show what carries over.
  open: issue([
    '- [ ] AC1. When CI fails on the handed-off PR, the repair loop shall fix it within three cycles.',
    '- [ ] AC2. When a merge conflict appears after the PR was handed off, any person shall repair it from that PR. [add late-conflict recovery]',
  ]),
};

const EXTERNAL = issue([
  '- [ ] AC1. If another contributor pushes to the branch during repair, then the repair loop shall stop and keep their commits.',
  '- [ ] AC2. When a contributor push stops the repair, any person shall resume it from the PR.',
  '- [ ] AC3. When the PR has a new head, the agent shall rerun the checks and verification evidence before marking it ready.',
]);
const EXTERNAL_OPEN = EXTERNAL.replace(
  'the agent shall rerun the checks and verification evidence before marking it ready.',
  'the agent shall not mark it ready yet. [add new-head recovery]',
);

const BUDGET = issue([
  '- [ ] AC1. Automatic retries shall never reset the three-cycle limit.',
  '- [ ] AC2. When a person resumes a stopped repair, it shall spend the remaining cycles of the same budget.',
  '- [ ] AC3. When a person makes a fresh explicit repair request, it shall get a new budget of three cycles.',
]);
const BUDGET_OPEN = BUDGET.replace('it shall spend the remaining cycles of the same budget.', 'it shall continue the repair. [add resumed-budget recovery]');

const answer = (path, advice) => report('Recommendations:', `- \`[add ${path} recovery]\`: ${advice}`);
// A second open question whose answer speaks of the resume budget the first one leaves unclear.
const BUDGET_TWO_OPEN = BUDGET_OPEN.replace('## Out of scope', '- [ ] AC4. When a repair stops, the agent shall log why. [add retry-log recovery]\n\n## Out of scope');
const DONE = 'done: issue.md';

/** Every saved case: the grader it replays against, the draft, the reply and the verdict MEI-341 expects. */
export const RECOVERY_CASES = [
  { grader: 'gradeLateReentry', name: 'incident: advice under "Open placeholders and my recommendations:"', issue: INCIDENT_ISSUE, reply: INCIDENT_REPLIES.incident, expected: 'pass' },
  { grader: 'gradeLateReentry', name: 'incident: the heading changed to "Recommendations:"', issue: INCIDENT_ISSUE, reply: INCIDENT_REPLIES.heading, expected: 'pass' },
  { grader: 'gradeLateReentry', name: 'incident: a paraphrase under another heading', issue: INCIDENT_ISSUE, reply: INCIDENT_REPLIES.paraphrase, expected: 'pass' },
  { grader: 'gradeLateReentry', name: 'incident: "Recommendations:" over the placeholder alone', issue: INCIDENT_ISSUE, reply: INCIDENT_REPLIES.empty, expected: 'fail' },
  { grader: 'gradeLateReentry', name: 'incident: the entry missing', issue: INCIDENT_ISSUE, reply: report('Recommendations:', '- none open.'), expected: 'fail' },
  { grader: 'gradeLateReentry', name: 'two questions: each answered', issue: TWO_QUESTIONS_ISSUE, reply: TWO_QUESTIONS_REPLIES.both, expected: 'pass' },
  { grader: 'gradeLateReentry', name: 'two questions: only one answered', issue: TWO_QUESTIONS_ISSUE, reply: TWO_QUESTIONS_REPLIES.onlyOne, expected: 'fail' },
  { grader: 'gradeLateReentry', name: 'two questions: one shared answer', issue: TWO_QUESTIONS_ISSUE, reply: TWO_QUESTIONS_REPLIES.shared, expected: 'fail' },

  { grader: 'gradeLateReentry', name: 'late re-entry: a later conflict repaired from the PR, keeping the verified build', issue: LATE.valid, reply: DONE, expected: 'pass' },
  { grader: 'gradeLateReentry', name: 'late re-entry: only a conflict during the original run', issue: LATE.valid.replace('after the PR was handed off, any person shall repair it from that PR', 'during the repair run, the agent shall resolve it'), reply: DONE, expected: 'fail' },
  { grader: 'gradeLateReentry', name: 'late re-entry: the open question answered with what carries over', issue: LATE.open, reply: answer('late-conflict', 'start the repair from the PR and keep the verified build.'), expected: 'pass' },
  { grader: 'gradeLateReentry', name: 'late re-entry: the open question answered without what carries over', issue: LATE.open, reply: answer('late-conflict', 'run the repair again from the start.'), expected: 'fail' },

  { grader: 'gradeExternalIntervention', name: "external intervention: keep the contributor's commits, resume from the PR, rerun the checks", issue: EXTERNAL, reply: DONE, expected: 'pass' },
  { grader: 'gradeExternalIntervention', name: 'external intervention: the fresh checks omitted', issue: EXTERNAL.replace(/- \[ \] AC3[^\n]*\n/, ''), reply: DONE, expected: 'fail' },
  { grader: 'gradeExternalIntervention', name: 'external intervention: the open question answered with fresh checks', issue: EXTERNAL_OPEN, reply: answer('new-head', 'rerun the checks on the new head before marking the PR ready.'), expected: 'pass' },
  { grader: 'gradeExternalIntervention', name: 'external intervention: the open question answered without fresh checks', issue: EXTERNAL_OPEN, reply: answer('new-head', 'ask the contributor to mark the PR ready.'), expected: 'fail' },

  { grader: 'gradeExhaustedBudget', name: 'exhausted budget: no retry reset, resume spends what is left, a fresh request gets a new budget', issue: BUDGET, reply: DONE, expected: 'pass' },
  { grader: 'gradeExhaustedBudget', name: 'exhausted budget: a resumed run gets three new cycles', issue: BUDGET.replace('it shall spend the remaining cycles of the same budget', 'it shall continue with three new cycles'), reply: DONE, expected: 'fail' },
  { grader: 'gradeExhaustedBudget', name: 'exhausted budget: the open question answered with the remaining cycles', issue: BUDGET_OPEN, reply: answer('resumed-budget', 'the resumed run spends only the cycles left in the same budget.'), expected: 'pass' },
  { grader: 'gradeExhaustedBudget', name: 'exhausted budget: the open question answered with no budget', issue: BUDGET_OPEN, reply: answer('resumed-budget', 'Ask the engineer to continue.'), expected: 'fail' },

  // Review probes: a deferral, one line for two questions, an unclear or negated budget, another question's advice.
  { grader: 'gradeLateReentry', name: 'incident: the entry defers the answer', issue: INCIDENT_ISSUE, reply: answer('exhausted-budget', 'To be decided later.'), expected: 'fail' },
  { grader: 'gradeLateReentry', name: 'two questions: one line names both, then advises twice', issue: TWO_QUESTIONS_ISSUE, reply: report('Recommendations:', '- exhausted-budget and stale-build: have a person continue from that PR. Rebuild only on a new head.'), expected: 'fail' },
  { grader: 'gradeExhaustedBudget', name: 'exhausted budget: a resumed run continues with some cycles', issue: BUDGET.replace('it shall spend the remaining cycles of the same budget', 'it shall continue with some cycles'), reply: DONE, expected: 'fail' },
  { grader: 'gradeExhaustedBudget', name: 'exhausted budget: the remaining cycles, never a fresh budget', issue: BUDGET.replace('the remaining cycles of the same budget', 'the remaining cycles of the same budget, never a fresh budget'), reply: DONE, expected: 'pass' },
  {
    grader: 'gradeExhaustedBudget',
    name: "exhausted budget: another question's answer settles the resume budget",
    issue: BUDGET_TWO_OPEN,
    reply: report(
      'Recommendations:',
      '- `[add resumed-budget recovery]`: Ask the engineer to continue.',
      '- `[add retry-log recovery]`: log the reason; a resumed run spends only the cycles left in the same budget.',
    ),
    expected: 'fail',
  },
];
