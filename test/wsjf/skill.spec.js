import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The text of wsjf and of the three flows that call it (MEI-213, AC1-AC6). The atomic contract spec
// (test/skills/atomic-contract.spec.js) covers AC7; wsjf.spec.js covers the script (AC8).

const SKILLS = new URL('../../src/skills/sdlc/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SKILLS), 'utf8');
const flat = (path) => read(path).replace(/\s+/g, ' ');

const WSJF = flat('atomic/wsjf/SKILL.md');
const CALLERS = ['build-up-spec', 'bug-intake', 'slice-spec'];

describe('wsjf takes its inputs and returns its result', () => {
  test('AC1: takes targets, level, reference items and today, and returns inputs, rationales, rank and block', () => {
    const inputs = WSJF.slice(WSJF.indexOf('## Inputs'), WSJF.indexOf('## Results'));
    for (const input of ['targets', 'level', 'reference-items', 'today']) {
      assert.match(inputs, new RegExp(`\\*\\*\`${input}\`\\*\\* \\(required\\)`), `${input} is not a required input`);
    }
    for (const field of ['inputs with a rationale', 'CoD, WSJF, rank and block']) {
      assert.match(WSJF, new RegExp(field.replace(/ /g, '\\s+')), `the result does not hold: ${field}`);
    }
  });

  test('AC2: lists malformed, stale and past-dated references in its result', () => {
    const step = WSJF.slice(WSJF.indexOf('### 2. Reference set'), WSJF.indexOf('### 3. Cold start'));
    for (const kind of ['malformed', 'stale', 'past-dated']) assert.match(step, new RegExp(`\\*\\*${kind}\\*\\*`));
    assert.match(step, /`problems`/);
  });

  test('AC3: proposes anchors with their scores when fewer than 3 references are scored', () => {
    const step = WSJF.slice(WSJF.indexOf('### 3. Cold start'), WSJF.indexOf('### 4. Score'));
    assert.match(step, /Fewer than 3 scored references: propose \*\*anchors\*\*/);
    assert.match(step, /come back in the result with their scores/);
  });

  test('AC4: returns blocked: missing reference items when none is passed', () => {
    assert.match(WSJF, /`missing reference items`/);
    assert.match(WSJF, /an input that is absent or an empty list/);
  });

  test('gives callers one form for showing a result', () => {
    const form = WSJF.slice(WSJF.indexOf('## Showing a result'), WSJF.indexOf('## Writing a block'));
    assert.match(form, /WSJF 8\.1 \(1st of 4\) · BV 13/);
    assert.match(form, /Anchors \(new, written back on publish\)/);
    assert.match(form, /provisional/);
  });

  test('never fetches or writes the backlog', () => {
    assert.match(WSJF, /never reads or writes a backlog/);
  });
});

describe('the flows that call wsjf', () => {
  for (const name of CALLERS) {
    const text = flat(`flows/${name}/SKILL.md`);

    test(`AC5: ${name} fetches the reference items through issue-tracker first`, () => {
      assert.match(text, /\*\*fetch the reference items\*\* through `issue-tracker`/);
      assert.match(text, /\(\*\*Search\*\*\)/);
      assert.match(text, /references\.json/);
    });

    test(`AC6: ${name} writes each target's and each anchor's block back`, () => {
      assert.match(text, /anchor's current description/);
      assert.match(text, /\*\*Update an item\*\*\)[^.]*`upsert`/);
      assert.match(text, /WSJF block `wsjf` returned/);
    });

    test(`${name} shows the score from result.json in its preview and sends an edit back through overrides`, () => {
      assert.match(text, /from `result\.json`/);
      assert.match(text, /"Showing a result" section/);
      assert.match(text, /`overrides`/);
    });
  }
});
