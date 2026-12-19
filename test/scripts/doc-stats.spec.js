import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { inventory } from '../../scripts/doc-stats.js';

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

test('a multi-step scenario of one atomic skill counts as that skill\'s coverage, not as a workflow journey', () => {
  // The runner needs kind journey to run steps; the published inventory counts what the scenario covers.
  const scenarios = [
    { id: 'one/basic', skill: 'one', kind: 'atomic' },
    { id: 'one/two-builds', skill: 'one', skills: ['one'], kind: 'journey' },
    { id: 'journey/flow-rounds', skill: 'a-flow', kind: 'journey' },
    { id: 'journey/handoff', skill: 'one', skills: ['one', 'other'], kind: 'journey' },
    { id: 'one/diagnostic', skill: 'one', suite: 'diagnostic' },
  ];
  const { mandatory, atomic, journeys, diagnostics, evaluated } = inventory(scenarios, new Set(['one', 'other']));
  assert.equal(mandatory.length, 4);
  assert.deepEqual(atomic.map(({ id }) => id), ['one/basic', 'one/two-builds']);
  assert.deepEqual(journeys.map(({ id }) => id), ['journey/flow-rounds', 'journey/handoff']);
  assert.deepEqual(diagnostics.map(({ id }) => id), ['one/diagnostic']);
  assert.deepEqual([...evaluated], ['one']);
});

test('a single-step scenario of a flow skill counts as a workflow scenario, not as atomic coverage', () => {
  const scenarios = [
    { id: 'one/basic', skill: 'one', kind: 'atomic' },
    { id: 'a-flow/decision-gate', skill: 'a-flow', kind: 'atomic' },
  ];
  const { atomic, journeys, evaluated } = inventory(scenarios, new Set(['one']), new Set(['a-flow']));
  assert.deepEqual(atomic.map(({ id }) => id), ['one/basic']);
  assert.deepEqual(journeys.map(({ id }) => id), ['a-flow/decision-gate']);
  assert.deepEqual([...evaluated], ['one']);
});
