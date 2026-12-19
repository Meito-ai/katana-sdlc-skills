import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { SCENARIOS } from '../../eval/scenarios.js';
import { DEDICATED_GRADER_SCENARIOS, WORKSPACE_SHARDS } from '../helpers/scenario-workspaces.js';
import { REPO_ROOT } from '../helpers/skills.js';

test('a spec file exists for every workspace shard, so no scenario goes unchecked', () => {
  for (let shard = 1; shard <= WORKSPACE_SHARDS; shard += 1) {
    assert.ok(existsSync(join(import.meta.dirname, `scenario-workspaces-${shard}.spec.js`)), `missing shard ${shard}`);
  }
});

test('every scenario omitted from the catch-all shards is exercised in its named dedicated grader spec', () => {
  const catalogIds = new Set(SCENARIOS.map((s) => s.id));
  const specCache = new Map();
  for (const [id, specRel] of DEDICATED_GRADER_SCENARIOS) {
    assert.ok(catalogIds.has(id), `dedicated override names unknown scenario ${id}`);
    if (!specCache.has(specRel)) {
      const fullPath = join(REPO_ROOT, specRel);
      assert.ok(existsSync(fullPath), `missing dedicated spec ${specRel} for ${id}`);
      specCache.set(specRel, readFileSync(fullPath, 'utf8'));
    }
    const text = specCache.get(specRel);
    const shortId = id.replace(/^implement-issue\//, '');
    assert.ok(text.includes(id) || text.includes(shortId), `${specRel} does not cover ${id}`);
  }
});
