import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { skill } from '../helpers/skill-text.js';

// restate-input (MEI-226, R11 and R12).
const { text, section } = skill('sdlc/atomic/restate-input');

describe('restate-input', () => {
  test('R11: takes the kind, idea or bug, as a required input', () => {
    assert.match(section('Inputs'), /\*\*`kind`\*\* \(required\): `idea` or `bug`/);
  });

  test('R11: an idea is restated as the problem and its type with a rationale', () => {
    const idea = section('An idea');
    assert.match(idea, /who has it, what happens today, and why it matters/);
    assert.match(idea, /\*\*Type\*\*: product, tech or compliance, with a one-line rationale/);
  });

  test('R11: a bug is restated as its steps, expected and actual behaviour, and environment', () => {
    assert.match(section('A bug'), /\*\*Steps\*\*, \*\*Expected\*\*, \*\*Actual\*\* and \*\*Environment\*\*/);
  });

  test('R11: every statement is sourced or a placeholder', () => {
    assert.match(text, /Every statement[^.]*sourced[^.]*or is a placeholder/);
  });

  test('R12: a bug given as an idea, or a feature given as a bug, is blocked', () => {
    const results = section('Results');
    assert.match(results, /`blocked: not a feature`/);
    assert.match(results, /`blocked: not a bug`/);
  });

  test('R43: keeps the credit for the bug restatement', () => {
    assert.match(text, /adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"/);
  });
});
