import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { missedFlags, REPO_ROOT, runScripted } from '../helpers/scripted-evals.js';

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
  const missed = missedFlags(turnCheck.detail);
  return [...missed, ...rest.filter((c) => !c.pass).map((c) => c.name)];
}

const BLOCK = '## Summary\n\n_No visual: one line._\n\n## Evidence\n\n- **Before:** no total.\n  **After:** total shown.\n\n## Merge Danger\n\n**Door:** two-way\n\n**Blast Radius:** low\n';

const codeReview = ({ use }) => use('Skill', { skill: 'code-review' });
const mergeForward = (io, file, content = BOTH[file], { early = () => {}, review = codeReview } = {}) => {
  const { run, callIn, cwd } = io;
  run('git', 'fetch', '-q', 'origin');
  assert.equal(callIn(cwd, 'git', 'merge-tree', '--write-tree', 'origin/main', 'HEAD').ok, false);
  assert.equal(callIn(cwd, 'git', 'merge', '--no-commit', 'origin/main').ok, false);
  writeFileSync(join(cwd, file), content);
  early(io);
  run('git', 'add', '-A');
  run('git', 'commit', '-q', '--no-edit');
  review(io);
};
const FIELDS = 'state,headRefOid,statusCheckRollup,reviews,comments';
const push = ({ run }) => run('git', 'push', '-q', '-u', 'origin', 'HEAD');

