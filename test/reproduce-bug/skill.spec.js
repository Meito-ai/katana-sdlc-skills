import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { skill } from '../helpers/skill-text.js';

// reproduce-bug (MEI-226, R13 to R15).
const { text, section } = skill('sdlc/atomic/reproduce-bug');

describe('reproduce-bug', () => {
  test('R13: the report\'s first line names the outcome', () => {
    for (const outcome of ['confirmed', 'insufficient detail', 'failed']) {
      assert.match(section('Report'), new RegExp(`\`Reproduction: ${outcome}\``));
    }
  });

  test('R13: a confirmed report holds the observed against the expected behaviour, and the code path', () => {
    assert.match(section('Report'), /\*\*Confirmed\*\*: the observed output against the expected one, and the \*\*code path\*\*/);
  });

  test('R14: when not confirmed, writes triage notes: what was tried, what is established, a question per missing fact', () => {
    assert.match(section('Outputs'), /\*\*`triage-notes`\*\* \(required\)[^.]*written only when the outcome is not `confirmed`/);
    const notes = section('Triage notes');
    assert.match(notes, /\*\*Reproduction:\*\*/);
    assert.match(notes, /\*\*What we've established so far:\*\*/);
    assert.match(notes, /Each question names the missing fact and how to get it/);
  });

  test('R15: removes every scratch file it created before it ends', () => {
    assert.match(text, /removes every scratch file it created before it ends/);
  });

  test('done whatever the outcome; no decision', () => {
    assert.match(section('Results'), /`done`: `done: <output>`, whatever the outcome/);
    assert.match(section('Results'), /`decision needed`: none/);
  });

  test('R43: keeps the credit for the outcomes and the triage notes', () => {
    assert.match(text, /adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"/);
  });
});
