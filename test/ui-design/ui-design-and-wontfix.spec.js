import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { read, skill, withSiblings } from '../helpers/skill-text.js';

// MEI-264: the two calls only a person makes. A UI design that is missing is labelled `needs-ui-design` and
// stops the build, not the slicing (R19 to R22); work that will not be done is closed as `wontfix`, and only a
// person decides it (R24, R25).
const flat = (text) => text.replace(/\s+/g, ' ');
const all = (path) => flat(withSiblings(path));

const BUILD_UP_SPEC = 'sdlc/flows/build-up-spec';
const SLICE_SPEC = 'sdlc/flows/slice-spec';
const BUG_INTAKE = 'sdlc/flows/bug-intake';

describe('AC1 (R19): build-up-spec labels an item whose UI design is needed', () => {
  const branches = flat(read(`${BUILD_UP_SPEC}/branches.md`));

  test('grilling has a "UI design" branch with three answers', () => {
    assert.match(branches, /\*\*UI design\*\*/);
    for (const answer of ['settled (<link>)', 'needed', 'none']) {
      assert.ok(branches.includes(`\`${answer}\``), `no ${answer} answer`);
    }
  });

  test('the answer is written to decisions as `Does this need a UI design? -> <answer>`', () => {
    assert.ok(branches.includes('`Does this need a UI design? -> <answer>`'));
  });

  test('`needed` labels the item `needs-ui-design`, through the drafting skill\'s label plan', () => {
    const everything = all(BUILD_UP_SPEC);
    assert.match(everything, /`needed`[^.]*`needs-ui-design`/);
    assert.match(skill(BUILD_UP_SPEC).section('5. Draft the item'), /`ui-design`|UI design/i);
  });

  test('both drafting skills pass the answer to the label plan as --ui-design', () => {
    for (const draft of ['draft-issue', 'draft-prd']) {
      const text = flat(read(`sdlc/atomic/${draft}/SKILL.md`));
      assert.match(text, /--ui-design <yes\|no>/, `${draft} does not pass --ui-design`);
      assert.match(text, /`Does this need a UI design\? -> needed`/, `${draft} does not read the decision`);
    }
  });

  test('the epic keeps slicing: needs-ui-design never stops the hand-off to slice-spec', () => {
    assert.match(flat(read(`${BUILD_UP_SPEC}/epic.md`)), /not labelled `needs-tech-design`/);
    assert.doesNotMatch(flat(read(`${BUILD_UP_SPEC}/epic.md`)), /not labelled `needs-ui-design`/);
  });
});

describe('AC2 (R20): slice-spec labels a UI ticket of an epic that needs a UI design', () => {
  test('draft-slices marks each slice `UI: yes | no`', () => {
    const slices = skill('sdlc/atomic/draft-slices');
    assert.match(slices.section('Breakdown'), /\*\*UI\*\*: `yes` or `no`/);
    assert.match(slices.section('Coverage, seams and value'), /\*\*UI\*\*/);
  });

  test('step 5 points to ui-design.md while the epic is labelled needs-ui-design', () => {
    assert.match(skill(SLICE_SPEC).section('5. Write the tickets'), /labelled `needs-ui-design`[^.]*\[ui-design\.md\]\(ui-design\.md\)/);
  });

  test('slice-spec records the epic\'s UI design need in the decisions file before drafting the tickets', () => {
    const uiDesign = flat(read(`${SLICE_SPEC}/ui-design.md`));
    assert.match(uiDesign, /Append `Does this need a UI design\? -> needed \(the epic is labelled needs-ui-design\)`, whatever an earlier line says/);
  });

  test('a ticket whose entry reads `UI: yes` is labelled, and a `UI: no` ticket is not', () => {
    const uiDesign = flat(read(`${SLICE_SPEC}/ui-design.md`));
    assert.match(uiDesign, /`needs-ui-design` to a ticket whose entry reads `UI: yes`/);
    assert.match(uiDesign, /`UI: no` ticket does not get it/);
  });

  test('draft-issue labels a slice only when its entry says `UI: yes`', () => {
    const text = flat(read('sdlc/atomic/draft-issue/SKILL.md'));
    assert.match(text, /`UI: yes`/);
  });

  test('a ticket labelled needs-ui-design is published with it beside its readiness label, and reported', () => {
    const uiDesign = flat(read(`${SLICE_SPEC}/ui-design.md`));
    assert.match(uiDesign, /publishes a `needs-ui-design` ticket with that label beside its readiness label/);
    assert.match(uiDesign, /the report lists these tickets/);
  });
});

