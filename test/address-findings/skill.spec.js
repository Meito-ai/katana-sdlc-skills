import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The text of address-findings (MEI-217, AC1-AC4). The ledger script's own spec is address.spec.js; the
// atomic contract spec (test/skills/atomic-contract.spec.js) covers AC5.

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
    assert.match(section('4. Record'), /address\.mjs apply --ledger <ledger> --output/);
  });

  test('AC2: a decision-needed finding is recorded as escalated', () => {
    assert.match(section('3. Address'), /`Decision needed: yes` is never fixed and never answered\. Record it as `escalated`/);
    assert.match(section('Results'), /`decision needed`: never/);
  });

  test('AC3: leaves every verdict unchanged', () => {
    assert.match(TEXT, /It never touches a verdict or a round/);
    assert.match(section('Ledger'), /`Verdict` and `Round`|\*\*Verdict\*\* and \*\*Round\*\* fields are the reviewer's/);
  });

  test('AC4: no ledger ends blocked: missing ledger', () => {
    const step = section('1. Preconditions');
    assert.match(step, /With no ledger passed, that is `blocked: missing ledger`/);
  });
});
