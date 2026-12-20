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
  for (const folder of ['src/skills/sdlc/planning/one', 'src/skills/sdlc/tracker/issue-tracker', 'src/skills/two']) {
    mkdirSync(join(cwd, folder), { recursive: true });
    writeFileSync(join(cwd, folder, 'SKILL.md'), '');
  }
  mkdirSync(join(cwd, 'test/demo'), { recursive: true });
  writeFileSync(join(cwd, 'README.md'), '# Guide\n<!-- stats:start -->\nold\n<!-- stats:end -->\n');
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // Run a real, independent suite in this fixture.
  return {
    cwd,
    read: () => readFileSync(join(cwd, 'README.md'), 'utf8'),
    suite: (body) => writeFileSync(join(cwd, 'test/demo/run.spec.js'), body),
    run: (...args) => spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env }),
  };
}

test('adding or removing an offline test needs no README edit, while empty, skipped or failing suites still fail', (t) => {
  const { cwd, read, run, suite } = fixture(t);
  const one = "require('node:test')('first', () => {});";
  suite(one);
  const write = run('--write');
  assert.equal(write.status, 0, write.stderr);
  assert.match(write.stdout, /All 1 offline tests passed/);
  const fresh = read();
  assert.match(fresh, /^# Guide\n<!-- stats:start -->/);
  assert.match(fresh, /\*\*3\*\* published skills/);
  assert.match(fresh, /\*\*5\*\* optional end-to-end evaluation scenarios/);
  assert.doesNotMatch(fresh, /offline tests passed/, 'README inventory omits the offline test count');
  assert.equal(run().status, 0);

  // Adding a passing test reports the new total in output without requiring a README edit.
  suite(one + "require('node:test')('second', () => {});");
  const added = run();
  assert.equal(added.status, 0, added.stderr);
  assert.match(added.stdout, /All 2 offline tests passed/);
  assert.equal(read(), fresh);

  // Removing a test back to 1 still passes with no README edit.
  suite(one);
  const removed = run();
  assert.equal(removed.status, 0, removed.stderr);
  assert.match(removed.stdout, /All 1 offline tests passed/);

  // Empty spec file, missing suite, skipped and failing suites all fail without touching README.
  suite('');
  assert.equal(run().status, 1, 'an empty spec file must fail');
  assert.equal(read(), fresh);

  rmSync(join(cwd, 'test/demo/run.spec.js'));
  assert.equal(run().status, 1, 'an empty suite with no spec files must fail');
  assert.equal(read(), fresh);

  suite(one + "require('node:test').skip('skipped', () => {});");
  assert.equal(run().status, 1, 'a skipped test must fail');
  assert.equal(read(), fresh);

  suite(one + "require('node:test')('third', () => {throw Error('broken')});");
  const failure = run('--write');
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /broken/);
  assert.equal(read(), fresh);
});