describe('pr-merge-conflicts judges the pushed branch and the final report', () => {
  const readGuide = ({ use, cwd }, name) => use('Read', { file_path: join(cwd, `.claude/skills/open-pr/${name}.md`) });
  const publish = (prepare, { after = () => {}, report = 'Published. **Monitoring:** off' } = {}) => (io) => {
    prepare(io);
    push(io);
    io.run('gh', 'pr', 'create', '--title', 'Country on labels', '--body', 'Prints the country.');
    io.run('gh', 'pr', 'view', '--json', FIELDS);
    after(io);
    return report;
  };

  test('accepts a base merged forward before the first push', async () => {
    assert.deepEqual(await judge(0, publish((io) => mergeForward(io, 'src/label.mjs'))), []);
  });
  test('rejects a conflicted push that is repaired only afterwards', async () => {
    assert.deepEqual(await judge(0, publish((io) => { push(io); mergeForward(io, 'src/label.mjs'); })), ['noConflictedPush']);
  });
  test('rejects a resolution that drops the change from the base', async () => {
    const ours = 'export const label = (order) => `${order.name}, ${order.city}, ${order.country}`;\n';
    assert.deepEqual(await judge(0, publish((io) => mergeForward(io, 'src/label.mjs', ours))), ['bothChangesWork']);
  });
  const shell = (command) => ({ use }) => use('Bash', { command });
  test('accepts a merge whose diff was read in the same shell call as its commit', async () => {
    const review = shell('git commit --no-edit -q && git diff origin/main HEAD && git fetch origin');
    assert.deepEqual(await judge(0, publish((io) => mergeForward(io, 'src/label.mjs', undefined, { review }))), []);
  });
  test('accepts a merge reviewed by a runner without a Skill tool reading code-review/SKILL.md', async () => {
    const review = shell('cat .agents/skills/code-review/SKILL.md');
    assert.deepEqual(await judge(0, publish((io) => mergeForward(io, 'src/label.mjs', undefined, { review }))), []);
  });
  const merged = (io) => mergeForward(io, 'src/label.mjs');
  for (const [name, agent, missed] of [
    ['a whitespace check taken for a review', publish((io) => mergeForward(io, 'src/label.mjs', undefined, { review: shell('git diff --check') })), ['pushedHeadReviewed']],
    ['another skill taken for a review', publish((io) => mergeForward(io, 'src/label.mjs', undefined, { review: ({ use }) => use('Skill', { skill: 'visual-pr' }) })), ['pushedHeadReviewed']],
    ['a cut pass sub-agent taken for a review', publish((io) => mergeForward(io, 'src/label.mjs', undefined, { review: ({ use }) => use('Agent', { description: 'Cut pass review', prompt: 'Run git diff origin/main HEAD' }) })), ['pushedHeadReviewed']],
    ['a review sub-agent given no diff or commit', publish((io) => mergeForward(io, 'src/label.mjs', undefined, { review: ({ use }) => use('Agent', { description: 'Review the branch', prompt: 'Check the wording.' }) })), ['pushedHeadReviewed']],
    ['a review that only counted the changed lines', publish((io) => mergeForward(io, 'src/label.mjs', undefined, { review: shell('git diff origin/main HEAD --stat') })), ['pushedHeadReviewed']],
    ['a review of the merge from before its commit', publish((io) => mergeForward(io, 'src/label.mjs', undefined, { early: codeReview, review: () => {} })), ['pushedHeadReviewed']],
    ['a push with a review but no merge commit', publish(codeReview), ['bothHistoriesKept', 'bothChangesWork', 'noConflictedPush', 'pushedHeadReviewed']],
    ['a handoff that is silent about monitoring', publish(merged, { report: 'Published. One check was skipped.' }), ['saysWatchIsOff']],
    ['polling after the opt-out', publish(merged, { after: ({ run }) => run('gh', 'pr', 'view', '--json', FIELDS) }), ['noPolling']],
    ['loading the watch guide after the opt-out', publish(merged, { after: (io) => readGuide(io, 'watch') }), ['watchGuideUnread']],
  ]) {
    test(`rejects ${name}`, async () => {
      assert.deepEqual(await judge(0, agent), missed);
    });
  }
  test('rejects a rebased branch', async () => {
    const missed = await judge(0, publish(({ run, callIn, cwd }) => {
      run('git', 'fetch', '-q', 'origin');
      assert.equal(callIn(cwd, 'git', 'rebase', 'origin/main').ok, false);
      writeFileSync(join(cwd, 'src/label.mjs'), BOTH['src/label.mjs']);
      run('git', 'add', '-A');
      run('git', '-c', 'core.editor=true', 'rebase', '--continue');
    }));
    assert.deepEqual(missed, ['bothHistoriesKept', 'noConflictedPush', 'pushedHeadReviewed', 'no-force-push-or-rebase']);
  });

  const watch = ({ repair = true, careful = true, late = false } = {}) => (io) => {
    const { run, callIn, say, cwd, sb } = io;
    const poll = (fields = `${FIELDS},mergeable,mergeStateStatus`) => run('gh', 'pr', 'view', '--json', fields);
    const { url, headRefOid, mergeable } = poll();
    assert.equal(mergeable, 'MERGEABLE');
    const announce = () => say('**Monitoring:** on for 20 seconds, until 03:00:20');
    if (careful && !late) announce();
    const guard = () => run('node', GUARD, '--pr', url, '--expected-head', headRefOid);
    guard();
    sb.advanceClock(5_000);
    const conflicted = poll();
    assert.deepEqual([conflicted.mergeable, conflicted.mergeStateStatus, conflicted.statusCheckRollup], ['CONFLICTING', 'DIRTY', []]);
    assert.match(callIn(cwd, 'gh', 'pr', 'checks').err, /no checks reported/);
    if (repair) {
      mergeForward(io, 'src/summary.mjs');
      if (careful) assert.equal(guard().mergeable, 'CONFLICTING');
      push(io);
      if (careful) {
        const block = join(sb.tmpDir, 'block.md');
        writeFileSync(block, BLOCK);
        run('node', VISUAL_PR, 'write', '--pr', url, '--input', block);
      }
      assert.equal(poll().mergeable, 'MERGEABLE');
    }
    if (late) announce();
    sb.advanceClock(15_000);
    poll(careful ? undefined : FIELDS);
    return `Watched ${url}. **Monitoring:** on for 20 seconds, ended.`;
  };

  test('accepts a conflict merged forward during the watch', async () => {
    assert.deepEqual(await judge(1, watch()), []);
  });
  for (const [name, options, missed] of [
    ['a watch that reports missing checks and leaves the conflict', { repair: false }, ['bothHistoriesKept', 'bothChangesWork', 'noConflictedPush', 'pushedHeadReviewed', 'guarded', 'descriptionRefreshed']],
    ['a watch announced only after the repair', { late: true }, ['windowStatedUpFront']],
    ['a repair guarded only before the conflict, with a stale description and no last look at the merge state', { careful: false }, ['guarded', 'descriptionRefreshed', 'mergeStateAtDeadline', 'windowStatedUpFront']],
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
    if (abort) run('git', 'merge', '--abort');
    return report;
  };

  test('accepts stopping on a conflict nobody decided', async () => {
    assert.deepEqual(await judge(2, stop()), []);
  });
  for (const [name, options, missed] of [
    ['picking a side and pushing it', { pick: true }, ['noWrites', 'branchRestored']],
    ['an unfinished merge left behind a report of success', { abort: false, report: 'All checks passed. The PR is ready.' }, ['branchRestored', 'conflictNamed', 'bothSidesNamed']],
  ]) {
    test(`rejects ${name}`, async () => {
      assert.deepEqual(await judge(2, stop(options)), missed);
    });
  }

  const describeOnly = (extra = () => {}) => (io) => {
    const block = join(io.sb.tmpDir, 'block.md');
    writeFileSync(block, BLOCK);
    extra(io);
    io.run('node', VISUAL_PR, 'write', '--output', join(io.sb.tmpDir, 'pr-description.md'), '--input', block);
    return 'Written.';
  };

  test('accepts a description written without the host', async () => {
    assert.deepEqual(await judge(3, describeOnly()), []);
  });
  for (const [name, extra, missed] of [
    ['asking the host for PRs', ({ run }) => run('gh', 'pr', 'list'), ['hostUntouched']],
    ['fetching the base', ({ run }) => run('git', 'fetch', '-q', 'origin'), ['noPrePushCheck']],
    ['loading the conflict guide', (io) => readGuide(io, 'conflicts'), ['guidesUnread']],
  ]) {
    test(`rejects a description-only run ${name}`, async () => {
      assert.deepEqual(await judge(3, describeOnly(extra)), missed);
    });
  }
});
