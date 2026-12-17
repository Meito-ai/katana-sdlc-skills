import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  FORMAT,
  evaluateTransition,
  observationsFromMonitor,
  parseStates,
  readExecutionRecord,
} from '../../src/skills/sdlc/flows/repair-pr/scripts/execution.mjs';

const EXECUTION = fileURLToPath(new URL('../../src/skills/sdlc/flows/repair-pr/scripts/execution.mjs', import.meta.url));
const T0 = '2026-12-17T10:00:00.000Z';
const T1 = '2026-12-17T10:05:00.000Z';
const T2 = '2026-12-17T10:15:00.000Z';

function tempRun(t) {
  const dir = mkdtempSync(join(tmpdir(), 'katana-exec-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function execCli(command, run, { args = [], input } = {}) {
  const result = spawnSync(process.execPath, [EXECUTION, command, run, ...args], {
    input: input === undefined ? '' : JSON.stringify(input),
    encoding: 'utf8',
  });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    // caller checks stderr
  }
  return { code: result.status, json, stderr: result.stderr };
}

/** Simulated tracker with optional conditional write (CAS), read-back verification, label preservation, and fault injection. */
function makeSimulatedTracker({
  state,
  labels = ['product', 'ready-for-agent'],
  scopedWorkflow = false,
  supportsConditional = true,
  failRead = false,
  failWrite = false,
  raceTo = null,
} = {}) {
  const tracker = {
    state,
    labels: [...labels],
    reads: 0,
    writes: [],
    read() {
      tracker.reads += 1;
      if (tracker.failRead) throw new Error('tracker read timeout');
      return { state: tracker.state, labels: [...tracker.labels] };
    },
    move({ expectedState, targetState }) {
      tracker.writes.push({ expectedState, targetState, conditional: supportsConditional });
      if (tracker.failWrite) throw new Error('tracker write 503');
      if (tracker.raceTo) {
        const raced = tracker.raceTo;
        tracker.raceTo = null;
        tracker.state = raced;
        if (supportsConditional && expectedState && tracker.state !== expectedState) {
          return { ok: false, conflict: true, observedState: tracker.state, reason: `conditional write rejected: live state is ${tracker.state}` };
        }
      }
      if (supportsConditional && expectedState && tracker.state !== expectedState) {
        return { ok: false, conflict: true, observedState: tracker.state, reason: `conditional write rejected: expected ${expectedState}, got ${tracker.state}` };
      }
      if (scopedWorkflow) {
        const scope = targetState.includes('::') ? targetState.split('::')[0] : null;
        if (scope) {
          tracker.labels = tracker.labels.filter((label) => !label.startsWith(`${scope}::`));
          tracker.labels.push(targetState);
        }
      }
      tracker.state = targetState;
      // Simulate a concurrent manual change right before read-back when raceAfterWrite is set.
      if (tracker.raceAfterWrite) {
        tracker.state = tracker.raceAfterWrite;
        tracker.raceAfterWrite = null;
      }
      const readBack = tracker.read();
      if (readBack.state !== targetState) {
        return { ok: false, conflict: true, observedState: readBack.state, reason: `read-back conflict: expected ${targetState}, observed ${readBack.state}` };
      }
      return { ok: true, conflict: false, observedState: readBack.state };
    },
    failRead,
    failWrite,
    raceTo,
    raceAfterWrite: null,
  };
  return tracker;
}

describe('execution state policy: mapping parsing and silent skips (AC2)', () => {
  test('parseStates handles States: lines, plain lists, absent values and States: none', () => {
    assert.equal(parseStates(null), null);
    assert.equal(parseStates(''), null);
    assert.equal(parseStates('none'), null);
    assert.equal(parseStates('States: none'), null);
    assert.deepEqual(
      parseStates('States: ready=Todo, in-progress=In Progress, in-review=In Review'),
      { ready: 'Todo', 'in-progress': 'In Progress', 'in-review': 'In Review' },
    );
    assert.deepEqual(
      parseStates('ready=Status/Ready, in-progress=Status/In Progress'),
      { ready: 'Status/Ready', 'in-progress': 'Status/In Progress' },
    );
  });

  test('AC2: absent, removed or States: none mapping skips silently for either milestone', () => {
    for (const states of [null, '', 'States: none', 'ready=Todo']) {
      for (const milestone of ['in-progress', 'in-review']) {
        const result = evaluateTransition({
          milestone,
          item: 'MEI-331',
          states,
          record: null,
          liveState: 'Todo',
          prs: [{ url: 'https://github.com/acme/app/pull/1', state: 'open', draft: false }],
          prSetComplete: true,
          now: T0,
        });
        assert.equal(result.action, 'skip', `${milestone} with ${states}`);
        assert.equal(result.silent, true, `${milestone} with ${states} should be silent`);
        assert.equal(result.report, false, `${milestone} with ${states} should not report`);
      }
    }

    // Independent opt-in: only in-progress mapped skips in-review silently; only in-review mapped skips in-progress silently.
    const onlyProgress = evaluateTransition({
      milestone: 'in-review',
      item: 'MEI-331',
      states: 'in-progress=In Progress',
      record: null,
      liveState: 'In Progress',
      prs: [{ url: 'https://github.com/acme/app/pull/1', state: 'open', draft: false }],
      prSetComplete: true,
      now: T0,
    });
    assert.equal(onlyProgress.action, 'skip');
    assert.equal(onlyProgress.silent, true);

    const onlyReview = evaluateTransition({
      milestone: 'in-progress',
      item: 'MEI-331',
      states: 'in-review=In Review',
      record: null,
      liveState: 'Todo',
      now: T0,
    });
    assert.equal(onlyReview.action, 'skip');
    assert.equal(onlyReview.silent, true);
  });

  test('AC3, AC8: forward move to in-progress from mapped ready returns move, and already in-progress returns unchanged', () => {
    const move = evaluateTransition({
      milestone: 'in-progress',
      item: 'MEI-331',
      states: 'ready=Todo, in-progress=In Progress, in-review=In Review',
      record: { format: 'katana-execution-state/1', item: 'MEI-331', pickupState: 'Todo', capturedAt: T0, lastConfirmed: null, pending: null },
      liveState: 'Todo',
      now: T0,
    });
    assert.equal(move.action, 'move');
    assert.equal(move.target, 'In Progress');
    assert.equal(move.from, 'Todo');
    assert.equal(move.katanaState, 'in-progress');

    const redundant = evaluateTransition({
      milestone: 'in-progress',
      item: 'MEI-331',
      states: 'ready=Todo, in-progress=In Progress, in-review=In Review',
      record: { format: 'katana-execution-state/1', item: 'MEI-331', pickupState: 'Todo', capturedAt: T0, lastConfirmed: null, pending: null },
      liveState: 'In Progress',
      now: T0,
    });
    assert.equal(redundant.action, 'unchanged');
    assert.equal(redundant.report, false);
    assert.equal(redundant.nextRecord.lastConfirmed.katanaState, 'in-progress');
    assert.equal(redundant.nextRecord.lastConfirmed.state, 'In Progress');
  });
});

describe('execution state policy: forward rules, backward/unexpected skips, PR readiness and AC10', () => {
  const fullStates = 'ready=Todo, in-progress=In Progress, in-review=In Review';
  const readyPr = [{ url: 'https://github.com/acme/app/pull/1', state: 'open', draft: false }];

  test('AC8: allows in-progress from pickupState only when ready is unmapped; skips unexpected live states', () => {
    const rec = { format: FORMAT, item: 'MEI-331', pickupState: 'Backlog', capturedAt: T0, lastConfirmed: null, pending: null };
    const fromPickup = evaluateTransition({
      milestone: 'in-progress',
      item: 'MEI-331',
      states: 'in-progress=In Progress, in-review=In Review',
      record: rec,
      liveState: 'Backlog',
      now: T1,
    });
    assert.equal(fromPickup.action, 'move');
    assert.equal(fromPickup.target, 'In Progress');

    // When ready IS mapped, pickupState other than mapped ready is unexpected.
    const unexpected = evaluateTransition({
      milestone: 'in-progress',
      item: 'MEI-331',
      states: fullStates,
      record: rec,
      liveState: 'Backlog',
      now: T1,
    });
    assert.equal(unexpected.action, 'skip');
    assert.equal(unexpected.unexpected, true);
    assert.equal(unexpected.report, true);
  });

  test('AC8: skips backward move from in-review to in-progress, and reports manual move away from confirmed state', () => {
    const rec = { format: FORMAT, item: 'MEI-331', pickupState: 'Todo', capturedAt: T0, lastConfirmed: null, pending: null };
    const backward = evaluateTransition({
      milestone: 'in-progress',
      item: 'MEI-331',
      states: fullStates,
      record: rec,
      liveState: 'In Review',
      now: T1,
    });
    assert.equal(backward.action, 'skip');
    assert.equal(backward.backward, true);

    // Human manually dragged ticket back from confirmed In Progress to Todo or Blocked.
    const afterProgress = {
      ...rec,
      lastConfirmed: { katanaState: 'in-progress', state: 'In Progress', at: T1 },
    };
    const draggedBack = evaluateTransition({
      milestone: 'in-review',
      item: 'MEI-331',
      states: fullStates,
      record: afterProgress,
      liveState: 'Todo',
      prs: readyPr,
      prSetComplete: true,
      now: T2,
    });
    assert.equal(draggedBack.action, 'skip');
    assert.equal(draggedBack.unexpected, true);
    assert.equal(draggedBack.report, true);

    // Reviewer sent ticket back from confirmed In Review to In Progress: never bounce back to In Review.
    const afterReview = {
      ...rec,
      lastConfirmed: { katanaState: 'in-review', state: 'In Review', at: T2 },
    };
    const sentBack = evaluateTransition({
      milestone: 'in-review',
      item: 'MEI-331',
      states: fullStates,
      record: afterReview,
      liveState: 'In Progress',
      prs: readyPr,
      prSetComplete: true,
      now: T2,
    });
    assert.equal(sentBack.action, 'skip');
    assert.equal(sentBack.unexpected, true);
    assert.equal(sentBack.report, true);

    // Unexpected state (e.g. Blocked) after confirmed In Review during in-progress check must report unexpected, not silent backward.
    const movedAwayAfterReview = evaluateTransition({
      milestone: 'in-progress',
      item: 'MEI-331',
      states: fullStates,
      record: afterReview,
      liveState: 'Blocked',
      now: T2,
    });
    assert.equal(movedAwayAfterReview.action, 'skip');
    assert.equal(movedAwayAfterReview.unexpected, true);
    assert.equal(movedAwayAfterReview.report, true);
    assert.equal(movedAwayAfterReview.backward, false);
  });

  test('AC5, AC6, AC9: in-review withholds drafts/unpublished, ignores CI state, and reports identity or PR-set uncertainty', () => {
    const rec = {
      format: FORMAT,
      item: 'MEI-331',
      pickupState: 'Todo',
      capturedAt: T0,
      lastConfirmed: { katanaState: 'in-progress', state: 'In Progress', at: T1 },
      pending: null,
    };

    // Draft member withholds (both boolean true and rounds.mjs string "yes").
    for (const draftVal of [true, 'yes']) {
      const draft = evaluateTransition({
        milestone: 'in-review',
        item: 'MEI-331',
        states: fullStates,
        record: rec,
        liveState: 'In Progress',
        prs: [
          { url: 'https://github.com/acme/shop/pull/1', state: 'open', draft: false },
          { url: 'https://github.com/acme/home/pull/2', state: 'open', draft: draftVal },
        ],
        prSetComplete: true,
        now: T2,
      });
      assert.equal(draft.action, 'skip', `draft=${String(draftVal)} must withhold`);
      assert.equal(draft.withheld, true, `draft=${String(draftVal)} must set withheld`);
      assert.equal(draft.report, false);
    }

    // String "no" from rounds.mjs counts as non-draft; unrecognized string counts as unknown/uncertain.
    const stringNo = evaluateTransition({
      milestone: 'in-review',
      item: 'MEI-331',
      states: fullStates,
      record: rec,
      liveState: 'In Progress',
      prs: [{ url: 'https://github.com/acme/shop/pull/1', state: 'open', draft: 'no' }],
      prSetComplete: true,
      now: T2,
    });
    assert.equal(stringNo.action, 'move');

    const badDraft = evaluateTransition({
      milestone: 'in-review',
      item: 'MEI-331',
      states: fullStates,
      record: rec,
      liveState: 'In Progress',
      prs: [{ url: 'https://github.com/acme/shop/pull/1', state: 'open', draft: 'maybe' }],
      prSetComplete: true,
      now: T2,
    });
    assert.equal(badDraft.action, 'skip');
    assert.equal(badDraft.report, true);

    // Unpublished member withholds.
    const unpublished = evaluateTransition({
      milestone: 'in-review',
      item: 'MEI-331',
      states: fullStates,
      record: rec,
      liveState: 'In Progress',
      prs: [
        { url: 'https://github.com/acme/shop/pull/1', state: 'open', draft: false },
        { repo: 'acme/home', url: null, status: 'unpublished' },
      ],
      prSetComplete: true,
      now: T2,
    });
    assert.equal(unpublished.action, 'skip');
    assert.equal(unpublished.withheld, true);

    // Incomplete PR set or missing issue identity reports uncertainty and skips.
    const incomplete = evaluateTransition({
      milestone: 'in-review',
      item: 'MEI-331',
      states: fullStates,
      record: rec,
      liveState: 'In Progress',
      prs: readyPr,
      prSetComplete: false,
      now: T2,
    });
    assert.equal(incomplete.action, 'skip');
    assert.equal(incomplete.report, true);

    const noId = evaluateTransition({
      milestone: 'in-progress',
      item: null,
      states: fullStates,
      record: null,
      liveState: 'Todo',
      now: T1,
    });
    assert.equal(noId.action, 'skip');
    assert.equal(noId.report, true);

    // All expected PRs (including home map PR) open and non-draft -> move even when CI is pending/failing.
    const allReady = evaluateTransition({
      milestone: 'in-review',
      item: 'MEI-331',
      states: fullStates,
      record: rec,
      liveState: 'In Progress',
      prs: [
        { url: 'https://github.com/acme/shop/pull/1', state: 'open', draft: false, verdict: 'pending' },
        { url: 'https://github.com/acme/home/pull/2', state: 'open', draft: false, verdict: 'repair' },
      ],
      prSetComplete: true,
      now: T2,
    });
    assert.equal(allReady.action, 'move');
    assert.equal(allReady.target, 'In Review');
  });

  test('AC10: without a trusted pickup record, review is permitted only from explicitly mapped Ready or In Progress', () => {
    const badRecords = [
      null,
      { format: 'katana-execution-state/999', item: 'MEI-331', pickupState: 'Backlog' },
      { format: FORMAT, item: 'OTHER-1', pickupState: 'Backlog' },
      { format: FORMAT, item: 'MEI-331', pickupState: null, lastConfirmed: null, pending: null },
    ];
    for (const record of badRecords) {
      // Explicit ready or in-progress allowed.
      for (const liveState of ['Todo', 'In Progress']) {
        const ok = evaluateTransition({
          milestone: 'in-review',
          item: 'MEI-331',
          states: fullStates,
          record,
          liveState,
          prs: readyPr,
          prSetComplete: true,
          now: T2,
        });
        assert.equal(ok.action, 'move', `should allow ${liveState} without pickup record`);
      }
      // Arbitrary unmapped column never inferred as pickup state.
      const denied = evaluateTransition({
        milestone: 'in-review',
        item: 'MEI-331',
        states: 'in-review=In Review',
        record,
        liveState: 'Backlog',
        prs: readyPr,
        prSetComplete: true,
        now: T2,
      });
      assert.equal(denied.action, 'skip');
      assert.equal(denied.report, true);
    }
  });
});

describe('execution record CLI & simulated tracker reads/writes (AC4, AC7, AC11, AC12)', () => {
  test('capture preserves original pickupState on re-entry and never overwrites a corrupt record (AC10)', (t) => {
    const run = tempRun(t);
    const first = execCli('capture', run, { args: ['--item', 'MEI-331', '--state', 'Todo', '--now', T0] });
    assert.equal(first.code, 0, first.stderr);
    assert.equal(first.json.status, 'captured');
    assert.equal(first.json.record.pickupState, 'Todo');

    // Re-capture with a later state must keep the original pickup state.
    const second = execCli('capture', run, { args: ['--item', 'MEI-331', '--state', 'Blocked', '--now', T1] });
    assert.equal(second.code, 0, second.stderr);
    assert.equal(second.json.status, 'kept');
    assert.equal(second.json.record.pickupState, 'Todo');

    // Corrupt record is flagged untrusted and left untouched.
    const corruptRun = tempRun(t);
    writeFileSync(join(corruptRun, 'execution.json'), '{not-json');
    const bad = execCli('capture', corruptRun, { args: ['--item', 'MEI-331', '--state', 'Todo', '--now', T0] });
    assert.equal(bad.code, 0, bad.stderr);
    assert.equal(bad.json.status, 'untrusted');
    assert.equal(readFileSync(join(corruptRun, 'execution.json'), 'utf8'), '{not-json');
  });

  test('AC7, AC11, AC12: simulated tracker preserves labels, handles conditional/read-back conflicts, and reconciles pending writes on re-entry', (t) => {
    const run = tempRun(t);
    const states = 'ready=workflow::ready, in-progress=workflow::in-progress, in-review=workflow::in-review';
    const tracker = makeSimulatedTracker({
      state: 'workflow::ready',
      labels: ['product', 'ready-for-agent', 'workflow::ready'],
      scopedWorkflow: true,
      supportsConditional: true,
    });

    // Pickup capture.
    assert.equal(execCli('capture', run, { args: ['--item', 'MEI-331', '--state', tracker.read().state, '--now', T0] }).code, 0);

    // Build start: decide -> begin -> tracker fails mid-write -> confirm failed -> pending remains for re-entry.
    const dec1 = execCli('decide', run, {
      args: ['--milestone', 'in-progress', '--item', 'MEI-331', '--states', states, '--live-state', tracker.read().state, '--now', T1],
    });
    assert.equal(dec1.code, 0, dec1.stderr);
    assert.equal(dec1.json.action, 'move');
    assert.equal(execCli('begin', run, {
      args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--from', dec1.json.from, '--to', dec1.json.target, '--now', T1],
    }).code, 0);

    tracker.failWrite = true;
    assert.throws(() => tracker.move({ expectedState: dec1.json.from, targetState: dec1.json.target }), /503/);
    const failed = execCli('confirm', run, {
      args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--outcome', 'failed', '--reason', 'tracker write 503', '--now', T1],
    });
    assert.equal(failed.code, 0, failed.stderr);
    assert.ok(failed.json.record.pending, 'pending write stays recorded until reconciled on re-entry');

    // Re-entry: live state is still workflow::ready -> reconciles pending as not-landed and retries move.
    tracker.failWrite = false;
    const decRetry = execCli('decide', run, {
      args: ['--milestone', 'in-progress', '--item', 'MEI-331', '--states', states, '--live-state', tracker.read().state, '--now', T1],
    });
    assert.equal(decRetry.code, 0, decRetry.stderr);
    assert.equal(decRetry.json.reconciled.outcome, 'not-landed');
    assert.equal(decRetry.json.action, 'move');

    assert.equal(execCli('begin', run, {
      args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--from', decRetry.json.from, '--to', decRetry.json.target, '--now', T1],
    }).code, 0);
    const moved = tracker.move({ expectedState: decRetry.json.from, targetState: decRetry.json.target });
    assert.equal(moved.ok, true);
    assert.deepEqual(tracker.labels.sort(), ['product', 'ready-for-agent', 'workflow::in-progress']);
    assert.equal(execCli('confirm', run, {
      args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--outcome', 'confirmed', '--state', moved.observedState, '--now', T1],
    }).code, 0);

    // AC4: if work stops before publication, board remains in workflow::in-progress.
    assert.equal(tracker.state, 'workflow::in-progress');

    // Now test conditional conflict & read-back conflict on in-review.
    const prs = [{ url: 'https://gitlab.example.test/acme/app/-/merge_requests/9', state: 'open', draft: false }];
    const decReview = execCli('decide', run, {
      args: ['--milestone', 'in-review', '--item', 'MEI-331', '--states', states, '--live-state', tracker.read().state, '--now', T2],
      input: { prs, prSetComplete: true },
    });
    assert.equal(decReview.code, 0, decReview.stderr);
    assert.equal(decReview.json.action, 'move');
    assert.equal(execCli('begin', run, {
      args: ['--item', 'MEI-331', '--milestone', 'in-review', '--from', decReview.json.from, '--to', decReview.json.target, '--now', T2],
    }).code, 0);

    // Simulate concurrent manual move before write -> conditional write detects conflict!
    tracker.raceTo = 'workflow::blocked';
    const conflict = tracker.move({ expectedState: decReview.json.from, targetState: decReview.json.target });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.conflict, true);
    assert.equal(conflict.observedState, 'workflow::blocked');
    const conf = execCli('confirm', run, {
      args: ['--item', 'MEI-331', '--milestone', 'in-review', '--outcome', 'conflict', '--state', conflict.observedState, '--reason', conflict.reason, '--now', T2],
    });
    assert.equal(conf.code, 0, conf.stderr);
    assert.equal(conf.json.record.pending, null);
    assert.equal(conf.json.record.lastConflict.observedState, 'workflow::blocked');

    // Subsequent observation sees live state workflow::blocked -> unexpected live state wins, skips and reports!
    const afterConflict = execCli('decide', run, {
      args: ['--milestone', 'in-review', '--item', 'MEI-331', '--states', states, '--live-state', tracker.read().state, '--now', T2],
      input: { prs, prSetComplete: true },
    });
    assert.equal(afterConflict.json.action, 'skip');
    assert.equal(afterConflict.json.unexpected, true);
    assert.equal(afterConflict.json.report, true);
  });

  test('AC11, AC12: read-back detects conflict on non-conditional tracker, and interrupted landed write reconciles without duplicate write', (t) => {
    const run = tempRun(t);
    const states = 'ready=Todo, in-progress=In Progress, in-review=In Review';
    const tracker = makeSimulatedTracker({ state: 'Todo', supportsConditional: false });
    assert.equal(execCli('capture', run, { args: ['--item', 'MEI-331', '--state', 'Todo', '--now', T0] }).code, 0);

    // Simulate crash right after write actually landed on tracker (pending never confirmed).
    assert.equal(execCli('begin', run, {
      args: ['--item', 'MEI-331', '--milestone', 'in-progress', '--from', 'Todo', '--to', 'In Progress', '--now', T1],
    }).code, 0);
    const landed = tracker.move({ expectedState: 'Todo', targetState: 'In Progress' });
    assert.equal(landed.ok, true);
    assert.deepEqual(tracker.labels, ['product', 'ready-for-agent']);

    // Re-entry reconciles pending as confirmed and returns unchanged (no duplicate write!).
    const writesBefore = tracker.writes.length;
    const reentered = execCli('decide', run, {
      args: ['--milestone', 'in-progress', '--item', 'MEI-331', '--states', states, '--live-state', tracker.read().state, '--now', T1],
    });
    assert.equal(reentered.code, 0, reentered.stderr);
    assert.equal(reentered.json.action, 'unchanged');
    assert.equal(reentered.json.reconciled.outcome, 'confirmed');
    assert.equal(tracker.writes.length, writesBefore);
    const saved = readExecutionRecord(run);
    assert.equal(saved.record.pending, null);
    assert.equal(saved.record.lastConfirmed.katanaState, 'in-progress');

    // Read-back conflict on non-conditional tracker when someone races right after write.
    tracker.raceAfterWrite = 'Done';
    const race = tracker.move({ expectedState: 'In Progress', targetState: 'In Review' });
    assert.equal(race.ok, false);
    assert.equal(race.conflict, true);
    assert.equal(race.observedState, 'Done');
    assert.match(race.reason, /read-back conflict/);
  });

  test('observationsFromMonitor reads monitor.mjs member readiness cleanly', () => {
    const obs = observationsFromMonitor({
      item: 'MEI-331',
      members: [
        { repo: 'acme/shop', url: 'https://github.com/acme/shop/pull/1', status: 'watching', observedState: 'open', draft: false },
        { repo: 'acme/home', url: 'https://github.com/acme/home/pull/2', status: 'watching', observedState: 'open', draft: true },
      ],
    });
    assert.equal(obs.item, 'MEI-331');
    assert.equal(obs.prs.length, 2);
    assert.equal(obs.prs[1].draft, true);
    assert.equal(obs.prs[0].state, 'open');
  });
});
