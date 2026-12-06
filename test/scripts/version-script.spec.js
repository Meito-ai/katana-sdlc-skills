import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, test } from 'node:test';

// The release workflow runs `npm run version` with CI set. It bumps every skill's apm.yml, so the
// lockfile must change with it, but apm 0.39 installs as --frozen whenever CI is set and a lockfile
// exists, and a frozen install refuses the bumped skills. Release run 47611058808 failed this way.
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

describe('npm run version', () => {
  test('records the bumped skills in apm.lock.yaml even with CI set', () => {
    assert.match(pkg.scripts.version, /&& apm install --no-frozen$/);
  });
});
