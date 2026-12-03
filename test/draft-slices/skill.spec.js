import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { skill } from '../helpers/skill-text.js';

// draft-slices (MEI-226, R21 and R43).
const { text, section } = skill('sdlc/atomic/draft-slices');

describe('draft-slices', () => {
  test('R21: each slice has its blocking edges, coverage, seams and value test', () => {
    const breakdown = section('Breakdown');
    for (const field of ['**Blocked by**', '**Covers**', '**Seams**', '**Value test**']) {
      assert.ok(breakdown.includes(field), `a slice has no ${field}`);
    }
  });

  test('R21: then the coverage table and every requirement left uncovered', () => {
    assert.match(section('Breakdown'), /coverage table[^.]*uncovered/i);
  });

  test('keeps the vertical-slice rules and the wide-refactor exception', () => {
    assert.match(text, /<vertical-slice-rules>/);
    assert.match(text, /\*\*Wide refactors are the exception to vertical slicing\.\*\*/);
  });

  test('R43: keeps the credit for the slicing rules', () => {
    assert.match(text, /adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"/);
  });
});
