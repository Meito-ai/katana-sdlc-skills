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
  for (const folder of ['src/skills/sdlc/atomic/one', 'src/skills/sdlc/adapters/tracker', 'src/skills/two']) {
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
  assert.match(fresh, /\*\*1\*\* atomic/);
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

test('a multi-step scenario of one atomic skill counts as that skill\'s coverage, not as a workflow journey', () => {
  // The runner needs kind journey to run steps; the published inventory counts what the scenario covers.
  const scenarios = [
    { id: 'one/basic', skill: 'one', kind: 'atomic' },
    { id: 'one/two-builds', skill: 'one', skills: ['one'], kind: 'journey' },
    { id: 'journey/flow-rounds', skill: 'a-flow', kind: 'journey' },
    { id: 'journey/handoff', skill: 'one', skills: ['one', 'other'], kind: 'journey' },
    { id: 'one/diagnostic', skill: 'one', suite: 'diagnostic' },
  ];
  const { mandatory, atomic, adapters, journeys, diagnostics, evaluated, evaluatedAdapters } = inventory(
    scenarios,
    new Set(['one', 'other']),
  );
  assert.equal(mandatory.length, 4);
  assert.deepEqual(atomic.map(({ id }) => id), ['one/basic', 'one/two-builds']);
  assert.deepEqual(adapters, []);
  assert.deepEqual(journeys.map(({ id }) => id), ['journey/flow-rounds', 'journey/handoff']);
  assert.deepEqual(diagnostics.map(({ id }) => id), ['one/diagnostic']);
  assert.deepEqual([...evaluated], ['one']);
  assert.deepEqual([...evaluatedAdapters], []);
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

test('an adapter scenario is counted apart from atomic skills in the evaluation inventory', () => {
  const scenarios = [
    { id: 'one/basic', skill: 'one', kind: 'atomic' },
    { id: 'issue-tracker/bounded-search', skill: 'issue-tracker', kind: 'atomic' },
    { id: 'a-flow/decision-gate', skill: 'a-flow', kind: 'atomic' },
  ];
  const { mandatory, atomic, adapters, journeys, evaluated, evaluatedAdapters } = inventory(
    scenarios,
    new Set(['one']),
    new Set(['a-flow']),
    new Set(['issue-tracker']),
  );
  assert.equal(mandatory.length, 3);
  assert.deepEqual(atomic.map(({ id }) => id), ['one/basic']);
  assert.deepEqual(adapters.map(({ id }) => id), ['issue-tracker/bounded-search']);
  assert.deepEqual(journeys.map(({ id }) => id), ['a-flow/decision-gate']);
  assert.deepEqual([...evaluated], ['one']);
  assert.deepEqual([...evaluatedAdapters], ['issue-tracker']);
});
