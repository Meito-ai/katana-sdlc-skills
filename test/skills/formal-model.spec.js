import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The katana block's E2E:, Mutation: and Formal model: lines are prose the agent follows.
// These checks keep each rule in the step that applies it (MEI-215, AC1-AC8).

const read = (path) => readFileSync(new URL(`../../src/skills/${path}`, import.meta.url), 'utf8');

/** A `## <n>. <title>` step of a SKILL.md, up to the next `## ` heading, whitespace collapsed. */
function step(markdown, title) {
  const start = markdown.indexOf(`\n## ${title}`);
  assert.notEqual(start, -1, `no "## ${title}" step`);
  const end = markdown.indexOf('\n## ', start + 1);
  return markdown.slice(start, end === -1 ? undefined : end).replace(/\s+/g, ' ');
}

const IMPLEMENT = read('sdlc/flows/implement-issue/SKILL.md');
const BUILD_UP_SPEC = read('sdlc/flows/build-up-spec/SKILL.md');

const TRIGGER = /concurrency, distributed state, a protocol or a state machine/;

describe('implement-issue reads the repo facts', () => {
  const facts = step(IMPLEMENT, '4. Read the repo facts');

  test('AC1: records E2E: and Mutation: the way it records Checks:, confirming them once', () => {
    assert.match(facts, /`E2E:`/);
    assert.match(facts, /`Mutation:`/);
    assert.match(facts, /confirm them with the user once/);
    assert.match(facts, /record them as that line/i);
    assert.match(facts, /`Checks:`, `E2E:` and `Mutation:`/);
  });

  test('AC2: records "none" when the repo has no such tool', () => {
    assert.match(facts, /no e2e or mutation tool[^.]*`none`/i);
  });

  test('never infers, asks for or records the Formal model: line; TLA+ is the default', () => {
    assert.match(facts, /`Formal model:` line[^]*TLA\+/);
    assert.match(facts, /Never infer it, never ask for it, never record it/);
  });
});

describe('the design step drafts a formal model', () => {
  const design = step(IMPLEMENT, '6. Settle the design');

  test('AC3: implement-issue drafts one in the tool the Formal model: line names', () => {
    assert.match(design, TRIGGER);
    assert.match(design, /tool the `Formal model:` line names, else TLA\+/);
  });

  test('asks once before drafting whether to generate one, and never about the tool', () => {
    assert.match(design, /ask once, before drafting anything: _generate a formal model of this design\?_/);
    assert.match(design, /On a no, carry on without one/);
    assert.match(design, /without asking about the tool/);
    assert.match(step(IMPLEMENT, 'Stops'), /question before a formal model/);
  });

  test('AC5: checks the model before the gate and shows the result there', () => {
    assert.match(design, /check the model before the gate/i);
    assert.match(design, /result[^.]*gate|gate[^.]*result/i);
  });

  test('AC6: a passing check adds an acceptance criterion per invariant, covered by a property test', () => {
    assert.match(design, /passes[^.]*criterion for each invariant[^.]*property test/i);
  });

  test('AC7: a counterexample is shown at the gate and the design revised before approval', () => {
    assert.match(design, /counterexample[^.]*show[^.]*gate[^.]*revise the design[^.]*before approval/i);
  });

  test('AC8 (revised): no Formal model: line means TLA+, with no question about the tool', () => {
    assert.match(design, /else TLA\+, without asking about the tool/);
    assert.doesNotMatch(design, /propose a tool|ask for the tool/i);
  });
});

describe('implement-issue states the model plainly', () => {
  const design = step(IMPLEMENT, '6. Settle the design');

  test('each invariant is one plain sentence with its harm, tied to code', () => {
    assert.match(design, /one plain sentence with the harm/);
    assert.match(design, /tie each part of the model to the code/);
  });

  test('a counterexample is told in the code\'s words, and the gate shows the scope', () => {
    assert.match(design, /steps in the code's words/);
    assert.match(design, /scope \(the bounds and assumptions, and what it leaves out/);
  });
});

describe('build-up-spec drafts a formal model', () => {
  const requirements = step(BUILD_UP_SPEC, '5. Requirements');
  const preview = step(BUILD_UP_SPEC, '8. Preview and publish');

  test('AC4: drafts it the same way when the change involves one of the triggers', () => {
    assert.match(requirements, TRIGGER);
    assert.match(requirements, /tool the `Formal model:` line names/);
    assert.match(requirements, /property test/i);
  });

  test('AC5, AC7: the preview shows the check result, and a counterexample revises the design', () => {
    assert.match(preview, /formal model/i);
    assert.match(preview, /counterexample/i);
  });

  test('asks once in grilling whether to generate one, and never which tool', () => {
    const grill = step(BUILD_UP_SPEC, '4. Grill');
    assert.match(grill, /\*\*Formal model\*\*[^]*_generate a formal model\?_ Never ask which tool/);
    assert.match(requirements, /said yes to grilling's question/);
    assert.match(requirements, /else TLA\+, without asking about the tool/);
  });

  test('a design-deferred run drafts no model', () => {
    assert.match(requirements, /Design deferred[^]*no formal model/i);
  });

  test('states each invariant plainly, with scope and a counterexample in the code\'s words', () => {
    assert.match(requirements, /one plain sentence with the harm/);
    assert.match(requirements, /steps in the code's words/);
    assert.match(preview, /scope \(bounds, assumptions, what it leaves out\)/);
  });
});
