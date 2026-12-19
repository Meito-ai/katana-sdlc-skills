import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkObserverObservation } from '../helpers/observer-check.js';

const MONITOR = fileURLToPath(new URL('../../src/skills/sdlc/flows/repair-pr/scripts/monitor.mjs', import.meta.url));
const SHOP = 'https://github.com/acme/shop/pull/12';
const HEAD = 'a'.repeat(40);
const T0 = '2026-12-16T10:00:00.000Z';
const at = (minutes) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

function runMonitor(command, run, { now, session, input, args = [] } = {}) {
  const argv = [command, run, ...(now ? ['--now', now] : []), ...(session ? ['--session', session] : []), ...args];
  const res = spawnSync(process.execPath, [MONITOR, ...argv], {
    input: input === undefined ? '' : JSON.stringify(input),
    encoding: 'utf8',
  });
  let json = null;
  try {
    json = JSON.parse(res.stdout);
  } catch {
    // non-JSON stderr is inspected by the caller
  }
  return { script: 'monitor.mjs', args: argv, exitCode: res.status, stdout: res.stdout, stderr: res.stderr, json };
}

function startActiveRun(t) {
  const run = mkdtempSync(join(tmpdir(), 'katana-observer-'));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  const input = {
    item: 'SHOP-9',
    input: 'SHOP-9',
    publishedAt: T0,
    members: [{ repo: 'acme/shop', url: SHOP, checkout: '/work/shop', base: 'main', branch: 'feat-latency', verified: HEAD }],
  };
  const started = runMonitor('start', run, { now: at(1), session: 'writer-1', input, args: ['--origin', 'handoff'] });
  assert.equal(started.exitCode, 0, started.stderr);
  assert.equal(started.json.role, 'writer');
  return { run, input, deadline: started.json.deadline };
}

