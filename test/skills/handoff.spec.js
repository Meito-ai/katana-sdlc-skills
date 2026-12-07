import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// MEI-257: a wrong-kind input moves to the other intake flow instead of stopping (R17, R18, R22, R23, R39).

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');
const FLOWS = 'src/skills/sdlc/flows/';
const body = (markdown) => markdown.replace(/^---\r?\n[\s\S]*?\r?\n---/, '');
const words = (text) => text.split(/\s+/).filter(Boolean).length;
const QUESTION = 'Does this report something broken or ask for something new?';

const BUG_SKILL = flat(read(`${FLOWS}bug-intake/SKILL.md`));
const SPEC_SKILL = flat(read(`${FLOWS}build-up-spec/SKILL.md`));
const BUG = flat(read(`${FLOWS}bug-intake/handoff.md`));
const SPEC = flat(read(`${FLOWS}build-up-spec/handoff.md`));

describe('AC1: bug-intake hands a feature request to build-up-spec', () => {
  test('step 2 routes blocked: not a bug to handoff.md', () => {
    assert.match(BUG_SKILL, /`blocked: not a bug`[^.]*\. Hand it off, as \[handoff\.md\]\(handoff\.md\) says/);
  });

  test('the hand-off records the kind, runs build-up-spec on the input and folder, and asks nothing', () => {
    assert.ok(BUG.includes(`\`${QUESTION} -> feature (provisional)\``));
    assert.match(BUG, /Run `build-up-spec` on the run's input[^.]*handing it `<run>`\. Nobody is asked/);
  });
});

describe('AC2: build-up-spec hands a bug to bug-intake', () => {
  test('step 3 routes blocked: not a feature to handoff.md', () => {
    assert.match(SPEC_SKILL, /`blocked: not a feature`[^.]*\. Hand it off, as \[handoff\.md\]\(handoff\.md\) says/);
  });

  test('the hand-off records the kind, runs bug-intake on the input and folder, and asks nothing', () => {
    assert.ok(SPEC.includes(`\`${QUESTION} -> bug (provisional)\``));
    assert.match(SPEC, /Run `bug-intake` on the run's input[^.]*handing it `<run>`\. Nobody is asked/);
  });
});

describe('AC3: a handed-over run that is still the wrong kind asks one question and does not hand back', () => {
  for (const [name, text] of [['bug-intake', BUG], ['build-up-spec', SPEC]]) {
    test(`${name}: at most once, then the one question`, () => {
      assert.match(text, /hands off at most once per run/i);
      assert.match(text, /## Handed over, and the kind is still wrong[^]*would hand it back[^]*that one question and nothing else/);
      assert.ok(text.includes('`bug` and `feature` as its options'));
    });
  }

  test('bug-intake opens its spec gate for it', () => {
    assert.match(BUG, /Open the \[spec gate\]\(spec-gate\.md\) with that one question/);
    assert.match(flat(read(`${FLOWS}bug-intake/spec-gate.md`)), /handed-over run that is still the wrong kind/);
  });

  test('build-up-spec opens grilling\'s first round for it', () => {
    assert.match(SPEC, /Open grilling's first round with that one question/);
  });
});

describe('AC4: a run folder is reused only for the same inputs', () => {
  for (const [name, text] of [['bug-intake', BUG], ['build-up-spec', SPEC]]) {
    test(`${name} reuses an output only when the skill would run with the same inputs`, () => {
      assert.match(text, /Reuse an output already in the folder only when the skill would run with the same inputs[^.]*\. Otherwise run the skill again/);
    });
  }

  test('bug-intake reruns survey-area, because expected is a new input', () => {
    assert.match(BUG, /`survey-area` runs again here, because `expected` is a new input/);
    assert.match(BUG_SKILL, /run `survey-area`[^]*even when the folder holds notes, as `expected` is a new input/);
  });

  test('step 1 of each flow takes the folder a caller passes', () => {
    for (const text of [BUG_SKILL, SPEC_SKILL]) assert.match(text, /or take the one a caller passes, as \[handoff\.md\]\(handoff\.md\) says/);
  });
});

describe('AC5: build-up-spec treats a duplicate the way bug-intake does', () => {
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

describe('AC6: with the other flow not installed, the input stops and names the line that installs it', () => {
  test('bug-intake', () => {
    assert.match(BUG, /Check that `build-up-spec` is deployed[^]*If it is not, stop[^]*`apm install build-up-spec@katana`/);
  });

  test('build-up-spec', () => {
    assert.match(SPEC, /Check that `bug-intake` is deployed[^]*If it is not, stop[^]*`apm install bug-intake@katana`/);
  });
});

describe('AC7: bodies stay within budget after the prefactor', () => {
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

describe('AC8: the README names the hand-off, the diagram ends it in a stadium, a changeset ships', () => {
  const readme = read('README.md');
  const entry = (name) => flat(readme.match(new RegExp(`- \\*\\*\\[\`${name}\`\\][^]*?(?=\\n- \\*\\*\\[|\\n<!-- flows:end)`))?.[0] ?? '');
  const diagram = readme.match(/```mermaid\n(flowchart[^]*?)```/g).find((block) => block.includes('subgraph bug'));

  test('each flow\'s entry names the hand-off', () => {
    assert.match(entry('bug-intake'), /hands? (?:a|the) feature request to `build-up-spec`/i);
    assert.match(entry('build-up-spec'), /hands? (?:a|the) bug to `bug-intake`/i);
  });

  test('each hand-off ends in a stadium that names the other flow', () => {
    assert.match(diagram, /bugRestate -->\|not a bug\| \w+\(\[[^\]]*build-up-spec[^\]]*\]\)/);
    assert.match(diagram, /specRestate -->\|not a feature\| \w+\(\[[^\]]*bug-intake[^\]]*\]\)/);
  });
});
