import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { skill } from '../helpers/skill-text.js';

// survey-area (MEI-226, R10). The atomic contract spec covers R2.
const { text, section } = skill('sdlc/atomic/survey-area');

describe('survey-area', () => {
  test('R10: the area notes hold the glossary terms, decisions, code and tests read, and prefactoring', () => {
    const notes = section('Area notes');
    for (const part of ['## Glossary terms', '## Recorded decisions', '## Code read', '## Tests read', '## Prefactoring']) {
      assert.ok(notes.includes(part), `the area notes have no ${part}`);
    }
  });

  test('R10: given an expected behaviour, the notes name the code or tests that already produce it', () => {
    assert.match(section('Inputs'), /\*\*`expected`\*\* \(optional\)/);
    assert.match(section('Area notes'), /## Already works/);
    assert.match(text, /by domain concept, not just the item's wording, and records where it looked/);
  });

  test('writes the notes to its output port and needs no decision', () => {
    assert.match(section('Outputs'), /\*\*`output`\*\* \(required\): the path the area notes are written to/);
    assert.match(section('Results'), /`decision needed`: none/);
  });

  test('R43: keeps the credit for the already-works search', () => {
    assert.match(text, /adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"/);
  });
});
