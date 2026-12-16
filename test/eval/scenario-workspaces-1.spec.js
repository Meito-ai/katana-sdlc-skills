import { describe } from 'node:test';

import { registerWorkspaceShard } from '../helpers/scenario-workspaces.js';

// One of four shards of the catalog-wide workspace check; see test/helpers/scenario-workspaces.js.
describe('scenario workspaces (shard 1 of 4)', () => registerWorkspaceShard(0));
