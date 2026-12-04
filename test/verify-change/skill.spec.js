import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The text of verify-change (MEI-214, AC1-AC10; MEI-225, AC3-AC5, AC8, AC10 and AC13). The atomic contract spec
// (test/skills/atomic-contract.spec.js) covers MEI-214 AC11.

const SKILL = new URL('../../src/skills/sdlc/atomic/verify-change/SKILL.md', import.meta.url);
const TEXT = readFileSync(SKILL, 'utf8').replace(/\s+/g, ' ');

/** The body of the `### <title>` or `## <title>` section, up to the next heading. */
function section(title) {
  const start = TEXT.search(new RegExp(`#{2,3} ${title}`));
  assert.notEqual(start, -1, `no section "${title}"`);
  const rest = TEXT.slice(start + title.length + 4);
  const next = rest.search(/ #{2,3} /);
  return next === -1 ? rest : rest.slice(0, next);
}

describe('verify-change runs the repo checks', () => {
  test('AC1: runs each command on the Checks line and records its result', () => {
    const step = section('2. Checks');
    assert.match(step, /Run each command on the `Checks:` line/);
    assert.match(step, /record the command, its exit code and the last lines of its output/);
  });

  test('AC2: the report carries the commit it ran on, as its first line', () => {
    assert.match(section('1. Preconditions'), /`git rev-parse HEAD`/);
    assert.match(section('Report'), /# Verification report Commit: <full sha of HEAD>/);
  });

  test('AC3: blocks without a Checks line', () => {
    assert.match(TEXT, /`blocked: missing Checks line`/);
    assert.match(section('1. Preconditions'), /no `Checks:` line/);
  });

  test('AC4: a failing check is recorded and the run still ends done', () => {
    const step = section('2. Checks');
    assert.match(step, /A command that fails[^.]*is a recorded result, and the run goes on to end `done`/);
  });

  test('AC5: blocks on uncommitted changes', () => {
    assert.match(section('1. Preconditions'), /`git status --porcelain`[^.]*`blocked: uncommitted changes`/);
  });
});

// MEI-231: the mutation and evidence steps, each reached by only some runs, live in sibling files.
const sibling = (file) => readFileSync(new URL(file, SKILL), 'utf8').replace(/\s+/g, ' ');
const MUTATION = sibling('mutation.md');
const EVIDENCE = sibling('evidence.md');

describe('verify-change mutation testing', () => {
  test('AC6: runs the Mutation command on the changed code and lists surviving mutants', () => {
    const step = section('3. Mutation');
    assert.match(step, /Skip this step when the katana block has no `Mutation:` line[^#]*\[mutation\.md\]\(mutation\.md\)/);
    assert.match(MUTATION, /Run the `Mutation:` command on them/);
    assert.match(MUTATION, /surviving mutants/);
    assert.match(TEXT, /Surviving mutants: none \| not recorded/);
  });
});

describe('verify-change evidence', () => {
  test('AC7: collects evidence per user-visible criterion with the harness browser or computer-use tool', () => {
    const step = EVIDENCE;
    assert.match(step, /For each user-visible criterion, collect one piece of e2e evidence/);
    assert.match(step, /browser tool or a computer-use tool, use it/);
  });

  test('AC8: falls back to the E2E command when the harness has no such tool', () => {
    assert.match(EVIDENCE, /Without one:[^.]*run the `E2E:` command/);
  });

  test('AC9: records a gap and its reason for a criterion without evidence', () => {
    const step = EVIDENCE;
    assert.match(step, /Record it as a \*\*gap\*\*, with the reason/);
    assert.match(step, /every user-visible criterion is in the report, with evidence or a gap/);
  });

  test('AC10: missing evidence still ends done', () => {
    assert.match(EVIDENCE, /Missing evidence does not change the result\. The run still ends `done`/);
  });

  test('evidence stays off unless the caller passes an evidence directory', () => {
    assert.match(section('4. Evidence'), /Skip this step when no `evidence` directory was passed; the report says `Evidence: off`\. Otherwise follow \[evidence\.md\]\(evidence\.md\)/);
    assert.doesNotMatch(TEXT, /`on` or `off`|`evidence` is not `on`/);
  });
});

describe('verify-change gives its report and evidence through ports (MEI-225)', () => {
  test('AC1: the report goes to the required output port, the evidence to an optional directory port', () => {
    const outputs = section('Outputs');
    assert.match(outputs, /\*\*`output`\*\* \(required\): the path the report is written to/);
    assert.match(outputs, /\*\*`evidence`\*\* \(optional\): a directory for the e2e evidence\. Passing it turns evidence on/);
    assert.match(section('Results'), /a required input is absent or unreadable, or no `output` was passed/);
  });

  test('AC3, AC4: writes its ports only when it ends done, overwriting what is there and leaving other files', () => {
    const outputs = section('Outputs');
    assert.match(outputs, /Writes its ports only on `done`, overwriting any file there, and no other file\./);
    assert.match(outputs, /overwriting a file of the same name and leaving the others/);
  });

  test('AC5: a port that is one of its inputs is blocked', () => {
    assert.match(section('1. Preconditions'), /`output` or `evidence` is the path of one of the inputs[^.]*: `blocked: output overwrites <input>`/);
    assert.match(section('Results'), /`output overwrites <input>`/);
  });

  test('AC8: done names the output', () => {
    assert.match(section('Results'), /`done`: `done: <output>`/);
    assert.match(section('5. Report'), /end with `done: <output>`/);
  });

  test('AC10: both clean-tree checks ignore the paths passed to it', () => {
    assert.match(section('1. Preconditions'), /apart from the paths passed to the skill and anything inside a passed directory: `blocked: uncommitted changes`/);
    assert.match(section('2. Checks'), /apart from the paths passed to the skill and anything inside a passed directory/);
  });

  test('AC13: writes each piece of evidence as <AC id>.<ext> in the evidence directory, and the report lists each path', () => {
    const step = EVIDENCE;
    assert.match(step, /`<evidence>\/<criterion id>\.<ext>`, creating the directory when it is missing/);
    assert.match(step, /The report lists each file's path as written/);
    // The report template holds headings of its own, so read on from `## Report` to the end.
    const report = TEXT.slice(TEXT.indexOf('## Report'));
    assert.match(report, /Evidence: off \| <evidence>/);
    assert.match(report, /\| AC1 \| evidence \| `<evidence>\/AC1\.png` \|/);
  });
});
