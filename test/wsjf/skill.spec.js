import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The text of wsjf and of the three flows that call it (MEI-213, AC1-AC6; MEI-225, AC3-AC8 and AC15). The atomic
// contract spec (test/skills/atomic-contract.spec.js) covers MEI-213 AC7; wsjf.spec.js covers the script (MEI-213 AC8).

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

describe('wsjf takes its inputs as paths and gives its result through a port (MEI-225)', () => {
  const inputs = WSJF.slice(WSJF.indexOf('## Inputs'), WSJF.indexOf('## Outputs'));
  const outputs = WSJF.slice(WSJF.indexOf('## Outputs'), WSJF.indexOf('## Results'));
  const results = WSJF.slice(WSJF.indexOf('## Results'), WSJF.indexOf('## What gets scored'));

  test('AC7: targets, reference items and overrides are paths the caller passes', () => {
    for (const input of ['targets', 'reference-items', 'overrides']) {
      assert.match(inputs, new RegExp(`\\*\\*\`${input}\`\\*\\* \\((?:required|optional)\\): the path of a JSON file`), `${input} is not a path`);
    }
  });

  test('AC1: the result goes to the required output port', () => {
    assert.match(outputs, /\*\*`output`\*\* \(required\): the path the result is written to/);
  });

  test('AC3, AC4: writes its port only when it ends done, overwriting what is there', () => {
    assert.match(outputs, /writes its port only when it ends `done`, and overwrites a file already at its path/);
    assert.match(outputs, /After any other result, the port's path is as the caller left it/);
  });

  test('AC5: an output that is one of its inputs is blocked', () => {
    const step = WSJF.slice(WSJF.indexOf('### 1. Check the inputs'), WSJF.indexOf('### 2. Reference set'));
    assert.match(step, /When `output` is the path of `targets`, `reference-items` or `overrides`, the run ends `blocked: output overwrites <input>`/);
    assert.match(results, /`blocked: output overwrites <input>`/);
  });

  test('AC6: leaves no file between its steps: the ranked items go to the script on stdin', () => {
    const rank = WSJF.slice(WSJF.indexOf('### 5. Rank'), WSJF.indexOf('### 6. Write the result'));
    assert.match(rank, /wsjf\.mjs rank --today <today> --format json <<'JSON'/);
    assert.match(rank, /passed on stdin and not saved to a file/);
    assert.match(WSJF, /wsjf\.mjs rank --input <reference-items> --today <today> --format json/);
    assert.doesNotMatch(WSJF, /ranked\.json|scratch/);
  });

  test('AC8: done names the output', () => {
    assert.match(results, /`done`: `done: <output>`/);
    assert.match(WSJF, /Return `done: <output>`/);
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

    test(`MEI-225 AC15: ${name} passes wsjf its inputs as paths, binds output, and passes no run directory`, () => {
      assert.match(text, /run `wsjf`[^.]*with those files as `reference-items` and `targets`/);
      // MEI-226: the files sit in the flow's run folder, a temporary directory removed when the run ends.
      assert.match(text, /`<run>\/result\.json` as `output`/);
      assert.doesNotMatch(text, /run-dir|run directory/);
    });

    test(`${name} shows the score from result.json in its preview and sends an edit back through overrides`, () => {
      assert.match(text, /from `<run>\/result\.json`/);
      assert.match(text, /"Showing a result" section/);
      assert.match(text, /`overrides`/);
    });
  }
});
