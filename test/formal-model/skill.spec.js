import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { skill } from '../helpers/skill-text.js';

// formal-model (MEI-226, R25), moved here from implement-issue's and build-up-spec's design steps.
const { section } = skill('sdlc/atomic/formal-model');

describe('formal-model', () => {
  test('R25: drafts the model in the tool the Formal model: line names, else TLA+', () => {
    assert.match(section('Inputs'), /\*\*`tool`\*\* \(optional\): the value of the `Formal model:` line/);
    assert.match(section('Draft'), /in `tool`, else TLA\+/);
  });

  test('R25: checks it before it ends', () => {
    assert.match(section('Check'), /Run the checker/);
  });

  test('R25: each invariant is one plain sentence with the harm it prevents, tied to the code', () => {
    const report = section('Report');
    assert.match(report, /one plain sentence with the harm it prevents/);
    assert.match(report, /the code a reviewer can open/);
  });

  test('R25: the report gives the scope and any counterexample as steps in the code\'s words', () => {
    const report = section('Report');
    assert.match(report, /\*\*Scope\*\*: the bounds and assumptions, and what it leaves out/);
    assert.match(report, /steps in the code's words/);
  });

  test('R25: an acceptance criterion for each invariant, covered by a property test', () => {
    assert.match(section('Report'), /criterion for each invariant[^.]*property test/);
  });
});
