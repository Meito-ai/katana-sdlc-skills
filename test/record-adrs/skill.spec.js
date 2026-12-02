import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { skill } from '../helpers/skill-text.js';

// record-adrs (MEI-226, R29).
const { section } = skill('sdlc/atomic/record-adrs');

describe('record-adrs', () => {
  test('R29: commits the approved ADRs and a backfill for each decision no ADR records yet', () => {
    const record = section('Record');
    assert.match(record, /Commit each ADR in `approved`/);
    assert.match(record, /an accepted ADR for each implementation decision of significant impact that the issue implements and no ADR records yet/);
  });

  test('R29: returns the list of ADRs', () => {
    assert.match(section('Outputs'), /\*\*`output`\*\* \(required\): the path the list of ADRs is written to/);
  });

  test('uses Spotify\'s criteria when the repo has none', () => {
    assert.match(section('Significant impact'), /Spotify/);
  });
});
