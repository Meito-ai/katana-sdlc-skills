import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';

const script = fileURLToPath(new URL(
  '../../src/skills/sdlc/flows/implement-issue/scripts/rounds.mjs', import.meta.url,
));
const sha = '0123456789abcdef0123456789abcdef01234567';

test('the fix budget survives an interrupted cycle and allows no fourth cycle', (t) => {
  const run = mkdtempSync(join(tmpdir(), 'katana-rounds-'));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  const call = (command, ...args) => spawnSync(process.execPath, [script, command, run, ...args], {
    encoding: 'utf8',
  });
  const read = (command, ...args) => {
    const result = call(command, ...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };

  assert.deepEqual(read('status'), { completed: null, active: null, remaining: 3 });
  assert.deepEqual(read('begin', '0', sha), {
    completed: null, active: { round: 0, commit: sha }, remaining: 3,
  });
  read('complete', '0', sha);
  read('begin', '1', sha);
  assert.deepEqual(read('status'), {
    completed: { round: 0, commit: sha }, active: { round: 1, commit: sha }, remaining: 2,
  });
  assert.notEqual(call('begin', '2', sha).status, 0);
  read('complete', '1', sha);
  read('begin', '2', sha);
  read('complete', '2', sha);
  read('begin', '3', sha);
  assert.deepEqual(read('complete', '3', sha), {
    completed: { round: 3, commit: sha }, active: null, remaining: 0,
  });
  assert.match(call('begin', '4', sha).stderr, /limit/);
});
