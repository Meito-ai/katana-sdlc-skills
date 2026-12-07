import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

  test('MEI-254 AC1: a bug ready to build carries a Spec review: line, after the Bug: line', () => {
    const results = section('Results');
    const bug = results.indexOf('`Bug: yes`');
    for (const line of ['Spec review: required (<reasons>)', 'Spec review: not required']) {
      const at = results.indexOf(`\`${line}\``);
      assert.ok(at > bug && bug !== -1, `no ${line} after the Bug: line`);
    }
  });

  test('MEI-254 AC2: a provisional answer in decisions makes review required, named as a reason', () => {
    assert.match(section('Inputs'), /\*\*`decisions`\*\* \(optional\)/);
    const review = section('Spec review');
    assert.match(review, /whose last line is `\(provisional\)`/);
    assert.match(review, /`provisional: <question>`/);
  });

  test('MEI-254 AC3: an expected behaviour that neither the report, the docs nor the tests back makes review required', () => {
    for (const input of ['area-notes', 'reproduction']) {
      assert.match(section('Inputs'), new RegExp(`\\*\\*\`${input}\`\\*\\* \\(optional\\)`));
    }
    const review = section('Spec review');
    assert.match(review, /`expected behaviour unsourced`/);
    assert.match(review, /neither the report, the docs nor the tests/);
    assert.match(review, /The item's drafted sections do not back themselves/);
  });

  test('MEI-254 AC4: with no reason holding, review is not required', () => {
    assert.match(section('Spec review'), /When no reason holds, `Spec review: not required`/);
  });

  test('MEI-254 AC5: an item that is not a bug gets no Spec review: line', () => {
    assert.match(section('Results'), /After `Bug: yes` only, `Spec review:/);
    assert.match(section('Spec review'), /Only after `Bug: yes`\./);
  });

  test('MEI-254 AC7: the README contract row names the new inputs and the Spec review: line', () => {
    const row = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
      .split('\n')
      .find((line) => line.startsWith('| [`check-ready`]'));
    for (const input of ['decisions', 'area-notes', 'reproduction']) assert.ok(row.includes(`\`${input}\``), `no ${input}`);
    assert.ok(row.includes('`Spec review: required (<reasons>)`') && row.includes('`not required`'), 'no Spec review: line');
  });

  test('makes the two routing judgments: trivial text, and an epic one session can build', () => {
    assert.match(section('Trivial text'), /touches no behaviour, contract, state, observability or architecture/);
    assert.match(section('An epic with no children'), /one fresh session can finish it end to end and verify it/);
  });
});
