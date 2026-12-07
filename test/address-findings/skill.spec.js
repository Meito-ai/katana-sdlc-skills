import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The text of address-findings (MEI-217, AC1-AC4; MEI-225, AC3-AC5, AC8, AC10 and AC14). The ledger script's own spec is
// address.spec.js; the atomic contract spec (test/skills/atomic-contract.spec.js) covers MEI-217 AC5.

const DIR = new URL('../../src/skills/sdlc/atomic/address-findings/', import.meta.url);
const TEXT = readFileSync(new URL('SKILL.md', DIR), 'utf8').replace(/\s+/g, ' ');

function section(title) {
  const start = TEXT.search(new RegExp(`#{2,3} ${title}`));
  assert.notEqual(start, -1, `no section "${title}"`);
  const rest = TEXT.slice(start + title.length + 4);
  const next = rest.search(/ #{2,3} /);
  return next === -1 ? rest : rest.slice(0, next);
}

describe('address-findings', () => {
  test('AC1: each open finding gets a fix commit, or an answered or escalated status with a reason', () => {
    const step = section('3. Address');
    assert.match(step, /Give each exactly one outcome/);
    for (const status of ['fixed', 'answered', 'escalated']) assert.match(step, new RegExp(`\`${status}\``));
    assert.match(step, /The reason starts with the commit's short sha/);
    assert.match(section('4. Record'), /address\.mjs apply --ledger <ledger> --output <output> <<'JSON'/);
  });

  test('AC2: a decision-needed finding is recorded as escalated', () => {
    assert.match(section('3. Address'), /`Decision needed: yes` is escalated, whatever\s+else it holds\. Record it as `escalated`/);
    assert.match(section('Results'), /`decision needed`: none/);
  });

  test('AC3: leaves every verdict unchanged', () => {
    assert.match(TEXT, /Verdicts and rounds stay as the reviewer wrote them/);
    assert.match(section('Ledger'), /`Verdict` and `Round`|\*\*Verdict\*\* and \*\*Round\*\* fields are the reviewer's/);
  });

  test('AC4: no ledger ends blocked: missing ledger', () => {
    const step = section('1. Preconditions');
    assert.match(step, /With no ledger passed, that is `blocked: missing ledger`/);
  });
});

describe('address-findings and the ledger outcome (MEI-248)', () => {
  test('AC2: an outcome line that disagrees with the findings is `blocked: malformed ledger`', () => {
    assert.match(section('Results'), /`malformed ledger`[^.]*`Outcome:` line disagrees with its findings/);
    assert.match(section('1. Preconditions'), /`Outcome:` line that disagrees with the findings/);
  });

  test('the output carries the outcome line, which addressing does not change', () => {
    assert.match(section('Ledger'), /`Outcome:` line stays what the reviewer's findings give/);
  });
});

describe('address-findings gives its ledger through a port (MEI-225)', () => {
  test('AC1: the addressed ledger goes to the required output port, and only a missing one blocks', () => {
    assert.match(section('Outputs'), /\*\*`output`\*\* \(required\): the path the addressed ledger is written to/);
    assert.match(section('Results'), /a required input is absent or unreadable, or no `output` was passed/);
  });

  test('AC3, AC4: writes its port only when it ends done, overwriting what is there', () => {
    const outputs = section('Outputs');
    assert.match(outputs, /Writes its ports only on `done`, overwriting any file there, and no other file\./);
  });

  test('AC5: an output that is one of its inputs is blocked', () => {
    assert.match(section('1. Preconditions'), /`output` is the path of one of the inputs[^.]*: `blocked: output overwrites <input>`/);
    assert.match(section('Results'), /`output overwrites <input>`/);
  });

  test('AC8: done names the output', () => {
    assert.match(section('Results'), /`done`: `done: <output>`/);
    assert.match(section('5. Report'), /Then `done: <output>`/);
  });

  test('AC10: the clean-tree check ignores the paths passed to it', () => {
    assert.match(section('1. Preconditions'), /apart from the paths passed to the skill and anything inside a passed directory: `blocked: uncommitted changes`/);
  });

  test('AC14: a fix commit stages only the files that fix changed', () => {
    assert.match(section('3. Address'), /stage the files the fix changed by name \(`git add <file>\.\.\.`\)/i);
    assert.match(section('3. Address'), /a path passed to the skill, which may sit in the worktree, stays out of the commit/);
  });
});
