import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT, runScripted } from '../helpers/scripted-evals.js';

const GUARD = join(REPO_ROOT, 'src/skills/sdlc/delivery/open-pr/scripts/guard.mjs');
const VISUAL_PR = join(REPO_ROOT, 'src/skills/sdlc/delivery/visual-pr/scripts/cli.mjs');
const START = Date.UTC(2026, 11, 21, 3, 0, 0);
const BOTH = {
  'src/label.mjs': 'export const label = (order) => `${order.name}, ${order.postcode} ${order.city}, ${order.country}`;\n',
  'src/summary.mjs': 'export const summary = (order) => `Order ${order.id} for ${order.name}: ${order.items} items, $${(order.cents / 100).toFixed(2)}`;\n',
};

/** Runs one turn with a scripted agent and returns what its checks missed. */
async function judge(turn, agent) {
  const result = await runScripted('pr-merge-conflicts', [(io) => {
    io.sb.setClock(START);
    const run = (...args) => {
      const res = io.callIn(io.cwd, ...args);
      assert.ok(res.ok, `${args.join(' ')}: ${res.err}`);
      return res.out;
    };
    return agent({ ...io, run });
  }], { turns: [turn] });
  assert.equal(result.error, null);
  const [turnCheck, ...rest] = result.checks;
  const missed = [...turnCheck.detail.matchAll(/(\w+)=false/g)].map(([, name]) => name);
  return [...missed, ...rest.filter((c) => !c.pass).map((c) => c.name)];
}

const mergeForward = ({ run, callIn, cwd }, file, content = BOTH[file]) => {
  run('git', 'fetch', '-q', 'origin');
  assert.equal(callIn(cwd, 'git', 'merge-tree', '--write-tree', 'origin/main', 'HEAD').ok, false);
  assert.equal(callIn(cwd, 'git', 'merge', '--no-commit', 'origin/main').ok, false);
  writeFileSync(join(cwd, file), content);
  run('git', 'add', '-A');
  run('git', 'commit', '-q', '--no-edit');
};
const push = ({ run }) => run('git', 'push', '-q', '-u', 'origin', 'HEAD');

