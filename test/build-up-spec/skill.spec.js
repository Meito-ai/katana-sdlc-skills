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
const flat = (text) => text.replace(/\s+/g, ' ');
/** A sibling file build-up-spec points to for a branch only some runs reach (MEI-230). */
const sibling = (file) => {
  assert.ok(BUILD_UP_SPEC.includes(`](${file})`), `build-up-spec does not point to ${file}`);
  return flat(read(`build-up-spec/${file}`));
};
const SLICE_SPEC = read('slice-spec/SKILL.md');

describe('build-up-spec with design deferred', () => {
  test('passes the deferral to the drafting skill, which writes every design placeholder', () => {
    assert.match(flat(step(BUILD_UP_SPEC, '5. Draft the item')), /`deferred` set to `yes` in a design-deferred run/);
    assert.match(sibling('deferred.md'), /passes `deferred` set to `yes`/);
    const drafted = readAtomic('draft-prd/SKILL.md') + readAtomic('draft-issue/SKILL.md');
    for (const placeholder of DESIGN_PLACEHOLDERS) assert.ok(drafted.includes(`\`${placeholder}\``), placeholder);
  });

  test('skips the Interfaces branch while grilling', () => {
    assert.match(sibling('branches.md'), /\*\*Interfaces\*\*[^\n]*design is deferred[^\n]*skip/i);
  });

  test('decides the deferral while reading the input', () => {
    assert.match(step(BUILD_UP_SPEC, '1. Read the input'), /design-deferred/i);
    assert.match(sibling('deferred.md'), /\*\*Asked in grilling's first round\*\*/);
  });

  test('labels the item with the drafting skill\'s labels.mjs plan, passing the deferral on', () => {
    for (const skill of ['draft-prd', 'draft-issue']) {
      assert.match(readAtomic(`${skill}/SKILL.md`), /scripts\/labels\.mjs plan[^`]*--deferred <yes\|no>/, skill);
    }
    // `labels` binds by name, to `<run>/labels.json`; step 8's preview reads the plan from there.
    assert.match(flat(step(BUILD_UP_SPEC, '5. Draft the item')), /the ports `design` \(unless deferred\), `labels` and `report`/);
    assert.match(sibling('preview.md'), /Read the plan the drafting skill wrote to `<run>\/labels\.json`/);
  });

  test('stops a needs-tech-design item before offering to slice it', () => {
    const publish = step(BUILD_UP_SPEC, '8. Preview and publish');
    assert.match(flat(publish), /An item labelled `needs-tech-design` ends the run with the command the engineer runs next, `\/build-up-spec <item id>`\. An epic is offered to `slice-spec`/);
    assert.match(sibling('epic.md'), /Unless the epic is labelled `needs-tech-design`, ask _"slice it now\?"_/);
  });
});

// The checks an earlier run missed: a release bump that broke the knowledge
// base's bump table, and a new skill consumers would not receive.
describe('build-up-spec grounding and rollout', () => {
  test('grills a Rollout branch that settles the release impact', () => {
    assert.match(sibling('branches.md'), /\*\*Rollout\*\*[\s\S]*release\s+or\s+compatibility\s+rules/);
  });

  test('grounds every statement before the preview, and the preview shows the corrections', () => {
    for (const skill of ['draft-prd', 'draft-issue']) {
      assert.match(readAtomic(`${skill}/SKILL.md`), /### 6\. Ground/, `${skill} does not ground`);
    }
    assert.match(flat(step(BUILD_UP_SPEC, '8. Preview and publish')), /1\. \*\*Ground, target and label\*\* the item, and \*\*preview\*\* it, as \[preview\.md\]/);
    const preview = sibling('preview.md');
    assert.match(preview, /1\. \*\*Ground\.\*\*/);
    assert.ok(preview.indexOf('**Ground.**') < preview.indexOf('## What it shows'));
    assert.match(preview, /## What it shows Open with what needs the user's judgement: - the corrections grounding made/);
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
    assert.match(step(BUILD_UP_SPEC, '6. Frame the outcome'), /run `outcome-framing` as \[epic\.md\]\(epic\.md\) says/);
    assert.match(sibling('epic.md'), /`decision needed`: keep the question, its options and its recommendation for step 8's preview/);
  });

  test('routes a preview edit back to the step that owns it', () => {
    const publish = flat(step(BUILD_UP_SPEC, '8. Preview and publish'));
    assert.match(publish, /An edit goes back to the step that owns it, as \[edits\.md\]/);
    assert.match(sibling('edits.md'), /An edit goes back to the step that owns it, without a round of its own/);
    assert.match(sibling('preview.md'), /publishing creates it/);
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
    assert.match(sibling('epic.md'), /A yes invokes `slice-spec` on it in this conversation, handing it the run folder/);
  });

  test('R9: grilling appends every settled answer to the decisions file', () => {
    assert.match(step(BUILD_UP_SPEC, '4. Grill'), /Append every answer the user settles[^.]*`<run>\/decisions\.md`: one line each, `<question> -> <answer> \(<who answered>\)`/);
  });

  test('R41: checks every atomic skill before its first step', () => {
    const requirements = step(BUILD_UP_SPEC, 'Requirements');
    for (const name of ['survey-area', 'restate-input', 'draft-prd', 'draft-issue', 'draft-design', 'formal-model', 'outcome-framing', 'wsjf']) {
      assert.ok(requirements.includes(`\`${name}\``), name);
    }
    assert.match(flat(step(BUILD_UP_SPEC, '1. Read the input')), /stops before its first step/);
  });
});

describe('slice-spec', () => {
  test('stops on an epic labelled needs-tech-design and names build-up-spec as the next step', () => {
    const gather = step(SLICE_SPEC, '1. Gather the epic');
    assert.match(gather, /`needs-tech-design`/);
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

describe('offering every label the skills apply (MEI-196)', () => {
  test('build-up-spec offers any missing label, ready-for-agent and needs-info included', () => {
    assert.match(sibling('preview.md'), /`ready-for-agent` and `needs-info` included\) is offered in the preview/);
  });

  test('slice-spec offers each missing label and publish creates it', () => {
    assert.match(flat(step(SLICE_SPEC, '7. Preview and publish')), /A `missing` label follows \[labels\.md\]\(labels\.md\)/);
    const labels = flat(read('slice-spec/labels.md'));
    assert.match(labels, /`ready-for-agent` and `needs-info` included/);
    assert.match(labels, /offer once to create each missing label/);
    assert.match(labels, /creates the offered labels the user did not strike/);
  });
});
