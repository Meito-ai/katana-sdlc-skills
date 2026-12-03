import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The design-deferred run is prose the agent follows. These checks keep each
// of its rules in the step that applies it.

// The design placeholders, as MEI-194 names them.
const DESIGN_PLACEHOLDERS = ['[add testing seams]', '[add implementation decisions]', '[add key interfaces]'];

const read = (path) => readFileSync(new URL(`../../src/skills/sdlc/flows/${path}`, import.meta.url), 'utf8');
const readAtomic = (path) => readFileSync(new URL(`../../src/skills/sdlc/atomic/${path}`, import.meta.url), 'utf8');

/** A `## <n>. <title>` step of a SKILL.md, up to the next `## ` heading. */
function step(markdown, title) {
  const start = markdown.indexOf(`\n## ${title}`);
  assert.notEqual(start, -1, `no "## ${title}" step`);
  const end = markdown.indexOf('\n## ', start + 1);
  return markdown.slice(start, end === -1 ? undefined : end);
}

const BUILD_UP_SPEC = read('build-up-spec/SKILL.md');
const SLICE_SPEC = read('slice-spec/SKILL.md');

describe('build-up-spec with design deferred', () => {
  test('passes the deferral to the drafting skill, which writes every design placeholder', () => {
    assert.match(step(BUILD_UP_SPEC, '5. Draft the item'), /`deferred` set to `yes` in a design-deferred run/);
    const drafted = readAtomic('draft-prd/SKILL.md') + readAtomic('draft-issue/SKILL.md');
    for (const placeholder of DESIGN_PLACEHOLDERS) assert.ok(drafted.includes(`\`${placeholder}\``), placeholder);
  });

  test('skips the Interfaces branch while grilling', () => {
    assert.match(step(BUILD_UP_SPEC, '4. Grill'), /\*\*Interfaces\*\*[^\n]*design is deferred[^\n]*skip/i);
  });

  test('decides the deferral while reading the input', () => {
    assert.match(step(BUILD_UP_SPEC, '1. Read the input'), /design-deferred/i);
  });

  test('labels the item with the drafting skill\'s labels.mjs plan, passing the deferral on', () => {
    for (const skill of ['draft-prd', 'draft-issue']) {
      assert.match(readAtomic(`${skill}/SKILL.md`), /scripts\/labels\.mjs plan[^`]*--deferred <yes\|no>/, skill);
    }
    assert.match(step(BUILD_UP_SPEC, '5. Draft the item'), /`labels` at `<run>\/labels\.json`/);
    assert.match(step(BUILD_UP_SPEC, '8. Preview and publish'), /Read the plan the drafting skill wrote to `<run>\/labels\.json`/);
  });

  test('stops a needs-design item before offering to slice it', () => {
    const publish = step(BUILD_UP_SPEC, '8. Preview and publish');
    assert.ok(publish.indexOf('`/build-up-spec <item id>`') < publish.indexOf('slice it now?'));
  });
});

// The checks an earlier run missed: a release bump that broke the knowledge
// base's bump table, and a new skill consumers would not receive.
describe('build-up-spec grounding and rollout', () => {
  test('grills a Rollout branch that settles the release impact', () => {
    assert.match(step(BUILD_UP_SPEC, '4. Grill'), /\*\*Rollout\*\*[\s\S]*release\s+or\s+compatibility\s+rules/);
  });

  test('grounds every statement before the preview, and the preview shows the corrections', () => {
    for (const skill of ['draft-prd', 'draft-issue']) {
      assert.match(readAtomic(`${skill}/SKILL.md`), /### 6\. Ground/, `${skill} does not ground`);
    }
    const publish = step(BUILD_UP_SPEC, '8. Preview and publish');
    assert.match(publish, /1\. \*\*Ground\.\*\*/);
    assert.ok(publish.indexOf('**Ground.**') < publish.indexOf('**Preview.**'));
    assert.match(publish, /\*\*Preview\.\*\*[\s\S]*corrections\s+grounding made/);
  });
});

// The user is asked in grilling's rounds and in the preview, nowhere between.
describe('build-up-spec asks in two places', () => {
  test('steps 1 to 3 queue their questions for grilling\'s first round', () => {
    for (const title of ['1. Read the input', '2. Survey the area']) {
      assert.match(step(BUILD_UP_SPEC, title), /grilling's first round/, title);
    }
    assert.match(step(BUILD_UP_SPEC, '3. Restate'), /grilling's first round opens with\s+this list/);
    assert.match(step(BUILD_UP_SPEC, '4. Grill'), /\*\*first round\*\*/);
  });

  test('drafts requirements and framing without a round of their own', () => {
    assert.doesNotMatch(step(BUILD_UP_SPEC, '5. Draft the item'), /confirm it with the user/);
    assert.match(step(BUILD_UP_SPEC, '5. Draft the item'), /`decision needed`: keep the question, its options and its recommendation for step 8's preview/);
    assert.match(step(BUILD_UP_SPEC, '6. Frame the outcome'), /`decision needed`: keep the question, its options and its recommendation for\s+step 8's preview/);
  });

  test('routes a preview edit back to the step that owns it', () => {
    const publish = step(BUILD_UP_SPEC, '8. Preview and publish');
    assert.match(publish, /An edit goes back to the step that owns it/);
    assert.match(publish, /publishing creates it/);
  });
});

// MEI-226: the atomic skills each step runs, the run folder and the decisions file (R6 to R9, R36).
describe('build-up-spec runs the atomic skills', () => {
  test('R36: each step runs its atomic skill', () => {
    for (const [title, name] of [
      ['2. Survey the area', 'survey-area'],
      ['3. Restate', 'restate-input'],
      ['5. Draft the item', 'draft-prd'],
      ['5. Draft the item', 'draft-issue'],
      ['6. Frame the outcome', 'outcome-framing'],
      ['7. Score WSJF', 'wsjf'],
    ]) {
      assert.match(step(BUILD_UP_SPEC, title), new RegExp(`run\\s+\`${name}\``, 'i'), `${title} does not run ${name}`);
    }
  });

  test('R5, R12: a bug given as an idea stops on restate-input\'s blocked result', () => {
    assert.match(step(BUILD_UP_SPEC, '3. Restate'), /`blocked: not a feature`: the input reports a bug\. Stop and point the user to `bug-intake`/);
  });

  test('R6: the run folder is a fresh temporary directory outside the working tree, holding every port', () => {
    const folder = step(BUILD_UP_SPEC, 'Run folder');
    assert.match(folder, /Every port of the atomic skills this run calls is bound inside the \*\*run folder\*\*/);
    assert.match(folder, /mktemp -d/);
  });

  test('R7: removes the run folder at every end of the run', () => {
    assert.match(step(BUILD_UP_SPEC, 'Run folder'), /Remove it \(`rm -rf <run>`\) at every end of the run/);
  });

  test('R8: hands the run folder to slice-spec on a yes to slicing', () => {
    assert.match(step(BUILD_UP_SPEC, '8. Preview and publish'), /handing it the run folder/);
  });

  test('R9: grilling appends every settled answer to the decisions file', () => {
    assert.match(step(BUILD_UP_SPEC, '4. Grill'), /Append every answer the user settles[^.]*`<run>\/decisions\.md`: one line each, `<question> -> <answer> \(<who answered>\)`/);
  });

  test('R41: checks every atomic skill before its first step', () => {
    const requirements = step(BUILD_UP_SPEC, 'Requirements');
    for (const name of ['survey-area', 'restate-input', 'draft-prd', 'draft-issue', 'draft-design', 'formal-model', 'outcome-framing', 'wsjf']) {
      assert.ok(requirements.includes(`\`${name}\``), name);
    }
    assert.match(step(BUILD_UP_SPEC, '1. Read the input'), /stops before its first step/);
  });
});

