import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The text of wsjf and of the three flows that call it (MEI-213, AC1-AC6; MEI-225, AC3-AC8 and AC15). The atomic
// contract spec (test/skills/atomic-contract.spec.js) covers MEI-213 AC7; wsjf.spec.js covers the script (MEI-213 AC8).

const SKILLS = new URL('../../src/skills/sdlc/', import.meta.url);
const read = (path) => readFileSync(new URL(path, SKILLS), 'utf8');
const flat = (path) => read(path).replace(/\s+/g, ' ');
/** A flow's SKILL.md with the sibling files it points to (MEI-230), whitespace collapsed. */
const flow = (name) =>
  [read(`flows/${name}/SKILL.md`), ...readdirSync(new URL(`flows/${name}/`, SKILLS))
    .filter((file) => file.endsWith('.md') && file !== 'SKILL.md')
    .map((file) => read(`flows/${name}/${file}`))].join('\n').replace(/\s+/g, ' ');

const WSJF = flat('atomic/wsjf/SKILL.md');
// MEI-231: the cold start, the rubric, the type hints and the callers' forms live in sibling files.
const COLD_START = flat('atomic/wsjf/cold-start.md');
const CALLERS_FORMS = flat('atomic/wsjf/callers.md');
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
    assert.match(step, /Fewer than 3 scored references: propose \*\*anchors\*\*[^.]*\[cold-start\.md\]\(cold-start\.md\)/);
    assert.match(COLD_START, /come back in the result with their scores/);
  });

  test('AC4: returns blocked: missing reference items when none is passed', () => {
    assert.match(WSJF, /`missing reference items`/);
    assert.match(WSJF, /an input that is absent or an empty list/);
  });

  test('gives callers one form for showing a result', () => {
    assert.match(WSJF, /\[callers\.md\]\(callers\.md\)/);
    const form = CALLERS_FORMS.slice(CALLERS_FORMS.indexOf('## Showing a result'), CALLERS_FORMS.indexOf('## Writing a block'));
    assert.match(form, /WSJF 8\.1 \(1st of 4\) · BV 13/);
    assert.match(form, /Anchors \(new, written back on publish\)/);
    assert.match(form, /provisional/);
  });

  test('works only on the files it is given, not the backlog', () => {
    assert.match(WSJF, /scores and ranks the files it is given\. Its caller passes the items in as files/);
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
    assert.match(outputs, /Writes its ports only on `done`, overwriting any file there, and no other file\./);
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
    const text = flow(name);

    test(`AC5: ${name} fetches the reference items through issue-tracker first`, () => {
      assert.match(text, /\*\*fetch the reference items\*\* through `issue-tracker`/);
      assert.match(text, /\(\*\*Search\*\*\)/);
      assert.match(text, /Write them to `<run>\/reference-items\.json`/);
    });

    test(`AC6: ${name} writes each target's and each anchor's block back`, () => {
      assert.match(text, /anchor's current description/);
      assert.match(text, /\*\*Update an item\*\*\)[^.]*`upsert`/);
      assert.match(text, /WSJF block `wsjf` returned/);
    });

    test(`MEI-225 AC15: ${name} passes wsjf its inputs as paths, binds output, and passes no run directory`, () => {
      // MEI-230: `reference-items`, `targets` and `output` bind by name, to files in the flow's run folder.
      assert.match(text, /`<run>\/reference-items\.json`[^.]*`<run>\/targets\.json`[^.]*run `wsjf`/);
      assert.match(text, /`output` to `<run>\/<skill>\.md`, ending `\.json` for a JSON file/);
      assert.doesNotMatch(text, /run-dir|run directory/);
    });

    // MEI-262, MEI-263: slice-spec's only gate is the breakdown and bug-intake's is the reporter inquiry, so
    // neither has a preview to edit a score in.
    const reports = ['slice-spec', 'bug-intake'].includes(name);
    test(`${name} shows the score from wsjf.json${reports ? ' in its report' : ' in its preview and sends an edit back through overrides'}`, () => {
      assert.match(text, /from `<run>\/wsjf\.json`/);
      assert.match(text, /"Showing a result" section/);
      if (reports) assert.doesNotMatch(text, /`overrides`/);
      else assert.match(text, /`overrides`/);
    });
  }
});
