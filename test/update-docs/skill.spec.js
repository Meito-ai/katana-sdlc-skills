import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { skill } from '../helpers/skill-text.js';

// update-docs (MEI-226, R32).
const { section } = skill('sdlc/atomic/update-docs');

describe('update-docs', () => {
  test('R32: updates and commits each knowledge-base doc the change made stale', () => {
    assert.match(section('Update'), /each doc in the knowledge base whose contract, concept or procedure the change altered/);
    assert.match(section('Update'), /commit/);
  });

  test('R32: returns the list', () => {
    assert.match(section('Outputs'), /\*\*`output`\*\* \(required\): the path the list of updated docs is written to/);
  });
});
