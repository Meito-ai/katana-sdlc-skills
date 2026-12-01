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

  test('takes answers to earlier questions, and has no verification round', () => {
    assert.match(section(FRAMING, '## Inputs'), /\*\*`answers`\*\* \(optional\)/);
    assert.doesNotMatch(FRAMING, /### 7\. Verify/);
  });
});

describe('outcome-framing gives its output block through a port (MEI-225)', () => {
  const outputs = section(FRAMING, '## Outputs').replace(/\s+/g, ' ');

  test('AC1: the output block goes to the required output port', () => {
    assert.match(outputs, /\*\*`output`\*\* \(required\): the path the output block is written to/);
  });

  test('AC3, AC4: writes its port only when it ends done, overwriting what is there', () => {
    assert.match(outputs, /writes its port only when it ends `done`, and overwrites a file already at its path/);
    assert.match(outputs, /After any other result, the port's path is as the caller left it/);
  });

  test('AC5: an output that is one of its inputs is blocked', () => {
    assert.match(section(FRAMING, '## Results'), /`output overwrites <input>` when `output` is the path of `epic` or `answers`/);
  });

  test('AC8: done names the output', () => {
    assert.match(section(FRAMING, '### 7. Return'), /Write the \[output block\]\(#output-block\) to `output` and end with\s+`done: <output>`/);
  });

  test('AC15: build-up-spec passes the epic as a path, binds output, and passes no run directory', () => {
    assert.match(STEP_6, /run `outcome-framing` with that file as `epic` and\s+`framed\.md` in the same directory as `output`/);
    assert.match(STEP_6, /run `outcome-framing`\s+again with the same `epic` and `output` and an `answers` file/);
    assert.doesNotMatch(STEP_6, /run-dir|run directory/);
  });
});

describe('build-up-spec framing an epic', () => {
  test('AC4: puts outcome-framing\'s question in its preview and runs it again with the answer', () => {
    assert.match(STEP_6, /`decision needed`[\s\S]*step 8's preview/);
    assert.match(STEP_8, /when it returned `decision needed`, that\s+question with its options and recommendation/);
    assert.match(STEP_8, /answer to its question goes into an `answers` file,\s+and\s+`outcome-framing` runs again/);
  });

  test('AC5: writes the framed card only after the publish answer', () => {
    const write = STEP_8.slice(STEP_8.indexOf('5. **Write.**'));
    assert.match(write, /^5\. \*\*Write\.\*\* Only after the answer to the preview is _publish_/);
    assert.ok(STEP_8.indexOf('**Preview.**') < STEP_8.indexOf('5. **Write.**'));
  });
});
