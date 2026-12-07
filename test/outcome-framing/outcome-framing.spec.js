import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// outcome-framing is atomic (MEI-212): it returns its result and never asks. build-up-spec is the
// one place the framing is approved and written. These checks keep each rule in the text that owns it.

const SKILLS = new URL('../../src/skills/sdlc/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SKILLS), 'utf8');

/** A `## <title>` or `### <title>` section, up to the next heading of the same or a higher level. */
function section(markdown, heading) {
  const start = markdown.indexOf(`\n${heading}\n`);
  assert.notEqual(start, -1, `no "${heading}" section`);
  const level = heading.match(/^#+/)[0].length;
  const rest = markdown.slice(start + 1);
  const next = new RegExp(`\\n#{1,${level}} `).exec(rest.slice(heading.length));
  return next ? rest.slice(0, heading.length + next.index) : rest;
}

const FRAMING = read('atomic/outcome-framing/SKILL.md');
const BUILD_UP_SPEC = read('flows/build-up-spec/SKILL.md');
const STEP_6 = section(BUILD_UP_SPEC, '## 6. Frame the outcome');
const STEP_8 = section(BUILD_UP_SPEC, '## 8. Preview and publish');
// The epic-only path and the preview's edits live in sibling files build-up-spec points to (MEI-230).
const sibling = (file) => {
  assert.ok(BUILD_UP_SPEC.includes(`](${file})`), `build-up-spec does not point to ${file}`);
  return read(`flows/build-up-spec/${file}`).replace(/\s+/g, ' ');
};

describe('outcome-framing', () => {
  test('AC1: returns the framed title and card with the list of what changed', () => {
    assert.match(section(FRAMING, '## Results'), /`done`: `done: <output>`[\s\S]*framed title and card with the list of what changed/);
    assert.match(section(FRAMING, '## Output block'), /Title:[\s\S]*Description:[\s\S]*Changed:/);
  });

  test('AC2: an unsettled type-tree node is a decision needed with its question and two candidate types', () => {
    const type = section(FRAMING, '### 1. Type');
    assert.match(type, /return `decision needed` with that node's question and\s+its two candidate types/);
  });

  test('AC3: a missing beneficiary is a decision needed asking what the epic unlocks', () => {
    assert.match(section(FRAMING, '### 1. Type'), /Return `decision needed` asking what\s+the epic unlocks/);
  });

  test('MEI-231 AC1: keeps each type\'s smells, title rule and measure in its own file, read for the epic\'s type', () => {
    assert.match(section(FRAMING, '### 3. Smells'), /Read the file of the epic's type, and of each secondary type of a mixed epic/);
    for (const type of ['product', 'tech', 'compliance']) {
      assert.ok(FRAMING.includes(`[${type}.md](${type}.md)`), `no pointer to ${type}.md`);
      const file = read(`atomic/outcome-framing/${type}.md`);
      for (const heading of ['## 3. Smells', '## 4. Title', '## 5. Success measures']) assert.ok(file.includes(`\n${heading}\n`), `${type}.md has no ${heading}`);
    }
  });

  test('reads answers to earlier questions from decisions, and has no verification round', () => {
    assert.match(section(FRAMING, '## Inputs'), /\*\*`decisions`\*\* \(optional\)/);
    assert.doesNotMatch(FRAMING, /### 7\. Verify/);
  });
});

describe('outcome-framing gives its output block through a port (MEI-225)', () => {
  const outputs = section(FRAMING, '## Outputs').replace(/\s+/g, ' ');

  test('AC1: the output block goes to the required output port', () => {
    assert.match(outputs, /\*\*`output`\*\* \(required\): the path the output block is written to/);
  });

  test('AC3, AC4: writes its port only when it ends done, overwriting what is there', () => {
    assert.match(outputs, /Writes its ports only on `done`, overwriting any file there, and no other file\./);
  });

  test('AC5: an output that is one of its inputs is blocked', () => {
    assert.match(section(FRAMING, '## Results'), /`output overwrites <input>` when `output` is the path of `epic` or `decisions`/);
  });

  test('AC8: done names the output', () => {
    assert.match(section(FRAMING, '### 7. Return'), /Write the \[output block\]\(#output-block\) to `output` and end with\s+`done: <output>`/);
  });

  test('AC15: build-up-spec passes the epic as a path, binds output, and passes no run directory', () => {
    // `output` and `decisions` bind by name: `<run>/outcome-framing.md` and `<run>/decisions.md`.
    assert.match(STEP_6, /run `outcome-framing` as \[epic\.md\]\(epic\.md\) says/);
    const epic = sibling('epic.md');
    assert.match(epic, /Run `outcome-framing` with `epic` set to `<run>\/draft-prd\.md`/);
    assert.match(epic, /append the recommended option to the decisions file as `<question> -> <option> \(provisional\)`, run `outcome-framing` again/);
    assert.doesNotMatch(epic, /run-dir|run directory/);
  });
});

describe('build-up-spec framing an epic', () => {
  test('AC4: puts outcome-framing\'s question in its preview and runs it again with the answer', () => {
    assert.match(sibling('epic.md'), /`decision needed`[\s\S]*step 8's preview/);
    assert.match(sibling('preview.md'), /each `decision needed` a skill returned, with its options and recommendation/);
    assert.match(sibling('edits.md'), /An answer to its question is appended to the decisions file like any edit, and `outcome-framing` runs again/);
  });

  test('AC5: writes the framed card only after the publish answer', () => {
    const write = STEP_8.slice(STEP_8.indexOf('2. **Write.**'));
    assert.match(write, /^2\. \*\*Write\.\*\* Only after _publish_ does anything reach the tracker/);
    assert.ok(STEP_8.indexOf('**preview**') < STEP_8.indexOf('2. **Write.**'));
  });
});
