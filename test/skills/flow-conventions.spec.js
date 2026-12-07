import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// MEI-230: the flows bind ports by name and route results by one default, each stated once, and keep what
// only some runs reach in sibling files, so every flow's body fits the word budget.

const SKILLS = new URL('../../src/skills/', import.meta.url);
const ATOMIC = readdirSync(new URL('sdlc/atomic/', SKILLS));

/** The flows that call atomic skills, and so bind ports and route results. */
const CALLERS = ['implement-issue', 'build-up-spec', 'bug-intake', 'slice-spec', 'intake'].map((name) => `sdlc/flows/${name}`);

/** Every flow, and setup-katana-skills, a flow outside the sdlc folder. */
const FLOWS = [
  ...readdirSync(new URL('sdlc/flows/', SKILLS)).map((name) => `sdlc/flows/${name}`),
  'setup-katana-skills',
];

const flat = (text) => text.replace(/\s+/g, ' ');
const read = (path) => readFileSync(new URL(path, SKILLS), 'utf8');
const body = (markdown) => markdown.replace(/^---\r?\n[\s\S]*?\r?\n---/, '');
const words = (text) => text.split(/\s+/).filter(Boolean).length;

/** The Markdown files beside a skill's SKILL.md, licences aside. */
const siblings = (path) =>
  readdirSync(new URL(`${path}/`, SKILLS), { recursive: true })
    .filter((file) => file.endsWith('.md') && file !== 'SKILL.md')
    .map((file) => ({ file, text: read(`${path}/${file}`) }));

/** The shared sentences, word for word. */
export const BINDING = [
  'Unless a step names another path, every input and port binds by name: a file to `<run>/<name>.md`, a directory to `<run>/<name>/`, and `output` to `<run>/<skill>.md`, ending `.json` for a JSON file.',
  'A skill run once per round or per ticket adds `-<n>` to each of its ports, as in `<run>/review-change-<n>.md`.',
  'An optional input is passed when its file exists, an optional port only when the step names it, and every path is still passed explicitly.',
];
export const ROUTING =
  'A step lists only the results it routes itself: otherwise `done` goes on to the next step, and any `blocked: <reason>` stops the run and reports it.';

const count = (text, sentence) => text.split(sentence).length - 1;

/** Bindings a step spells out that the rule already gives, each as written. */
export function restatedBindings(text) {
  const named = [...text.matchAll(/`([a-z-]+)` (?:set to |at |to )?`<(?:run|pickup)>\/([a-z-]+)(?:-<n>)?(?:\.md|\.json|\/)`/g)]
    .filter(([, port, file]) => port === file)
    .map(([match]) => match);
  const outputs = [...text.matchAll(/`output` (?:set to |at |to )?`<(?:run|pickup)>\/([a-z-]+?)(?:-<n>|-\d+)?\.md`/g)]
    .filter(([, file]) => ATOMIC.includes(file))
    .map(([match]) => match);
  return [...named, ...outputs];
}

/** Places outside the routing default that repeat it. */
export function restatedRouting(text) {
  const rest = flat(text).split(ROUTING).join(' ');
  return [
    ...rest.matchAll(/`blocked: <reason>`[^.;]*?\b(?:stops?|reports?)\b[^.;]*/g),
    ...rest.matchAll(/stop and report the reason/gi),
  ].map(([match]) => match);
}

/**
 * Answers a flow hands an atomic skill through an input other than `decisions` (MEI-247 AC7): the
 * `answers` input or file, and the `formal-model` input. The skill `formal-model` is still called by name.
 */
export function passedAnswers(text) {
  const flatText = flat(text);
  return [
    ...flatText.matchAll(/`answers`|<run>\/answers\b|\banswers\.md\b/g),
    ...flatText.matchAll(/`formal-model`\s+(?:set to|to|at|when passed|holding|of|=)\b[^.;]*/g),
    ...flatText.matchAll(/`formal-model:\s*(?:yes|no)`|\bformal-model:\s*(?:yes|no)\b/g),
  ].map(([match]) => match);
}

