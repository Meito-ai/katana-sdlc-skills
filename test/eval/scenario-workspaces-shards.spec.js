import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { WORKSPACE_SHARDS } from '../helpers/scenario-workspaces.js';

test('a spec file exists for every workspace shard, so no scenario goes unchecked', () => {
  for (let shard = 1; shard <= WORKSPACE_SHARDS; shard += 1) {
    assert.ok(existsSync(join(import.meta.dirname, `scenario-workspaces-${shard}.spec.js`)), `missing shard ${shard}`);
  }
});
