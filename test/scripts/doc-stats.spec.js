import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../scripts/doc-stats.js', import.meta.url));

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'doc-stats-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const folder of ['src/skills/sdlc/atomic/one', 'src/skills/two']) {
    mkdirSync(join(cwd, folder), { recursive: true });
    writeFileSync(join(cwd, folder, 'SKILL.md'), '');
  }
  mkdirSync(join(cwd, 'test/demo'), { recursive: true });
  writeFileSync(join(cwd, 'README.md'), '# Guide\n<!-- stats:start -->\nold\n<!-- stats:end -->\n');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // Run a real, independent suite in this fixture.
  return {
    read: () => readFileSync(join(cwd, 'README.md'), 'utf8'),
    suite: (body) => writeFileSync(join(cwd, 'test/demo/run.spec.js'), body),
    run: (...args) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env }),
  };
}

test('only a successful suite can replace the README count, and checks never write', (t) => {
  const { read, run, suite } = fixture(t);
  const one = "require('node:test')('first', () => {});";
  suite(one);
  const write = run('--write');
  assert.equal(write.status, 0, write.stderr);
  const fresh = read();
  assert.match(fresh, /^# Guide\n<!-- stats:start -->/);
  assert.match(fresh, /\*\*2\*\* published skills/);
  assert.match(fresh, /\*\*1\*\* atomic/);
  assert.match(fresh, /\*\*1\*\* offline tests/);
  assert.equal(run().status, 0);
  suite(one + "require('node:test')('second', () => {});");
  const stale = run();
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /docs:refresh/);
  assert.equal(read(), fresh);
  suite(one + "require('node:test')('third', () => {throw Error('broken')});");
  const failure = run('--write');
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /broken/);
  assert.equal(read(), fresh);
});
