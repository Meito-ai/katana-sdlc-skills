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
const flat = (text) => text.replace(/\s+/g, ' ');
// What only some runs reach lives in a sibling file the SKILL.md points to (MEI-230).
const REPO_FACTS = flat(read('sdlc/flows/implement-issue/repo-facts.md'));
const DESIGN_GATE = flat(read('sdlc/flows/implement-issue/design-gate.md'));
const PREVIEW = flat(read('sdlc/flows/build-up-spec/preview.md'));
const DEFERRED = flat(read('sdlc/flows/build-up-spec/deferred.md'));

const TRIGGER = /concurrency, distributed state, a protocol or a state machine/;

describe('implement-issue reads the repo facts', () => {
  const facts = step(IMPLEMENT, '4. Read the repo facts');

  test('AC1: records E2E: and Mutation: the way it records Checks:, confirming them once', () => {
    assert.match(facts, /`Checks:` \(typecheck, single test file, full suite\), `E2E:` and `Mutation:` lines/);
    assert.match(facts, /When one is missing, record it as \[repo-facts\.md\]\(repo-facts\.md\) says/);
    assert.match(REPO_FACTS, /confirm the missing ones with the user once, together/);
    assert.match(REPO_FACTS, /Record each as its line, `Checks:`, `E2E:` or `Mutation:`/);
  });

  test('AC2: records "none" when the repo has no such tool', () => {
    assert.match(REPO_FACTS, /`none` for a tool the repo lacks/);
  });

  test('only a user writes the Formal model: line; TLA+ is the default', () => {
    assert.match(facts, /`Formal model:` line names a tool in place of the default, TLA\+/);
    assert.match(REPO_FACTS, /Leave the `Formal model:` line alone: only a user who wants a tool other than TLA\+ writes it/);
  });
});

// Drafting and checking the model moved into draft-design and formal-model (MEI-226): their own specs
// cover AC3 and AC5 to AC8. The flows keep the question, the gate and the tool they pass on.

describe('implement-issue settles a formal model at its gate', () => {
  const design = step(IMPLEMENT, '6. Settle the design');

  test('AC3: passes the Formal model: line to draft-design as its tool', () => {
    assert.match(design, /Run `draft-design`/);
    assert.match(step(IMPLEMENT, 'Bindings and routing'), /`tool` the `Formal model:` line/);
  });

  test('asks once, when draft-design returns its question, and takes the tool from the block', () => {
    assert.match(DESIGN_GATE, /_generate a formal model of this design\?_ Ask the user once/);
    assert.match(DESIGN_GATE, /the tool comes from the `Formal model:` line/);
    assert.match(DESIGN_GATE, /as `Generate a formal model of this design\? -> <yes\|no> \(<who answered>\)`/);
    assert.match(design, /record the answer there, and run `draft-design` again/);
    assert.match(step(IMPLEMENT, 'Bindings and routing'), /the run stops only at \[the design gate\]\(design-gate\.md\)/);
  });

  test('AC5, AC7: the gate shows the result and scope, and never closes on a model that fails', () => {
    assert.match(design, /`done`: hold \[the design gate\]\(design-gate\.md\)/);
    assert.match(DESIGN_GATE, /the check's result, its scope \(the bounds and assumptions, and what it leaves out/);
    assert.match(DESIGN_GATE, /counterexample[^.]*shown at the gate and the design revised before approval/i);
  });
});

describe('the atomic skills hold the model', () => {
  const DRAFT_DESIGN = read('sdlc/atomic/draft-design/SKILL.md');
  const FORMAL_MODEL = read('sdlc/atomic/formal-model/SKILL.md');

  test('draft-design asks for a model only on a trigger, and runs formal-model on a yes', () => {
    assert.match(DRAFT_DESIGN.replace(/\s+/g, ' '), TRIGGER);
    assert.match(DRAFT_DESIGN, /Only with a model answer of `yes`: follow \[model\.md\]\(model\.md\)/);
    assert.match(read('sdlc/atomic/draft-design/model.md').replace(/\s+/g, ' '), /Write the draft to `<model>\/design\.md`, and run `formal-model`/);
  });

  test('formal-model drafts in the named tool, else TLA+', () => {
    assert.match(FORMAL_MODEL, /in `tool`, else TLA\+/);
  });
});

describe('build-up-spec settles a formal model in grilling', () => {
  const draft = step(BUILD_UP_SPEC, '5. Draft the item');

  test('AC4: records grilling\'s answer as a decisions line, for the drafting skill to read', () => {
    const grill = flat(read('sdlc/flows/build-up-spec/branches.md'));
    assert.match(grill, /ask once, in these words: `Generate a formal model of this design\?`/);
    assert.doesNotMatch(draft, /`formal-model` set to/);
  });

  test('AC5, AC7: the preview shows the check result and scope, and a counterexample revises the design', () => {
    assert.match(PREVIEW, /the formal model, with its check's result and scope \(bounds, assumptions, what it leaves out\)/);
    assert.match(PREVIEW, /counterexample/i);
  });

  test('asks once in grilling whether to generate one, leaving the tool to draft-design', () => {
    const grill = read('sdlc/flows/build-up-spec/branches.md');
    assert.match(grill.replace(/\s+/g, ' '), /\*\*Formal model\*\*[^]*ask once, in these words: `Generate a formal model of this design\?` The tool is `draft-design`'s default, TLA\+/);
  });

  test('a design-deferred run drafts no model', () => {
    assert.match(draft, /`deferred` set to `yes` in a design-deferred run/);
    assert.match(DEFERRED, /passes `deferred` set to `yes` and no `design` port\. The drafting skill writes the design placeholders and drafts no formal model/);
  });
});
