import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// MEI-257: a run folder from a caller is reused only for the same inputs (R17), and build-up-spec
// closes a duplicate the way bug-intake does (R18). A wrong-kind input still stops.

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const FLOWS = 'src/skills/sdlc/flows/';
const body = (markdown) => markdown.replace(/^---\r?\n[\s\S]*?\r?\n---/, '');
const words = (text) => text.split(/\s+/).filter(Boolean).length;

const BUG_SKILL = flat(read(`${FLOWS}bug-intake/SKILL.md`));
const SPEC_SKILL = flat(read(`${FLOWS}build-up-spec/SKILL.md`));
const BUG = flat(read(`${FLOWS}bug-intake/run-folder.md`));
const SPEC = flat(read(`${FLOWS}build-up-spec/run-folder.md`));

describe('a run folder is reused only for the same inputs', () => {
  for (const [name, text] of [['bug-intake', BUG], ['build-up-spec', SPEC]]) {
    test(`${name} reuses an output only when the skill would run with the same inputs`, () => {
      assert.match(text, /Reuse any other output already in the folder only when the skill would run with the same inputs[^.]*\. Otherwise run the skill again/);
    });
  }

  // MEI-262: intake's area notes are taken as they are; a standalone run still surveys with `expected`.
  test('bug-intake takes intake\'s area notes, and surveys with expected only standalone', () => {
    assert.match(BUG, /`<run>\/survey-area\.md` holds the area notes `intake` wrote for this request, and step 3 runs no\s+`survey-area`/);
    assert.match(BUG_SKILL, /Otherwise write the restatement's expected behaviour to `<run>\/expected\.md` and run `survey-area`/);
  });

  test('step 1 of each flow takes the folder a caller passes', () => {
    for (const text of [BUG_SKILL, SPEC_SKILL]) assert.match(text, /or take the one a caller passes, as \[run-folder\.md\]\(run-folder\.md\) says/);
  });
});

describe('a wrong-kind input stops and names the other flow', () => {
  test('bug-intake and build-up-spec', () => {
    assert.match(BUG_SKILL, /`blocked: not a bug`[^.]*\. Stop and point the user to `build-up-spec`/);
    assert.match(SPEC_SKILL, /`blocked: not a feature`[^.]*\. Stop and point the user to `bug-intake`/);
  });
});

describe('build-up-spec treats a duplicate the way bug-intake does', () => {
  const duplicates = flat(read(`${FLOWS}build-up-spec/duplicates.md`));

  test('comments on the original, closes a tracker input as its duplicate, and stops', () => {
    assert.match(duplicates, /\(\*\*Comment\*\*\)[^]*\(\*\*Close as duplicate\*\*\)[^]*Stop, reporting the links of the original and of the closed input/);
    assert.match(duplicates, /Nobody is asked/);
    assert.match(SPEC_SKILL, /An item that tracks the same work ends the run/);
  });

  test('a candidate parent epic stays a grilling question with a recommendation', () => {
    assert.match(duplicates, /A possible parent becomes a question too/);
    assert.match(duplicates, /numbered question for grilling's first round, with a recommended pick/);
  });

  test('the run folder is removed after closing it as a duplicate', () => {
    assert.match(SPEC_SKILL, /after closing it as a duplicate/);
  });
});

describe('bodies stay within budget after the prefactor', () => {
  test('both bodies fit 1,500 words', () => {
    for (const flow of ['bug-intake', 'build-up-spec']) {
      assert.ok(words(body(read(`${FLOWS}${flow}/SKILL.md`))) <= 1500, `${flow} body is over budget`);
    }
  });

  test('the grilling branches moved to branches.md behind a pointer', () => {
    assert.match(SPEC_SKILL, /each branch \[branches\.md\]\(branches\.md\) lists/);
    assert.match(flat(read(`${FLOWS}build-up-spec/branches.md`)), /\*\*Beneficiary and measure\*\*[^]*\*\*Level\*\*/);
    assert.ok(!SPEC_SKILL.includes('**Beneficiary and measure**'));
  });
});

describe('the README names the changes and the diagram ends the duplicate in a stadium', () => {
  const readme = read('README.md');
  const entry = (name) => flat(readme.match(new RegExp(`- \\*\\*\\[\`${name}\`\\][^]*?(?=\\n- \\*\\*\\[|\\n<!-- flows:end)`))?.[0] ?? '');

  test('each flow\'s entry names the run folder, build-up-spec its duplicate handling', () => {
    assert.match(entry('bug-intake'), /takes a run folder from a caller/);
    assert.match(entry('build-up-spec'), /closes a duplicate\s+as `bug-intake` does[^.]*run folder from a caller/);
  });

  test('build-up-spec\'s duplicate ends in a stadium', () => {
    assert.match(readme, /specSurvey -->\|duplicate:[^|]*\| \w+\(\[Run stops:/);
  });
});
