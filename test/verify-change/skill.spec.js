import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The text of verify-change (MEI-214, AC1-AC10). The atomic contract spec
// (test/skills/atomic-contract.spec.js) covers AC11.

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
    assert.match(step, /A command that fails[^.]*is a recorded result, never a reason to stop: the run ends `done`/);
  });

  test('AC5: blocks on uncommitted changes', () => {
    assert.match(section('1. Preconditions'), /`git status --porcelain`[^.]*`blocked: uncommitted changes`/);
  });
});

describe('verify-change mutation testing', () => {
  test('AC6: runs the Mutation command on the changed code and lists surviving mutants', () => {
    const step = section('3. Mutation');
    assert.match(step, /Skip this step when the katana block has no `Mutation:` line/);
    assert.match(step, /Run the `Mutation:` command on them/);
    assert.match(step, /surviving mutants/);
    assert.match(TEXT, /Surviving mutants: none \| not recorded/);
  });
});

describe('verify-change evidence', () => {
  test('AC7: collects evidence per user-visible criterion with the harness browser or computer-use tool', () => {
    const step = section('4. Evidence');
    assert.match(step, /For each user-visible criterion, collect one piece of e2e evidence/);
    assert.match(step, /browser tool or a computer-use tool, use it/);
  });

  test('AC8: falls back to the E2E command when the harness has no such tool', () => {
    assert.match(section('4. Evidence'), /Without one:[^.]*run the `E2E:` command/);
  });

  test('AC9: records a gap and its reason for a criterion without evidence', () => {
    const step = section('4. Evidence');
    assert.match(step, /Record it as a \*\*gap\*\*, with the reason/);
    assert.match(step, /has evidence or a gap/);
  });

  test('AC10: missing evidence still ends done', () => {
    assert.match(section('4. Evidence'), /Missing evidence does not change the result\. The run still ends `done`/);
  });

  test('evidence stays off unless the caller switches it on', () => {
    assert.match(TEXT, /`off` when absent/);
    assert.match(section('4. Evidence'), /Skip this step when `evidence` is not `on`/);
  });
});
