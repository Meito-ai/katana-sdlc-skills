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

  test('only a user writes the Formal model: line; TLA+ is the default', () => {
    assert.match(facts, /`Formal model:` line[^]*TLA\+/);
    assert.match(facts, /Only a user who wants another tool writes this line; the flow reads it as\s+it is/);
  });
});

// Drafting and checking the model moved into draft-design and formal-model (MEI-226): their own specs
// cover AC3 and AC5 to AC8. The flows keep the question, the gate and the tool they pass on.

describe('implement-issue settles a formal model at its gate', () => {
  const design = step(IMPLEMENT, '6. Settle the design');

  test('AC3: passes the Formal model: line to draft-design as its tool', () => {
    assert.match(design, /Run `draft-design`/);
    assert.match(design, /`tool` to the `Formal model:`\s+line/);
  });

  test('asks once, when draft-design returns its question, and takes the tool from the block', () => {
    assert.match(design, /_generate a formal model of this design\?_ Ask the user once/);
    assert.match(design, /the\s+tool comes from the `Formal model:` line/);
    assert.match(design, /again with `formal-model` set to the answer/);
    assert.match(step(IMPLEMENT, 'Stops'), /question before a formal model/);
  });

  test('AC5, AC7: the gate shows the result and scope, and never closes on a model that fails', () => {
    assert.match(design, /the check's result, its scope \(the bounds and assumptions, and what it leaves out/);
    assert.match(design, /counterexample[^.]*shown at the gate and the design revised before approval/i);
  });
});

describe('the atomic skills hold the model', () => {
  const DRAFT_DESIGN = read('sdlc/atomic/draft-design/SKILL.md');
  const FORMAL_MODEL = read('sdlc/atomic/formal-model/SKILL.md');

  test('draft-design asks for a model only on a trigger, and runs formal-model on a yes', () => {
    assert.match(DRAFT_DESIGN.replace(/\s+/g, ' '), TRIGGER);
    assert.match(DRAFT_DESIGN.replace(/\s+/g, ' '), /Only with `formal-model: yes`\. Write the draft to `<model>\/design\.md`, and run `formal-model`/);
  });

  test('formal-model drafts in the named tool, else TLA+', () => {
    assert.match(FORMAL_MODEL, /in `tool`, else TLA\+/);
  });
});

describe('build-up-spec settles a formal model in grilling', () => {
  const draft = step(BUILD_UP_SPEC, '5. Draft the item');
  const preview = step(BUILD_UP_SPEC, '8. Preview and publish');

  test('AC4: passes grilling\'s answer to the drafting skill', () => {
    assert.match(draft, /`formal-model` set to grilling's answer to _generate a formal model\?_/);
  });

  test('AC5, AC7: the preview shows the check result and scope, and a counterexample revises the design', () => {
    assert.match(preview, /formal model with its check's result and scope \(bounds, assumptions, what it leaves out\)/);
    assert.match(preview, /counterexample/i);
  });

  test('asks once in grilling whether to generate one, leaving the tool to draft-design', () => {
    const grill = step(BUILD_UP_SPEC, '4. Grill');
    assert.match(grill, /\*\*Formal model\*\*[^]*_generate a formal model\?_ The tool is `draft-design`'s default, TLA\+/);
  });

  test('a design-deferred run drafts no model', () => {
    assert.match(draft, /`deferred` set to `yes` in a design-deferred run, which drafts no formal model/);
  });
});
