import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { read, skill } from '../helpers/skill-text.js';

// build-issue (MEI-226, R30, R31, R40 and R43).
const DIR = 'sdlc/atomic/build-issue';
const { text, section } = skill(DIR);

describe('build-issue', () => {
  test('R30: pins each guard criterion first, then builds test-first with tdd at the issue\'s seams', () => {
    const build = section('Build');
    assert.ok(build.indexOf('`(guard)`') < build.indexOf('`tdd`'), 'the guards are not pinned first');
    assert.match(build, /Run `tdd` at the issue's testing seams/);
  });

  test('R30: a bug starts with diagnosing-bugs', () => {
    assert.match(section('Build'), /A bug starts with `diagnosing-bugs`/);
  });

  test('R30: answers the upstream skills\' questions from its inputs, and commits in small steps', () => {
    const build = section('Build');
    assert.match(build, /answer it from the inputs/);
    assert.match(build, /commit in small steps/);
  });

  test('R30: returns a build report mapping each criterion to its test', () => {
    assert.match(section('Build report'), /each criterion[^.]*the test that covers it/);
  });

  test('R31: an unlisted seam, a contradicted decision or a new decision is a decision needed', () => {
    const results = section('Results');
    assert.match(results, /needs a seam the issue doesn't list/);
    assert.match(results, /contradicts an approved decision/);
    assert.match(results, /needs a new decision/);
  });

  test('R40: declares tdd and diagnosing-bugs in its own manifest and says so in prose', () => {
    const manifest = read(`${DIR}/apm.yml`);
    assert.match(manifest, /engineering\/tdd/);
    assert.match(manifest, /engineering\/diagnosing-bugs/);
    assert.doesNotMatch(manifest, /codebase-design/);
    assert.match(section('Requirements'), /`tdd` and `diagnosing-bugs`[^.]*`mattpocock\/skills` >= v1\.3\.2/);
  });

  test('R43: keeps the credit for the implement steps', () => {
    assert.match(text, /adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"/);
  });
});
