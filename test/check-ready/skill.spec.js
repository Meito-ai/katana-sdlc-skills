import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { skill } from '../helpers/skill-text.js';

// check-ready (MEI-226, R26 and R27).
const { section } = skill('sdlc/atomic/check-ready');

describe('check-ready', () => {
  test('R26: done with a report whose first line says how it is ready', () => {
    const results = section('Results');
    for (const line of ['ready: issue', 'ready: epic-as-issue', 'ready: trivial']) {
      assert.ok(results.includes(`\`${line}\``), `no ${line}`);
    }
  });

  test('R26: blocked on what routes elsewhere, or names what is missing', () => {
    const results = section('Results');
    for (const reason of ['slice first', 'needs spec', 'needs reproduction', 'open blocker <id>', 'placeholder in criteria', 'needs-info', 'unconfirmed current behaviour']) {
      assert.ok(results.includes(`\`blocked: ${reason}\``), `no blocked: ${reason}`);
    }
  });

  test('R27: does not block on a blocker it is told to ignore', () => {
    assert.match(section('Inputs'), /\*\*`ignore-blockers`\*\* \(optional\)/);
    assert.match(section('Blockers'), /except those in `ignore-blockers`/);
  });

  test('makes the two routing judgments: trivial text, and an epic one session can build', () => {
    assert.match(section('Trivial text'), /touches no behaviour, contract, state, observability or architecture/);
    assert.match(section('An epic with no children'), /one fresh session can finish it end to end and verify it/);
  });
});