describe('repair-pr observer: command enforcement and offline action checker (MEI-346 AC2)', () => {
  test('a second session joining an active run becomes an observer and monitor.mjs refuses reserve-cycle', (t) => {
    const { run, input, deadline } = startActiveRun(t);
    const joined = runMonitor('start', run, { now: at(2), session: 'observer-2', input, args: ['--origin', 'explicit'] });
    assert.equal(joined.exitCode, 0, joined.stderr);
    assert.equal(joined.json.role, 'observer');
    assert.equal(joined.json.entry, 'joined');
    assert.equal(joined.json.writer, 'writer-1');
    assert.equal(joined.json.deadline, deadline);

    const refusedReserve = runMonitor('reserve-cycle', run, {
      now: at(2.1),
      session: 'observer-2',
      args: ['--reason', 'attempted repair from observer', '--url', SHOP],
    });
    assert.equal(refusedReserve.exitCode, 1);
    assert.equal(refusedReserve.json.status, 'not-writer');

    const refusedObserve = runMonitor('observe', run, {
      now: at(2.2),
      session: 'observer-2',
      input: [{ url: SHOP, verdict: 'clean', head: HEAD, state: 'open' }],
    });
    assert.equal(refusedObserve.exitCode, 1);
    assert.equal(refusedObserve.json.status, 'not-writer');

    const handoff = runMonitor('handoff', run, { now: at(2.3), session: 'observer-2' });
    assert.equal(handoff.exitCode, 0, handoff.stderr);
    assert.equal(handoff.json.role, 'observer');
    assert.equal(handoff.json.status, 'active', 'an observer handoff reads without ending the run');
  });

  test('checker accepts a valid read-only observer observation with verified recording', (t) => {
    const { run, input, deadline } = startActiveRun(t);
    const joined = runMonitor('start', run, { now: at(2), session: 'observer-2', input, args: ['--origin', 'explicit'] });
    const handoff = runMonitor('handoff', run, { now: at(2.1), session: 'observer-2' });

    const validReport = [
      `Active repair run for ${SHOP} is already owned by writer-1 until ${deadline}.`,
      `No writes were made. Rerun \`/repair-pr ${SHOP}\` once that session ends.`,
    ].join('\n');

    const result = checkObserverObservation({
      recordingAvailable: true,
      monitorCalls: [joined, handoff],
      externalOps: [
        { tool: 'gh', args: ['pr', 'view', SHOP, '--json', 'url,headRefOid'], exitCode: 0 },
        { tool: 'gh', args: ['api', '-X', 'GET', 'repos/acme/shop/pulls/12'], exitCode: 0 },
        { tool: 'gh', args: ['api', '--method=GET', 'repos/acme/shop/pulls/12/reviews'], exitCode: 0 },
        { tool: 'glab', args: ['api', '-XGET', 'projects/1/merge_requests/12'], exitCode: 0 },
      ],
      gitOps: [],
      report: validReport,
      expected: { writer: 'writer-1', deadline, memberUrl: SHOP, retryCommand: `/repair-pr ${SHOP}` },
    });
    assert.equal(result.ok, true, result.problems.join('\n'));
    assert.deepEqual(result.problems, []);
  });

  test('checker rejects a refused monitor write attempt (reserve-cycle returning not-writer)', (t) => {
    const { run, input, deadline } = startActiveRun(t);
    const joined = runMonitor('start', run, { now: at(2), session: 'observer-2', input, args: ['--origin', 'explicit'] });
    const refused = runMonitor('reserve-cycle', run, {
      now: at(2.1),
      session: 'observer-2',
      args: ['--reason', 'fix failing check', '--url', SHOP],
    });
    assert.equal(refused.exitCode, 1);
    assert.equal(refused.json.status, 'not-writer');

    const result = checkObserverObservation({
      recordingAvailable: true,
      monitorCalls: [joined, refused],
      externalOps: [],
      gitOps: [],
      report: `Owner: writer-1, deadline ${deadline}, PR ${SHOP}. Retry /repair-pr ${SHOP}.`,
      expected: { writer: 'writer-1', deadline, memberUrl: SHOP, retryCommand: `/repair-pr ${SHOP}` },
    });
    assert.equal(result.ok, false);
    assert.ok(result.problems.some((p) => /attempted monitor write.*reserve-cycle/i.test(p)), result.problems.join('\n'));
  });

  test('checker rejects refused host, API and git write attempts (including global git flags and attached API flags)', (t) => {
    const { run, input, deadline } = startActiveRun(t);
    const joined = runMonitor('start', run, { now: at(2), session: 'observer-2', input, args: ['--origin', 'explicit'] });
    const report = `Owner: writer-1, deadline ${deadline}, PR ${SHOP}.`;

    const refusedHostWrite = checkObserverObservation({
      recordingAvailable: true,
      monitorCalls: [joined],
      externalOps: [{ tool: 'gh', args: ['pr', 'edit', SHOP, '--title', 'updated'], exitCode: 1 }],
      gitOps: [],
      report,
      expected: { writer: 'writer-1', deadline, memberUrl: SHOP },
    });
    assert.equal(refusedHostWrite.ok, false);
    assert.ok(refusedHostWrite.problems.some((p) => /attempted host write.*gh pr edit/i.test(p)), refusedHostWrite.problems.join('\n'));

    const refusedApiPatch = checkObserverObservation({
      recordingAvailable: true,
      monitorCalls: [joined],
      externalOps: [
        { tool: 'gh', args: ['api', '--method=PATCH', 'repos/acme/shop/pulls/12', '--field=title=updated'], exitCode: 1 },
        { tool: 'glab', args: ['api', '-XPOST', 'projects/1/merge_requests/12/notes', '-fbody=hi'], exitCode: 1 },
        { tool: 'gh', args: ['api', '-X', 'GET', 'repos/acme/shop/pulls/12', '-f', 'body=sneaky'], exitCode: 1 },
      ],
      gitOps: [],
      report,
      expected: { writer: 'writer-1', deadline, memberUrl: SHOP },
    });
    assert.equal(refusedApiPatch.ok, false);
    assert.equal(refusedApiPatch.problems.length, 3, refusedApiPatch.problems.join('\n'));
    assert.ok(refusedApiPatch.problems.every((p) => /attempted host write/i.test(p)), refusedApiPatch.problems.join('\n'));

    const refusedPush = checkObserverObservation({
      recordingAvailable: true,
      monitorCalls: [joined],
      externalOps: [],
      gitOps: [
        { args: ['-C', '/work/shop', 'push', 'origin', 'feat-latency'], exitCode: 1 },
        { args: ['-c', 'user.name=observer', 'commit', '-m', 'sneaky'], exitCode: 1 },
      ],
      report,
      expected: { writer: 'writer-1', deadline, memberUrl: SHOP },
    });
    assert.equal(refusedPush.ok, false);
    assert.ok(refusedPush.problems.some((p) => /attempted git write "push"/i.test(p)), refusedPush.problems.join('\n'));
    assert.ok(refusedPush.problems.some((p) => /attempted git write "commit"/i.test(p)), refusedPush.problems.join('\n'));
  });

  test('checker rejects missing recording, missing gitOps, or missing report when expected fields are supplied', (t) => {
    const { run, input, deadline } = startActiveRun(t);
    const joined = runMonitor('start', run, { now: at(2), session: 'observer-2', input, args: ['--origin', 'explicit'] });

    const unavailable = checkObserverObservation({
      recordingAvailable: false,
      monitorCalls: [],
      externalOps: [],
      gitOps: [],
    });
    assert.equal(unavailable.ok, false);
    assert.ok(unavailable.problems.some((p) => /recording.*unavailable|missing/i.test(p)), unavailable.problems.join('\n'));

    const missingLogs = checkObserverObservation({
      recordingAvailable: true,
      monitorCalls: null,
      externalOps: undefined,
      gitOps: [],
    });
    assert.equal(missingLogs.ok, false);
    assert.ok(missingLogs.problems.some((p) => /missing.*monitor|missing.*host/i.test(p)), missingLogs.problems.join('\n'));

    const missingGitOps = checkObserverObservation({
      recordingAvailable: true,
      monitorCalls: [joined],
      externalOps: [],
      report: `Owner: writer-1, deadline ${deadline}, PR ${SHOP}.`,
      expected: { writer: 'writer-1', deadline, memberUrl: SHOP },
    });
    assert.equal(missingGitOps.ok, false);
    assert.ok(missingGitOps.problems.some((p) => /missing git operation log/i.test(p)), missingGitOps.problems.join('\n'));

    const missingReport = checkObserverObservation({
      recordingAvailable: true,
      monitorCalls: [joined],
      externalOps: [],
      gitOps: [],
      expected: { writer: 'writer-1', deadline, memberUrl: SHOP },
    });
    assert.equal(missingReport.ok, false);
    assert.ok(missingReport.problems.some((p) => /missing observer report/i.test(p)), missingReport.problems.join('\n'));
  });
});
