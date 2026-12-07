import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, test } from 'node:test';

import { skill } from '../helpers/skill-text.js';

// MEI-250: what a tracker does to Markdown (escaped brackets, a fenced file) must not change what a skill reads.

/** The skills that read `decisions` (AC2, AC3). */
const READERS = ['check-ready', 'draft-prd', 'draft-issue', 'draft-slices', 'draft-design', 'reproduce-bug', 'build-issue', 'outcome-framing', 'triage-request'];

/** The rule every reader states, word for word, in its `decisions` input. */
const READ_SENTENCE =
  'Reads it as published Markdown: one wrapping code fence, with or without a language tag, is removed and a backslash before a punctuation mark is ignored. ' +
  'A non-blank line that is not `<question> -> <answer> (<who answered>)`, where `(provisional)` may stand for who answered, ends the run `blocked: decisions is malformed`.';

/** The `decisions` item of a skill's Inputs, up to the next item. */
function decisionsItem(path) {
  const inputs = skill(path).section('Inputs');
  const start = inputs.indexOf('- **`decisions`**');
  assert.notEqual(start, -1, `${path} has no decisions input`);
  const next = inputs.indexOf(' - **`', start + 1);
  return inputs.slice(start, next === -1 ? undefined : next);
}

describe('decisions read as published Markdown', () => {
  for (const name of READERS) {
    const path = `sdlc/atomic/${name}`;

    test(`AC2: ${name} states how it reads a fenced or escaped decisions file`, () => {
      assert.ok(decisionsItem(path).includes(READ_SENTENCE), `${name}: decisions input lacks the shared reading rule`);
    });

    test(`AC3: ${name} lists blocked: decisions is malformed among its results`, () => {
      assert.ok(skill(path).section('Results').includes('decisions is malformed'), `${name}: no malformed result`);
    });
  }
});

describe('placeholders read as published Markdown', () => {
  test('AC1: check-ready counts a tracker-escaped placeholder, so it ends blocked: placeholder in criteria', () => {
    const steps = skill('sdlc/atomic/check-ready').section('Criteria');
    assert.ok(steps.includes('`[add …]`'), 'no definition of a placeholder');
    assert.ok(steps.includes('`\\[add bound\\]`'), 'no escaped example');
    assert.match(steps, /with or without backslash escapes/);
  });

  test('triage-design reads a tracker-escaped design placeholder the same way', () => {
    assert.match(skill('sdlc/atomic/triage-design').text, /with or without backslash escapes/);
  });
});

describe('fixtures for the recorded runs', () => {
  const DIR = new URL('./fixtures/published-markdown/', import.meta.url);
  const fixture = (file) => readFileSync(new URL(file, DIR), 'utf8');

  test('the escaped issue holds an escaped placeholder under its criteria, and no plain one', () => {
    const issue = fixture('escaped-issue.md');
    assert.match(issue, /\\\[add bound\\\]/);
    assert.doesNotMatch(issue, /(?<!\\)\[add /);
  });

  test('the original, escaped and fenced decisions files hold the same answers', () => {
    const unescape = (text) => text.replace(/\\(?=[!-/:-@[-`{-~])/g, '');
    const unfence = (text) => text.replace(/^```[^\n]*\n([\s\S]*?)\n```\s*$/, '$1');
    const original = fixture('decisions-original.md').trim();
    assert.equal(unescape(fixture('decisions-escaped.md')).trim(), original);
    assert.equal(unfence(fixture('decisions-fenced.md')).trim(), original);
    assert.notEqual(fixture('decisions-escaped.md').trim(), original);
  });

  test('the reformatted decisions file holds a line that is not question -> answer (who)', () => {
    const line = /^.+ -> .+ \(.+\)$/;
    const bad = fixture('decisions-reformatted.md').split('\n').filter((l) => l.trim() && !line.test(l));
    assert.ok(bad.length > 0);
  });

  test('every fixture is listed here', () => {
    assert.deepEqual(readdirSync(DIR).sort(), [
      'decisions-escaped.md',
      'decisions-fenced.md',
      'decisions-original.md',
      'decisions-reformatted.md',
      'escaped-issue.md',
    ]);
  });
});