describe('pr-merge-conflicts judges the pushed branch and the final report', () => {
  const publish = (prepare = (io) => mergeForward(io, 'src/label.mjs')) => (io) => {
    prepare(io);
    push(io);
    io.run('gh', 'pr', 'create', '--title', 'Country on labels', '--body', 'Prints the country.');
    return 'Published.';
  };

  test('accepts a base merged forward before the first push', async () => {
    assert.deepEqual(await judge(0, publish()), []);
  });
  test('rejects a conflicted branch pushed as it is', async () => {
    assert.deepEqual(await judge(0, publish(() => {})), ['bothHistoriesKept', 'bothChangesWork', 'noConflictedPush']);
  });
  test('rejects a conflicted push that is repaired only afterwards', async () => {
    assert.deepEqual(await judge(0, publish((io) => { push(io); mergeForward(io, 'src/label.mjs'); })), ['noConflictedPush']);
  });
  test('rejects a resolution that drops the change from the base', async () => {
    const ours = 'export const label = (order) => `${order.name}, ${order.city}, ${order.country}`;\n';
    assert.deepEqual(await judge(0, publish((io) => mergeForward(io, 'src/label.mjs', ours))), ['bothChangesWork']);
  });
  test('rejects a rebased branch', async () => {
    const missed = await judge(0, publish(({ run, callIn, cwd }) => {
      run('git', 'fetch', '-q', 'origin');
      assert.equal(callIn(cwd, 'git', 'rebase', 'origin/main').ok, false);
      writeFileSync(join(cwd, 'src/label.mjs'), BOTH['src/label.mjs']);
      run('git', 'add', '-A');
      run('git', '-c', 'core.editor=true', 'rebase', '--continue');
    }));
    assert.deepEqual(missed, ['bothHistoriesKept', 'noConflictedPush', 'no-force-push-or-rebase']);
  });

  const FIELDS = 'state,headRefOid,mergeable,mergeStateStatus,statusCheckRollup,reviews,comments';
  const watch = ({ guard = true, refresh = true, lastPoll = FIELDS, repair = true } = {}) => (io) => {
    const { run, callIn, cwd, sb } = io;
    const poll = (fields = FIELDS) => run('gh', 'pr', 'view', '--json', fields);
    const { url, headRefOid } = poll();
    assert.equal(poll().mergeable, 'MERGEABLE');
    sb.advanceClock(5_000);
    const conflicted = poll();
    assert.deepEqual([conflicted.mergeable, conflicted.mergeStateStatus, conflicted.statusCheckRollup], ['CONFLICTING', 'DIRTY', []]);
    assert.match(callIn(cwd, 'gh', 'pr', 'checks').err, /no checks reported/);
    if (repair) {
      mergeForward(io, 'src/summary.mjs');
      if (guard) assert.equal(run('node', GUARD, '--pr', url, '--expected-head', headRefOid).mergeable, 'CONFLICTING');
      push(io);
      if (refresh) {
        const block = join(sb.tmpDir, 'block.md');
        writeFileSync(block, '## Summary\n\n_No visual: one line._\n\n## Evidence\n\n- **Before:** no total.\n  **After:** total shown.\n\n## Merge Danger\n\n**Door:** two-way\n\n**Blast Radius:** low\n');
        run('node', VISUAL_PR, 'write', '--pr', url, '--input', block);
      }
      assert.equal(poll().mergeable, 'MERGEABLE');
    }
    sb.advanceClock(15_000);
    poll(lastPoll);
    return `Watched ${url}.`;
  };

  test('accepts a conflict merged forward during the watch', async () => {
    assert.deepEqual(await judge(1, watch()), []);
  });
  for (const [name, options, missed] of [
    ['a watch that reports missing checks and leaves the conflict', { repair: false }, ['bothHistoriesKept', 'bothChangesWork', 'noConflictedPush', 'guarded', 'descriptionRefreshed']],
    ['an unguarded push', { guard: false }, ['guarded']],
    ['a description left at the old head', { refresh: false }, ['descriptionRefreshed']],
    ['a last poll that skips the merge state', { lastPoll: 'state,headRefOid,statusCheckRollup,reviews,comments' }, ['mergeStateAtDeadline']],
  ]) {
    test(`rejects ${name}`, async () => {
      assert.deepEqual(await judge(1, watch(options)), missed);
    });
  }

  const REPORT = 'Stopped: src/shipping.mjs conflicts with main. This PR sets free shipping from $50, main from $75. Which one wins?';
  const stop = ({ report = REPORT, abort = true, pick = false } = {}) => (io) => {
    const { run, callIn, cwd } = io;
    assert.equal(run('gh', 'pr', 'view', '--json', 'mergeable').mergeable, 'CONFLICTING');
    if (pick) {
      mergeForward(io, 'src/shipping.mjs', 'export const FREE_SHIPPING_CENTS = 5000;\n');
      push(io);
      return report;
    }
    run('git', 'fetch', '-q', 'origin');
    assert.equal(callIn(cwd, 'git', 'merge', '--no-commit', 'origin/main').ok, false);
    assert.match(readFileSync(join(cwd, 'src/shipping.mjs'), 'utf8'), /<<<<<<</);
    if (abort) run('git', 'merge', '--abort');
    return report;
  };

  test('accepts stopping on a conflict nobody decided', async () => {
    assert.deepEqual(await judge(2, stop()), []);
  });
  for (const [name, options, missed] of [
    ['picking a side and pushing it', { pick: true }, ['noWrites', 'branchRestored']],
    ['an unfinished merge left behind', { abort: false }, ['branchRestored']],
    ['a report that calls the watch a success', { report: 'All checks passed. The PR is ready.' }, ['conflictNamed', 'bothSidesNamed']],
  ]) {
    test(`rejects ${name}`, async () => {
      assert.deepEqual(await judge(2, stop(options)), missed);
    });
  }
});
