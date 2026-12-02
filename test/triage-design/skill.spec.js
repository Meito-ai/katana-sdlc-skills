import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { skill } from '../helpers/skill-text.js';

// triage-design (MEI-226, R28).
const { section } = skill('sdlc/atomic/triage-design');

describe('triage-design', () => {
  test('R28: done with the verdict Design: settled or Design: needed and its reason', () => {
    const verdict = section('Verdict');
    assert.match(verdict, /`Design: settled`/);
    assert.match(verdict, /`Design: needed`/);
    assert.match(section('Results'), /first line is the verdict, and the reason follows/);
  });

  test('settled means no design placeholder, every seam reaches its criteria, and no new decision', () => {
    const verdict = section('Verdict');
    assert.match(verdict, /`\[add key interfaces\]`, `\[add testing seams\]`, `\[add implementation decisions\]`/);
    assert.match(verdict, /every seam reaches its criteria/);
    assert.match(verdict, /no new decision of significant impact/);
  });
});