describe('slice-spec', () => {
  test('stops on an epic labelled needs-design and names build-up-spec as the next step', () => {
    const gather = step(SLICE_SPEC, '1. Gather the epic');
    assert.match(gather, /`needs-design`/);
    assert.match(gather, /`\/build-up-spec <epic[^`]*>`/);
  });

  test('MEI-226 R38: runs survey-area, draft-slices, draft-issue for each approved slice, and wsjf', () => {
    for (const [title, name] of [
      ['2. Survey the area', 'survey-area'],
      ['3. Draft the breakdown', 'draft-slices'],
      ['5. Write the tickets', 'draft-issue'],
      ['6. Score the tickets', 'wsjf'],
    ]) {
      assert.match(step(SLICE_SPEC, title), new RegExp(`run\\s+\`${name}\``, 'i'), `${title} does not run ${name}`);
    }
    assert.match(step(SLICE_SPEC, '5. Write the tickets'), /For each approved ticket/);
  });

  test('MEI-226 R38: the quiz keeps its questions, and its edits rerun draft-slices', () => {
    const quiz = step(SLICE_SPEC, '4. Quiz the user');
    assert.match(quiz, /Does the granularity feel right\?/);
    assert.match(quiz, /Append each answer to the decisions file and run `draft-slices` again/);
  });

  test('MEI-226 R8: reuses the run folder and area notes build-up-spec hands on, and removes it', () => {
    assert.match(step(SLICE_SPEC, '1. Gather the epic'), /Take over the run folder `build-up-spec` handed on/);
    assert.match(step(SLICE_SPEC, '2. Survey the area'), /Skip this when `build-up-spec` handed on its run folder/);
    assert.match(step(SLICE_SPEC, 'Run folder'), /Remove it \(`rm -rf <run>`\) at every end of the run, a handed-on folder included/);
  });
});