describe('the convention checks', () => {
  test('flag an answer passed as answers or formal-model, and pass the skill called by name', () => {
    assert.deepEqual(passedAnswers('run `outcome-framing` with `answers` holding the pick'), ['`answers`']);
    assert.deepEqual(passedAnswers('write it to `<run>/answers.md`'), ['<run>/answers']);
    assert.deepEqual(passedAnswers('run `draft-design` with `formal-model` set to the answer'), ['`formal-model` set to the answer']);
    assert.deepEqual(passedAnswers('`item` set to `<run>/issue.md`, `formal-model` to `no`'), ['`formal-model` to `no`']);
    assert.deepEqual(passedAnswers('run `formal-model` on the draft; picking `draft-design` picks `formal-model`'), []);
    assert.deepEqual(passedAnswers('append the answer as `Generate a formal model of this design? -> no (agreed)` to `decisions`'), []);
  });

  test('flag a binding the rule already gives, and pass one that differs', () => {
    assert.deepEqual(restatedBindings('Run `x` with `issue` set to `<run>/issue.md`.'), ['`issue` set to `<run>/issue.md`']);
    assert.deepEqual(restatedBindings('`output` at `<run>/review-change-<n>.md`'), ['`output` at `<run>/review-change-<n>.md`']);
    assert.deepEqual(restatedBindings('`item` set to `<run>/issue.md`, `ledger` to `<run>/review-change-0.md`'), []);
  });

  test('flag a repeated routing default, and pass a route of its own', () => {
    assert.equal(restatedRouting('- `blocked: <reason>`: stop and report the reason.').length, 2);
    assert.deepEqual(restatedRouting('- `blocked: slice first`: stop and name `/slice-spec`.'), []);
    assert.deepEqual(restatedRouting(ROUTING), []);
  });
});

describe('a flow that calls atomic skills', () => {
  for (const path of CALLERS) {
    const skill = flat(read(`${path}/SKILL.md`));
    const texts = [{ file: 'SKILL.md', text: read(`${path}/SKILL.md`) }, ...siblings(path)];

    test(`${path} states the binding rule once (AC1)`, () => {
      for (const sentence of BINDING) assert.equal(count(skill, sentence), 1, `${path} does not state, once: ${sentence}`);
    });

    test(`${path} restates no binding the rule gives (AC1)`, () => {
      for (const { file, text } of texts) assert.deepEqual(restatedBindings(flat(text)), [], `${path}/${file}`);
    });

    test(`${path} states the routing default once, and no step repeats it (AC2)`, () => {
      assert.equal(count(skill, ROUTING), 1, `${path} does not state the routing default once`);
      for (const { file, text } of texts) assert.deepEqual(restatedRouting(text), [], `${path}/${file}`);
    });
  }
});

describe('a flow that calls atomic skills passes answers only through decisions (AC7)', () => {
  for (const path of CALLERS) {
    test(`${path} passes no answers or formal-model input`, () => {
      const found = [{ file: 'SKILL.md', text: read(`${path}/SKILL.md`) }, ...siblings(path)].flatMap(({ file, text }) =>
        passedAnswers(text).map((match) => `${path}/${file}: ${match}`),
      );
      assert.deepEqual(found, []);
    });
  }
});

describe('every flow', () => {
  for (const path of FLOWS) {
    const skill = read(`${path}/SKILL.md`);

    test(`${path}'s body fits the 1,500-word budget (AC4)`, () => {
      const count = words(body(skill));
      assert.ok(count <= 1500, `${path}/SKILL.md body is ${count} words`);
    });

    // A file in a subfolder (issue-tracker's `trackers/<name>.md`) is reached by a pattern, not a link.
    test(`${path} points to each sibling file it keeps (AC3)`, () => {
      for (const { file } of siblings(path).filter(({ file }) => !file.includes('/'))) {
        assert.match(skill, new RegExp(`\\]\\((?:\\./)?${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:#[^)]*)?\\)`), `${path} never points to ${file}`);
      }
    });

    test(`${path}'s run folder section keeps no file list (AC3)`, () => {
      const start = skill.indexOf('\n## Run folder');
      if (start === -1) return;
      const end = skill.indexOf('\n## ', start + 1);
      const folder = skill.slice(start, end === -1 ? undefined : end);
      assert.doesNotMatch(folder, /`<run>\/[^`]/, `${path}'s run folder section lists files`);
      assert.doesNotMatch(folder, /What it holds/);
    });
  }
});