describe('AC3 and AC4 (R21): check-ready blocks the build, not the slicing', () => {
  const ready = skill('sdlc/atomic/check-ready');

  test('AC3: an issue labelled needs-ui-design is `blocked: needs ui design`', () => {
    assert.ok(ready.section('Results').includes('`blocked: needs ui design`'));
    assert.match(ready.section('Blockers'), /issue labelled `needs-ui-design`[^.]*`blocked: needs ui design`/);
  });

  test('AC3: label-map may name needs-ui-design', () => {
    assert.match(ready.section('Inputs'), /`needs-ui-design`/);
  });

  test('AC4 (guard): an epic so labelled is not blocked from slicing', () => {
    assert.match(ready.section('An epic with no children'), /`needs-ui-design`[^.]*never blocks slicing|does not block slicing/);
  });
});

describe('AC5 (R22): triage-request ends blocked on it, like an open blocker', () => {
  const triage = skill('sdlc/atomic/triage-request');

  test('the results list `blocked: needs ui design`', () => {
    assert.ok(triage.section('Results').includes('`needs ui design`'));
  });

  test('the decision table ends the run on readiness `needs ui design` instead of routing', () => {
    const table = triage.section('Decision table');
    const row = table.match(/\| 9 \|[^|]*\|[^|]*\|/)?.[0] ?? '';
    assert.match(row, /needs ui design/);
    assert.match(row, /`blocked: needs ui design`/);
  });

  test('it is one of the readiness results that decide a route by themselves', () => {
    assert.match(triage.section('Facts'), /`needs ui design`[^.]*open blocker|open blocker[^.]*`needs ui design`/);
  });
});

describe('AC6 (R24): a person\'s wontfix is a reason comment, then a close', () => {
  test('build-up-spec ends an interview the user decides will not be done, as wontfix', () => {
    const skillText = flat(read(`${BUILD_UP_SPEC}/SKILL.md`));
    assert.match(skillText, /\[wontfix\.md\]\(wontfix\.md\)/);
    const wontfix = flat(read(`${BUILD_UP_SPEC}/wontfix.md`));
    assert.match(wontfix, /user decides[^.]*will not be done/i);
    assert.match(wontfix, /reason as a comment \(\*\*Comment\*\*\)/);
    assert.match(wontfix, /`wontfix`/);
    assert.match(wontfix, /close/i);
  });

  test('build-up-spec never takes its own recommendation for the decision', () => {
    assert.match(flat(read(`${BUILD_UP_SPEC}/wontfix.md`)), /never a `\(provisional\)` answer|only the user/i);
  });

  test('bug-intake ends the same way when the answer to its inquiry confirms the behaviour is intended', () => {
    const inquiry = flat(read(`${BUG_INTAKE}/inquiry.md`));
    assert.match(inquiry, /answer to the inquiry confirms[^.]*intended/i);
    assert.match(inquiry, /reason as a comment \(\*\*Comment\*\*\)/);
    assert.match(inquiry, /`wontfix`/);
    assert.match(flat(read(`${BUG_INTAKE}/resuming.md`)), /intended[^.]*\[inquiry\.md\]|\[inquiry\.md\][^.]*intended|`wontfix`/);
  });

  test('bug-intake\'s step 6 points to the intended-behaviour ending', () => {
    assert.match(skill(BUG_INTAKE).section('6. Ask what is missing'), /confirms the behaviour is intended[^.]*\[inquiry\.md\]/);
  });

  test('the new labels are offered and reported', () => {
    const tracker = flat(read('setup-katana-skills/tracker.md'));
    for (const label of ['needs-ui-design', 'wontfix']) assert.ok(tracker.includes(`\`${label}\``), label);
  });
});

describe('AC7 (R25, guard): intake and triage-request never close an item as wontfix', () => {
  test('intake says so, and closes only a duplicate', () => {
    const intake = flat(read('sdlc/flows/intake/SKILL.md'));
    assert.match(intake, /never closes an item as `wontfix`/);
  });

  test('triage-request has no wontfix route, and says it never closes as wontfix', () => {
    const triage = skill('sdlc/atomic/triage-request');
    assert.match(triage.text, /never closes an item as `wontfix`/);
    assert.doesNotMatch(triage.section('Decision table'), /wontfix/);
  });
});

describe('AC8 (R19): setup-katana-skills writes the designer rule', () => {
  const block = flat(read('setup-katana-skills/agents-block.md'));

  test('the katana block tells a designer to attach the design under `## Sources` and remove the label', () => {
    assert.match(block, /`needs-ui-design`.*`## Sources`.* removes the label/);
    assert.match(block, /attach[^.]*design/i);
  });

  test('the rule is written with the Backlog items, kept when any skill that labels items is chosen', () => {
    // The template's headings come last: the table above it names the same subsections.
    const rule = block.lastIndexOf('needs-ui-design');
    assert.ok(rule > block.lastIndexOf('### Backlog items'), 'the rule is not under Backlog items');
    assert.ok(rule < block.lastIndexOf('### Implementation'), 'the rule is past Backlog items');
  });
});
