import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT, sectionOf } from '../helpers/skills.js';

const text = readFileSync(join(REPO_ROOT, 'src/skills/sdlc/adapters/issue-tracker/SKILL.md'), 'utf8');
const flat = (t) => (t ?? '').replace(/\s+/g, ' ');

describe('MEI-311: tracker output stays bounded and writes are read back', () => {
  const reading = flat(sectionOf(text, 'Bounded reads'));
  const writing = flat(sectionOf(text, 'Verified writes'));

  test('reads check the response type, extract sections and summarise candidates', () => {
    assert.match(reading, /check its type before enumerating its keys/);
    assert.match(reading, /extract only the sections the step needs/);
    assert.match(reading, /`<id> · <title> · <state>`/);
  });

  test('a search pages through every result, deduplicates, and fetches full bodies only for plausible matches', () => {
    assert.match(reading, /every page/);
    assert.match(reading, /deduplicate by id/);
    assert.match(reading, /fetch the full body only for plausible matches/);
    assert.match(reading, /reuse evidence that has not changed/);
    assert.match(reading, /pre-publication duplicate search still runs/);
  });

  test('a write is compared with the approved fields, relations included, keeping unrelated edits', () => {
    assert.match(writing, /read the item back and compare it with the approved fields/);
    assert.match(writing, /relations/);
    assert.match(writing, /relation the tracker created from a link in the body/);
    assert.match(writing, /unrelated edits/);
  });
});
