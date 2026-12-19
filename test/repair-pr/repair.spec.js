import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPTS = fileURLToPath(new URL('../../src/skills/sdlc/flows/repair-pr/scripts/', import.meta.url));

const SHOP = 'https://github.com/acme/shop/pull/12';
const CART = 'https://gitlab.example.test/acme/cart/-/merge_requests/5';
const SHOP_HEAD = 'a'.repeat(40);
const CART_HEAD = 'b'.repeat(40);
const SHOP_FIX = 'c'.repeat(40);
const CART_FIX = 'd'.repeat(40);
const OUTSIDE = 'e'.repeat(40);
const T0 = '2026-12-16T10:00:00.000Z';
const at = (minutes) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

function tempDir(t, prefix = 'katana-repair-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function script(name, args, { input, cwd } = {}) {
  const result = spawnSync(process.execPath, [join(SCRIPTS, name), ...args], { input: input === undefined ? '' : JSON.stringify(input), encoding: 'utf8', cwd });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    // not JSON: the caller asserts on stderr
  }
  return { code: result.status, json, stderr: result.stderr };
}

// ---------------------------------------------------------------------------------------------------------
// The monitoring helper's repair cycle
// ---------------------------------------------------------------------------------------------------------

const monitor = (command, run, { now, session = 's1', input, args = [] } = {}) =>
  script('monitor.mjs', [command, run, ...(now ? ['--now', now] : []), ...(session ? ['--session', session] : []), ...args], { input });

const linked = {
  item: 'SHOP-9',
  input: 'SHOP-9',
  publishedAt: T0,
  verifiedTogether: true,
  members: [
    { repo: 'acme/shop', url: SHOP, checkout: '/work/shop', base: 'main', branch: 'feat-latency', verified: SHOP_HEAD, evidence: ['verification-0.md'] },
    { repo: 'acme/cart', url: CART, checkout: '/work/cart', base: 'main', branch: 'feat-latency', verified: CART_HEAD },
  ],
};

function started(t, input = linked) {
  const run = tempDir(t, 'katana-run-');
  const result = monitor('start', run, { now: at(1), input, args: ['--origin', 'handoff'] });
  assert.equal(result.code, 0, result.stderr);
  return run;
}

/** One observation pass at `minute`: rows of `{url, head, verdict, state, draft, findings, reason}`. */
function observe(run, minute, rows, session = 's1') {
  const result = monitor('observe', run, {
    now: at(minute),
    session,
    input: rows.map((row) => ({ state: 'open', observedAt: at(minute), links: [`${row.url}/checks`], ...row })),
  });
  assert.equal(result.code, 0, result.stderr || JSON.stringify(result.json));
  return result.json;
}

const member = (report, url) => report.members.find((entry) => entry.url === url);
const finding = { id: 'F1', correction: 'round the cart total before tax', evidence: 'https://github.com/acme/shop/actions/runs/5' };

describe('MEI-316 repair cycles in the monitoring helper', () => {
  test('AC3: a repair verdict with budget left is the next step, for every PR needing one, while the set waits', (t) => {
    const run = started(t);
    const seen = observe(run, 2, [
      { url: SHOP, head: SHOP_HEAD, verdict: 'repair', reason: 'test fails', findings: [finding] },
      { url: CART, head: CART_HEAD, verdict: 'clean' },
    ]);
    assert.equal(seen.status, 'active');
    assert.deepEqual(seen.next, { action: 'repair', cycle: 1, reserved: false, urls: [SHOP], waitSeconds: 0 });
    assert.equal(seen.quietSince, null, 'a sibling does not verify while a repair is due');
    const again = observe(run, 4, [
      { url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] },
      { url: CART, head: CART_HEAD, verdict: 'clean' },
    ]);
    assert.equal(member(again, CART).status, 'watching');
    assert.equal(again.next.action, 'repair');
  });

  test('AC2: one cycle covers the whole coordinated attempt; a second active cycle and a fourth cycle are refused', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    const reserved = monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1 and the cart contract', '--url', SHOP, '--url', CART] });
    assert.equal(reserved.code, 0, reserved.stderr);
    assert.deepEqual(reserved.json.cycles, { used: 1, limit: 3 });
    assert.equal(reserved.json.activeCycle, 1);
    assert.deepEqual(reserved.json.next, { action: 'repair', cycle: 1, reserved: true, urls: [SHOP, CART], waitSeconds: 0 });
    assert.deepEqual(reserved.json.members.map((entry) => entry.status), ['repairing', 'repairing']);

    const second = monitor('reserve-cycle', run, { now: at(4), args: ['--reason', 'conflict in cart.js', '--url', SHOP] });
    assert.equal(second.code, 1);
    assert.equal(second.json.status, 'cycle-active');

    for (const [n, minute] of [[1, 5], [2, 6], [3, 7]]) {
      if (n > 1) {
        const conflict = monitor('reserve-cycle', run, { now: at(minute - 0.5), args: ['--reason', `merge main to clear the conflict, try ${n}`, '--url', SHOP] });
        assert.equal(conflict.code, 0, `a conflict repair reserves a cycle like any other: ${conflict.stderr}`);
      }
      assert.equal(monitor('close-cycle', run, { now: at(minute), args: ['--outcome', 'kept-local', '--reason', `try ${n} failed its checks`] }).code, 0);
      observe(run, minute + 0.2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    }
    const fourth = monitor('reserve-cycle', run, { now: at(8), args: ['--reason', 'one more', '--url', SHOP] });
    assert.equal(fourth.code, 1);
    assert.equal(fourth.json.status, 'cycle-cap');
    assert.deepEqual(fourth.json.cycles, { used: 3, limit: 3 });
  });

  test('AC11, AC12: a write is cleared only in an active cycle, for a PR still repaired, right after a fresh observation and before the deadline', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    const none = monitor('check-write', run, { now: at(2.5), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(none.code, 1);
    assert.match(none.json.reason, /no repair cycle is active/);

    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    const outside = monitor('check-write', run, { now: at(3), args: ['--url', CART, '--head', CART_FIX] });
    assert.equal(outside.json.status, 'withheld');
    assert.match(outside.json.reason, /not part of repair cycle 1/);

    const stale = monitor('check-write', run, { now: at(3.5), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(stale.json.status, 'withheld');
    assert.match(stale.json.reason, /observe it again first/);

    observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    const cleared = monitor('check-write', run, { now: at(4.2), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(cleared.code, 0, cleared.stderr);
    assert.deepEqual(cleared.json.write, { url: SHOP, kind: 'push', head: SHOP_FIX, expectedHead: SHOP_HEAD, deadline: at(30), checkout: '/work/shop', branch: 'feat-latency', base: 'main' });
    assert.equal(cleared.json.intendedWrites[0].state, 'in-flight');

    assert.equal(monitor('check-write', run, { now: at(4.3), session: 's2', args: ['--url', SHOP, '--head', SHOP_FIX] }).json.status, 'not-writer');
    const late = monitor('check-write', run, { now: at(30), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(late.code, 1);
    assert.equal(late.json.status, 'ended', 'no time left: the write is withheld');
  });

  test('AC9, AC15: a recorded push makes the pushed commit the head to assess, restarts the quiet period and moves what siblings rest on', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    monitor('check-write', run, { now: at(4.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
    const pushed = monitor('record-write', run, { now: at(4.3), args: ['--url', SHOP, '--outcome', 'pushed', '--head', SHOP_FIX] });
    assert.equal(pushed.code, 0, pushed.stderr);
    const shop = member(pushed.json, SHOP);
    assert.equal(shop.status, 'watching');
    assert.equal(shop.expected, SHOP_FIX);
    assert.equal(shop.verified, SHOP_FIX);
    assert.equal(shop.verdict, null, 'the old verdict does not speak for the new revision');
    assert.deepEqual(member(pushed.json, CART).dependsOn, [{ url: SHOP, revision: SHOP_FIX }]);

    const closed = monitor('close-cycle', run, { now: at(4.4), args: ['--outcome', 'pushed', '--reason', 'F1 fixed and verified', '--evidence', '/run/repair-1/verification.md'] });
    assert.equal(closed.code, 0, closed.stderr);
    assert.equal(closed.json.activeCycle, null);
    assert.equal(closed.json.next.action, 'poll', 'assessment starts again for the new revision');

    const next = observe(run, 5, [{ url: SHOP, head: SHOP_FIX, verdict: 'clean' }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    assert.equal(member(next, SHOP).status, 'watching', 'the pushed head is expected, not an outside push');
    assert.equal(next.quietSince, at(5));
    observe(run, 7, [{ url: SHOP, head: SHOP_FIX, verdict: 'clean' }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    const report = monitor('handoff', run, { now: at(7.1) }).json;
    assert.equal(report.combined.result, 'success');
    assert.deepEqual(member(report, SHOP).attempts, [{ cycle: 1, at: at(3), reason: 'F1', outcome: 'pushed', result: 'F1 fixed and verified' }]);
    assert.deepEqual(member(report, SHOP).writes, [{ cycle: 1, kind: 'push', from: SHOP_HEAD, to: SHOP_FIX, state: 'pushed', reason: null }]);
    assert.ok(member(report, SHOP).evidence.includes('/run/repair-1/verification.md'));
  });

  test('a cycle cannot close as pushed while a PR it holds has no recorded push', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    const refused = monitor('close-cycle', run, { now: at(4), args: ['--outcome', 'pushed', '--reason', 'done'] });
    assert.equal(refused.code, 1);
    assert.match(refused.json.reason, /has no recorded push/);
  });

  test('AC10: a repair that fails its gate stays local; the PR is assessed again and the local commit is reported', (t) => {
    const run = started(t, { ...linked, members: [linked.members[0]] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', reason: 'test fails', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    monitor('record-write', run, { now: at(6), args: ['--url', SHOP, '--outcome', 'withheld', '--head', SHOP_FIX, '--reason', 'gate: check failed: npm test (exit 1)'] });
    const closed = monitor('close-cycle', run, { now: at(6.1), args: ['--outcome', 'kept-local', '--reason', 'npm test still fails: the rounding is off for negative totals'] });
    assert.equal(member(closed.json, SHOP).status, 'watching');
    assert.deepEqual(member(closed.json, SHOP).localRepair, { head: SHOP_FIX, checkout: '/work/shop', cycle: 1, at: '2026-12-16T10:06:00.000Z' });
    observe(run, 7, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    const report = monitor('handoff', run, { now: at(7.5) }).json;
    const shop = member(report, SHOP);
    assert.equal(shop.observedHead, SHOP_HEAD, 'nothing was pushed');
    assert.ok(shop.risks.some((risk) => risk.includes(`repair commit ${SHOP_FIX}`) && risk.includes('/work/shop')), shop.risks.join('\n'));
    assert.deepEqual(shop.writes.map((write) => write.state), ['withheld']);
    assert.match(shop.attempts[0].result, /rounding is off/);
    assert.equal(report.combined.result, 'incomplete');
  });

  test('AC4, AC18: a cause outside the change is declined without a cycle and handed off with its evidence, remedy and command', (t) => {
    const run = started(t, { ...linked, members: [linked.members[0]] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    const declined = monitor('decline', run, { now: at(3), args: ['--url', SHOP, '--reason', 'the failing job times out pulling a registry image (https://github.com/acme/shop/actions/runs/5): outside the change'] });
    assert.equal(declined.code, 0, declined.stderr);
    assert.deepEqual(declined.json.cycles, { used: 0, limit: 3 }, 'declining charges no cycle');
    assert.equal(declined.json.status, 'ended', 'with nothing left to watch or repair, the run hands off');
    const again = monitor('reserve-cycle', run, { now: at(3.5), args: ['--reason', 'x', '--url', SHOP] });
    assert.equal(again.code, 1);
    const shop = member(monitor('handoff', run, { now: at(4) }).json, SHOP);
    assert.equal(shop.outcome, 'blocked');
    assert.match(shop.next.blocker, /registry image/);
    assert.match(shop.next.remedy, /a person settles/);
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
  });

  test('AC8: a stopped cycle declines its PRs for this run with the affected paths in the reason', (t) => {
    const run = started(t, { ...linked, members: [linked.members[0]] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [{ id: 'F1', correction: 'merge main to clear the conflict', evidence: 'mergeable: conflict' }] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'merge main', '--url', SHOP] });
    const closed = monitor('close-cycle', run, { now: at(4), args: ['--outcome', 'stopped', '--reason', 'merge abandoned: src/pricing.js changes the discount rule on both sides'] });
    assert.equal(closed.json.status, 'ended');
    const shop = member(monitor('handoff', run, { now: at(4.5) }).json, SHOP);
    assert.equal(shop.outcome, 'blocked');
    assert.match(shop.next.blocker, /src\/pricing\.js/);
    assert.deepEqual(shop.writes.map((write) => write.state), ['intended'], 'no write was attempted');
  });

  test('AC12, AC17: a merge observed during a repair retires the PR, clears no more writes and reports the write that was in flight', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1 in both', '--url', SHOP, '--url', CART] });
    observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair' }, { url: CART, head: CART_HEAD, verdict: 'repair' }]);
    assert.equal(monitor('check-write', run, { now: at(4.1), args: ['--url', SHOP, '--head', SHOP_FIX] }).code, 0);
    const merged = observe(run, 4.2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'stopped', state: 'merged' }, { url: CART, head: CART_HEAD, verdict: 'repair' }]);
    assert.equal(member(merged, SHOP).status, 'merged');
    assert.match(member(merged, SHOP).reason, /during repair cycle 1/);
    const after = monitor('check-write', run, { now: at(4.3), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(after.json.status, 'withheld');
    assert.match(after.json.reason, /merged/);
    assert.equal(monitor('check-write', run, { now: at(4.3), args: ['--url', CART, '--head', CART_FIX] }).code, 0, 'the open sibling goes on');
    monitor('record-write', run, { now: at(4.4), args: ['--url', SHOP, '--outcome', 'withheld', '--reason', 'guard: the PR is merged'] });
    const report = monitor('handoff', run, { now: at(5) }).json;
    const shop = member(report, SHOP);
    assert.equal(shop.outcome, 'merged');
    assert.deepEqual(shop.writes, [{ cycle: 1, kind: 'push', from: SHOP_HEAD, to: SHOP_FIX, state: 'withheld', reason: 'guard: the PR is merged' }], 'the commit it meant to push is kept');
    assert.notEqual(report.combined.result, 'success');
  });

  test('review F1: a write withheld because the PR merged, observed before the cycle closes, hands off merged', (t) => {
    const run = started(t, { ...linked, members: [linked.members[0]] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair' }]);
    assert.equal(monitor('check-write', run, { now: at(4.1), args: ['--url', SHOP, '--head', SHOP_FIX] }).code, 0);
    monitor('record-write', run, { now: at(4.3), args: ['--url', SHOP, '--outcome', 'withheld', '--head', SHOP_FIX, '--reason', 'refresh withheld: the PR is merged'] });
    const seen = observe(run, 4.4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'stopped', state: 'merged' }]);
    assert.equal(member(seen, SHOP).status, 'merged');
    const shop = member(monitor('handoff', run, { now: at(5) }).json, SHOP);
    assert.equal(shop.outcome, 'merged');
    assert.notEqual(shop.next?.command, `/repair-pr ${SHOP}`, 'a merged PR gets no repair command');
  });

  test('review F2: a cycle that pushed one PR and kept a sibling local reports each PR by its own write', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1 in both', '--url', SHOP, '--url', CART] });
    observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair' }, { url: CART, head: CART_HEAD, verdict: 'repair' }]);
    monitor('check-write', run, { now: at(4.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
    monitor('record-write', run, { now: at(4.2), args: ['--url', SHOP, '--outcome', 'pushed', '--head', SHOP_FIX] });
    monitor('check-write', run, { now: at(4.3), args: ['--url', CART, '--head', CART_FIX] });
    monitor('record-write', run, { now: at(4.4), args: ['--url', CART, '--outcome', 'withheld', '--head', CART_FIX, '--reason', 'gate: lint fails'] });
    const closed = monitor('close-cycle', run, { now: at(4.5), args: ['--outcome', 'kept-local', '--reason', 'shop pushed, cart kept local'] });
    assert.equal(closed.code, 0, closed.stderr || JSON.stringify(closed.json));
    const report = monitor('handoff', run, { now: at(5) }).json;
    assert.equal(member(report, SHOP).attempts[0].outcome, 'pushed');
    assert.equal(member(report, CART).attempts[0].outcome, 'kept-local');
  });

  test('review F10: a linked set pushed only in part is paused, never verified as a combination no round tested', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1 in both', '--url', SHOP, '--url', CART] });
    observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair' }, { url: CART, head: CART_HEAD, verdict: 'repair' }]);
    monitor('check-write', run, { now: at(4.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
    monitor('record-write', run, { now: at(4.2), args: ['--url', SHOP, '--outcome', 'pushed', '--head', SHOP_FIX] });
    monitor('check-write', run, { now: at(4.3), args: ['--url', CART, '--head', CART_FIX] });
    monitor('record-write', run, { now: at(4.4), args: ['--url', CART, '--outcome', 'withheld', '--head', CART_FIX, '--reason', 'guard: head moved'] });
    const closed = monitor('close-cycle', run, { now: at(4.5), args: ['--outcome', 'kept-local', '--reason', 'shop pushed, cart kept local'] });
    assert.equal(closed.code, 0, closed.stderr || JSON.stringify(closed.json));
    assert.equal(member(closed.json, SHOP).status, 'paused');
    assert.match(member(closed.json, SHOP).reason, new RegExp(`rests on ${CART} at ${CART_FIX}, which the host does not hold`));
    assert.equal(member(closed.json, CART).status, 'paused');
    for (const minute of [5, 7.5]) {
      observe(run, minute, [{ url: SHOP, head: SHOP_FIX, verdict: 'clean' }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    }
    const report = monitor('handoff', run, { now: at(8) }).json;
    assert.notEqual(report.combined.result, 'success');
    assert.equal(member(report, SHOP).outcome, 'paused');
    assert.equal(member(report, SHOP).next.command, `/repair-pr ${SHOP}`);
  });

  test('review F14: a PR blocked as unavailable returns to watching once it can be read and is clean', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'unavailable', reason: 'host returned 502' }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    const back = observe(run, 3, [{ url: SHOP, head: SHOP_HEAD, verdict: 'clean' }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    assert.equal(member(back, SHOP).status, 'watching');
  });

  test('review F3: a write cleared but never recorded is reported as unknown when the PR merges, not as unwritten', (t) => {
    const run = started(t, { ...linked, members: [linked.members[0]] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair' }]);
    monitor('check-write', run, { now: at(4.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
    observe(run, 4.2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'stopped', state: 'merged' }]);
    const shop = member(monitor('handoff', run, { now: at(5) }).json, SHOP);
    assert.ok(shop.risks.some((risk) => /in flight when the PR was merged, and no outcome was recorded: reconcile with the host/.test(risk)), shop.risks.join('\n'));
    assert.ok(!shop.risks.some((risk) => /nothing more was written/.test(risk)));
  });

  test('AC12: a push that lands after the PR merged is reported as such', (t) => {
    const run = started(t, { ...linked, members: [linked.members[0]] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair' }]);
    monitor('check-write', run, { now: at(4.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
    observe(run, 4.2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'stopped', state: 'merged' }]);
    const recorded = monitor('record-write', run, { now: at(4.5), args: ['--url', SHOP, '--outcome', 'pushed', '--head', SHOP_FIX] });
    assert.equal(recorded.code, 0, 'the outcome of a write in flight is recorded even after the run ended');
    assert.equal(member(recorded.json, SHOP).status, 'merged', 'a recorded push revives nothing');
    const shop = member(monitor('handoff', run, { now: at(5) }).json, SHOP);
    assert.ok(shop.risks.some((risk) => risk.includes(`${SHOP_FIX} was pushed after the PR was observed merged`)), shop.risks.join('\n'));
  });

  test('AC13: an outside push during a repair pauses that PR and what rests on it, keeps the local repair, and lets an independent sibling go on', (t) => {
    const input = {
      ...linked,
      verifiedTogether: false,
      members: [
        { ...linked.members[0], restsOn: [] },
        { ...linked.members[1], restsOn: [] },
      ],
    };
    const run = started(t, input);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1 in both', '--url', SHOP, '--url', CART] });
    monitor('record-write', run, { now: at(4), args: ['--url', SHOP, '--outcome', 'withheld', '--head', SHOP_FIX, '--reason', 'guard: origin feat-latency moved'] });
    const moved = observe(run, 4.1, [{ url: SHOP, head: OUTSIDE, verdict: 'stopped' }, { url: CART, head: CART_HEAD, verdict: 'repair' }]);
    assert.equal(member(moved, SHOP).status, 'paused');
    assert.equal(member(moved, CART).status, 'repairing', 'cart rests on nothing shop holds');
    assert.equal(monitor('check-write', run, { now: at(4.2), args: ['--url', SHOP, '--head', SHOP_FIX] }).json.status, 'withheld');
    assert.equal(monitor('check-write', run, { now: at(4.2), args: ['--url', CART, '--head', CART_FIX] }).code, 0);
    monitor('record-write', run, { now: at(4.3), args: ['--url', CART, '--outcome', 'pushed', '--head', CART_FIX] });
    monitor('close-cycle', run, { now: at(4.4), args: ['--outcome', 'pushed', '--reason', 'cart repaired; shop paused by an outside push'] });
    const report = monitor('handoff', run, { now: at(5) }).json;
    const shop = member(report, SHOP);
    assert.equal(shop.outcome, 'paused');
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
    assert.ok(shop.risks.some((risk) => risk.includes(SHOP_FIX)), 'the local repair is named');
    assert.equal(member(report, CART).expectedHead, CART_FIX);
  });

  test('AC13: an outside push to a PR its siblings rest on pauses their writes too', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1 in both', '--url', SHOP, '--url', CART] });
    const moved = observe(run, 4, [{ url: SHOP, head: OUTSIDE, verdict: 'stopped' }, { url: CART, head: CART_HEAD, verdict: 'repair' }]);
    assert.equal(member(moved, CART).status, 'paused');
    assert.match(member(moved, CART).reason, /rests on/);
    const refused = monitor('check-write', run, { now: at(4.1), args: ['--url', CART, '--head', CART_FIX] });
    assert.equal(refused.code, 1, 'no write to a paused PR');
    assert.deepEqual(member(moved, CART).dependsOn, [{ url: SHOP, revision: SHOP_HEAD }]);
  });

  test('AC12 (F5): a cycle whose PRs all merged, closed or paused closes itself, so the open siblings go on to verify', (t) => {
    const run = started(t, { ...linked, verifiedTogether: false, members: [{ ...linked.members[0], restsOn: [] }, { ...linked.members[1], restsOn: [] }] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    const merged = observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'stopped', state: 'merged' }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    assert.equal(merged.activeCycle, null);
    assert.equal(merged.next.action, 'final-assessment', 'cart\'s quiet period starts');
    observe(run, 6, [{ url: CART, head: CART_HEAD, verdict: 'clean' }]);
    const report = monitor('handoff', run, { now: at(6.1) }).json;
    assert.equal(member(report, CART).outcome, 'verified');
    assert.equal(member(report, SHOP).attempts[0].outcome, 'stopped', 'nothing was pushed, so the attempt is not reported as pushed');
  });

  test('F23: a cycle that pushed stays open for the flow to close with its reports, and a sibling it did not push is not reported as pushed', (t) => {
    const run = started(t, { ...linked, verifiedTogether: false, members: [{ ...linked.members[0], restsOn: [] }, { ...linked.members[1], restsOn: [] }] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1 in both', '--url', SHOP, '--url', CART] });
    observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair' }, { url: CART, head: CART_HEAD, verdict: 'repair' }]);
    monitor('check-write', run, { now: at(4.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
    monitor('record-write', run, { now: at(4.2), args: ['--url', SHOP, '--outcome', 'pushed', '--head', SHOP_FIX] });
    const merged = observe(run, 4.3, [{ url: SHOP, head: SHOP_FIX, verdict: 'pending' }, { url: CART, head: CART_HEAD, verdict: 'stopped', state: 'merged' }]);
    assert.equal(merged.activeCycle, 1, 'the flow closes a cycle that pushed');
    assert.deepEqual(merged.next, { action: 'repair', cycle: 1, reserved: true, urls: [], waitSeconds: 0 });
    const closed = monitor('close-cycle', run, { now: at(4.4), args: ['--outcome', 'pushed', '--reason', 'shop repaired; cart merged meanwhile', '--evidence', '/run/repair-1/verification.md'] });
    assert.equal(closed.code, 0, closed.stderr || JSON.stringify(closed.json));
    const report = monitor('handoff', run, { now: at(5) }).json;
    assert.equal(member(report, SHOP).attempts[0].outcome, 'pushed');
    assert.equal(member(report, CART).attempts[0].outcome, 'not pushed');
    assert.ok(member(report, SHOP).evidence.includes('/run/repair-1/verification.md'));
  });

  test('F16: a cycle cannot close as pushed when it recorded no push', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP, '--url', CART] });
    observe(run, 4, [{ url: SHOP, head: OUTSIDE, verdict: 'stopped' }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
    const refused = monitor('close-cycle', run, { now: at(4.1), args: ['--outcome', 'pushed', '--reason', 'done'] });
    assert.equal(refused.code, 1);
  });

  test('F11: the writer holds the run through a long repair step; the short lease applies again once the cycle closes', (t) => {
    const run = started(t, { ...linked, members: [linked.members[0]] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    assert.equal(monitor('start', run, { now: at(12), session: 's2', input: linked, args: ['--origin', 'handoff'] }).json.role, 'observer', 'a second session cannot take the run during the build');
    observe(run, 14, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair' }]);
    assert.equal(monitor('check-write', run, { now: at(14.2), args: ['--url', SHOP, '--head', SHOP_FIX] }).code, 0, 'eleven minutes into the cycle, the writer still holds the run');
    monitor('close-cycle', run, { now: at(15), args: ['--outcome', 'kept-local', '--reason', 'checks fail'] });
    assert.equal(monitor('start', run, { now: at(18.5), session: 's2', input: linked, args: ['--origin', 'handoff'] }).json.role, 'writer');
  });

  test('F17: an observation that confirms no head does not count as fresh for a write', (t) => {
    const run = started(t, { ...linked, members: [linked.members[0]] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    observe(run, 5, [{ url: SHOP, verdict: 'unavailable', reason: 'HTTP 502' }]);
    const refused = monitor('check-write', run, { now: at(5.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(refused.json.status, 'withheld');
    assert.match(refused.json.reason, /observe it again first/);
  });

  test('AC16: a stopped repair leaves each PR\'s review status as last observed', (t) => {
    const run = started(t, { ...linked, members: [linked.members[0]] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding], draft: true }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    monitor('close-cycle', run, { now: at(4), args: ['--outcome', 'stopped', '--reason', 'semantic conflict'] });
    assert.equal(member(monitor('handoff', run, { now: at(5) }).json, SHOP).reviewStatus, 'draft');
  });

  test('AC18: a run that ends inside a cycle names the unfinished repair and the command that resumes it', (t) => {
    const run = started(t, { ...linked, members: [linked.members[0]] });
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    const shop = member(monitor('handoff', run, { now: at(31) }).json, SHOP);
    assert.equal(shop.outcome, 'unverified');
    assert.match(shop.next.blocker, /repair cycle 1 did not finish/);
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
  });
});

// ---------------------------------------------------------------------------------------------------------
// The gate before a repair push
// ---------------------------------------------------------------------------------------------------------

const HEAD = '1'.repeat(40);
const OLD = '2'.repeat(40);

const verificationReport = ({ commit = HEAD, checks = 'pass', evidence = [['AC1', 'evidence', '`e/AC1.txt`']], participants } = {}) => [
  '# Verification report', '', `Commit: ${commit}`, 'Branch: feat-latency', 'Base:   main', '',
  '## Checks', '| Command | Exit | Result |', '|---|---|---|', `| \`npm test\` | ${checks === 'pass' ? 0 : 1} | ${checks} |`, 'Checks left changes: none', '',
  ...(participants ? ['## Participants', '| Repository | Role | Base | Revision | Checkout |', '|---|---|---|---|---|', ...participants.map(([repo, sha]) => `| ${repo} | changed | ${OLD} | ${sha} | pinned |`), ''] : []),
  '## Evidence', 'Evidence: e', '| Criterion | Result | Where |', '|---|---|---|', ...evidence.map((row) => `| ${row.join(' | ')} |`), '',
].join('\n');

const ledgerFile = (outcome = 'accepted') => `# Review ledger\n\n<!-- katana:review-ledger:v1 -->\n\nOutcome: ${outcome}\n`;

function gate(t, { verification = verificationReport(), ledger = ledgerFile(), checks = [verificationReport()], coverage, heads = [HEAD], expects = [] } = {}) {
  const dir = tempDir(t);
  const write = (name, text) => {
    const path = join(dir, name);
    writeFileSync(path, text);
    return path;
  };
  const args = [...heads.flatMap((head) => ['--head', head]), ...expects.flatMap((expect) => ['--expect', expect]), '--verification', write('verification.md', verification), '--ledger', write('ledger.md', ledger)];
  checks.forEach((text, k) => args.push('--checks', write(`checks-${k}.md`, text)));
  if (coverage) args.push('--coverage', write('coverage.md', coverage));
  return script('gate.mjs', args);
}

describe('MEI-316 the gate before a repair push (AC9, AC10)', () => {
  test('reports stamped for the head, passing checks, full evidence and an accepted review let the push go', (t) => {
    const result = gate(t);
    assert.equal(result.code, 0, result.stderr || JSON.stringify(result.json));
    assert.equal(result.json.status, 'pass');
  });

  test('a report stamped for another commit is stale, whatever it says', (t) => {
    const result = gate(t, { verification: verificationReport({ commit: OLD }) });
    assert.equal(result.code, 1);
    assert.equal(result.json.status, 'stale');
    assert.match(result.json.stale[0], new RegExp(`ran on ${OLD}`));
  });

  test('a failing check, a failing criterion, a failed contract or a review that is not accepted keeps the repair local', (t) => {
    assert.match(gate(t, { checks: [verificationReport({ checks: 'fail' })] }).json.failures.join(), /check failed: `npm test` \(exit 1\)/);
    assert.match(gate(t, { verification: verificationReport({ evidence: [['AC1', 'fail', 'total is 10.01']] }) }).json.failures.join(), /AC1: total is 10.01/);
    const coverage = `Commit: ${HEAD}\n\n## Cross-repo\n| Contract | Result | Where |\n|---|---|---|\n| cart API | fail | shape changed |\n`;
    assert.match(gate(t, { coverage }).json.failures.join(), /contract failed: cart API/);
    const review = gate(t, { ledger: ledgerFile('revision needed') });
    assert.equal(review.code, 1);
    assert.match(review.json.failures.join(), /review ledger outcome: revision needed/);
  });

  test('missing required evidence is a gap, and a gap keeps the repair local too', (t) => {
    const result = gate(t, { verification: verificationReport({ evidence: [['AC1', 'gap', 'the browser could not start']] }) });
    assert.equal(result.code, 1);
    assert.equal(result.json.status, 'fail');
    assert.deepEqual(result.json.gaps, ['AC1: the browser could not start']);
  });

  test('F20: a linked set passes with its coverage stamped as its integrated verification, the home commit', (t) => {
    const CART_SHA = '3'.repeat(40);
    const HOME = '4'.repeat(40);
    const heads = [`shop=${HEAD}`, `cart=${CART_SHA}`];
    const checks = [verificationReport(), verificationReport({ commit: CART_SHA })];
    const verification = verificationReport({ commit: HOME, participants: [['shop', HEAD], ['cart', CART_SHA]] });
    const coverage = (commit) => `Commit: ${commit}\n\n## Cross-repo\n| Contract | Result | Where |\n|---|---|---|\n| cart API | pass | e/cart.txt |\n`;
    const fresh = gate(t, { verification, heads, checks, coverage: coverage(HOME) });
    assert.equal(fresh.json.status, 'pass', JSON.stringify(fresh.json));
    const stale = gate(t, { verification, heads, checks, coverage: coverage(OLD) });
    assert.equal(stale.json.status, 'stale');
    assert.match(stale.json.stale.join(), /coverage: stamped/);
  });

  test('an integrated run is checked repo by repo against the heads of the linked set', (t) => {
    const CART_SHA = '3'.repeat(40);
    const heads = [`shop=${HEAD}`, `cart=${CART_SHA}`];
    const checks = [verificationReport(), verificationReport({ commit: CART_SHA })];
    const fresh = verificationReport({ participants: [['shop', HEAD], ['cart', CART_SHA]] });
    assert.equal(gate(t, { verification: fresh, heads, checks }).json.status, 'pass');
    const stale = verificationReport({ participants: [['shop', HEAD], ['cart', OLD]] });
    const result = gate(t, { verification: stale, heads, checks });
    assert.equal(result.json.status, 'stale');
    assert.match(result.json.stale.join(), /cart was tested at/);
    const single = gate(t, { verification: verificationReport(), heads, checks });
    assert.equal(single.json.status, 'stale', 'one commit stamp cannot speak for two heads');
    const unchecked = gate(t, { verification: fresh, heads, checks: [verificationReport()] });
    assert.equal(unchecked.json.status, 'fail');
    assert.match(unchecked.json.gaps.join(), new RegExp(`cart: no checks report for ${CART_SHA}`));
  });

  test('F14: a ledger written before the verification it should have reviewed is stale', (t) => {
    const dir = tempDir(t);
    const verification = join(dir, 'verification.md');
    const ledger = join(dir, 'ledger.md');
    const checks = join(dir, 'checks.md');
    writeFileSync(ledger, ledgerFile());
    writeFileSync(verification, verificationReport());
    writeFileSync(checks, verificationReport());
    utimesSync(ledger, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    const result = script('gate.mjs', ['--head', HEAD, '--verification', verification, '--ledger', ledger, '--checks', checks]);
    assert.equal(result.json.status, 'stale');
    assert.match(result.json.stale.join(), /rerun the review/);
  });

  test('review F4: an incomplete mutation run, a preliminary ledger or a checks report without its Checks section keeps the repair local', (t) => {
    const incomplete = verificationReport().replace('## Evidence', '## Mutation\nMutation command: `npx stryker run`\nSurviving mutants: not recorded\n\n## Evidence');
    assert.match(gate(t, { checks: [incomplete] }).json.failures.join(), /mutation run incomplete/);
    const completed = incomplete.replace('Surviving mutants', 'Mutation run: completed\nSurviving mutants');
    assert.equal(gate(t, { checks: [completed] }).json.status, 'pass');
    const preliminary = ledgerFile().replace('Outcome: accepted', `Outcome: accepted\n\nPreliminary: ${HEAD}`);
    const early = gate(t, { ledger: preliminary });
    assert.equal(early.json.status, 'fail');
    assert.match(early.json.failures.join(), /review ledger is preliminary/);
    const noChecks = verificationReport().replace(/## Checks[\s\S]*?Checks left changes: none\n/, '');
    const missing = gate(t, { checks: [noChecks] });
    assert.equal(missing.json.status, 'fail');
    assert.match(missing.json.gaps.join(), /report has no Checks section/);
  });

  test('review F12: a bare head against an integrated run is a usage error, never a stale report to rerun', (t) => {
    const HOME = '4'.repeat(40);
    const verification = verificationReport({ commit: HOME, participants: [['shop', HEAD]] });
    const bare = gate(t, { verification, heads: [HEAD] });
    assert.equal(bare.code, 2);
    assert.match(bare.stderr, /integrated run: pass --head <repo>=<sha>/);
    assert.equal(gate(t, { verification, heads: [`shop=${HEAD}`] }).json.status, 'pass');
  });

  test('review F9: an unchanged sibling verified at another revision than its PR head keeps the repair local', (t) => {
    const HOME = '4'.repeat(40);
    const CART_SHA = '3'.repeat(40);
    const verification = verificationReport({ commit: HOME, participants: [['shop', HEAD], ['cart', OLD]] });
    const pinned = gate(t, { verification, heads: [`shop=${HEAD}`], expects: [`cart=${OLD}`] });
    assert.equal(pinned.json.status, 'pass', JSON.stringify(pinned.json));
    const behind = gate(t, { verification, heads: [`shop=${HEAD}`], expects: [`cart=${CART_SHA}`] });
    assert.equal(behind.json.status, 'fail');
    assert.match(behind.json.failures.join(), new RegExp(`cart ran at ${OLD}, its PR head is ${CART_SHA}`));
    assert.match(gate(t, { verification, heads: [`shop=${HEAD}`], expects: [`ledger=${OLD}`] }).json.failures.join(), /ledger is not among its participants/);
  });

  test('F12, F13: no checks report, or a verification that exercised nothing, keeps the repair local', (t) => {
    const unchecked = gate(t, { checks: [] });
    assert.equal(unchecked.json.status, 'fail');
    assert.match(unchecked.json.gaps.join(), /no checks report/);
    const off = verificationReport({ evidence: [] }).replace('Evidence: e', 'Evidence: off');
    const result = gate(t, { verification: off });
    assert.equal(result.json.status, 'fail');
    assert.match(result.json.gaps.join(), /exercised nothing/);
  });
});

// ---------------------------------------------------------------------------------------------------------
// Merging the actual base into the feature branch
// ---------------------------------------------------------------------------------------------------------

const gitIn = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

let mergeSeedTemplate = null;
let mergeDefaultFeatureTemplate = null;
after(() => {
  if (mergeSeedTemplate) rmSync(mergeSeedTemplate.root, { recursive: true, force: true });
  if (mergeDefaultFeatureTemplate) rmSync(mergeDefaultFeatureTemplate.root, { recursive: true, force: true });
});

/** An origin with `main` and a feature branch `feat-latency`, and a clone checked out on the feature branch. */
function repos(t, { feature = {}, base = {}, renameOnBase, untrackOnFeature, symlinkOnBase } = {}) {
  const commit = (dir, files, message) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir, path, '..'), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-q', '-m', message);
    return gitIn(dir, 'rev-parse', 'HEAD');
  };
  if (!mergeSeedTemplate) {
    const tRoot = mkdtempSync(join(tmpdir(), 'katana-merge-tpl-'));
    const tOrigin = join(tRoot, 'origin.git');
    const tSeed = join(tRoot, 'seed');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', tOrigin]);
    execFileSync('git', ['init', '-q', '-b', 'main', tSeed]);
    gitIn(tSeed, 'config', 'user.name', 'Test');
    gitIn(tSeed, 'config', 'user.email', 'test@example.test');
    gitIn(tSeed, 'config', 'commit.gpgsign', 'false');
    const mainSha = commit(tSeed, { 'src/routes.txt': 'home\ncart\n', 'src/pricing.txt': 'discount: 5%\n', 'lock.txt': 'deps: a\n' }, 'seed');
    gitIn(tSeed, 'remote', 'add', 'origin', tOrigin);
    gitIn(tSeed, 'push', '-q', 'origin', 'main');
    mergeSeedTemplate = { root: tRoot, origin: tOrigin, seed: tSeed, mainSha };
  }
  const root = tempDir(t, 'katana-merge-');
  const origin = join(root, 'origin.git');
  const seed = join(root, 'seed');
  const work = join(root, 'work');
  const cloneSeed = (tpl, destOrigin, destSeed) => {
    cpSync(tpl.origin, destOrigin, { recursive: true });
    cpSync(tpl.seed, destSeed, { recursive: true });
    const cfg = join(destSeed, '.git', 'config');
    writeFileSync(cfg, readFileSync(cfg, 'utf8').replaceAll(tpl.origin, destOrigin));
  };
  const plainFeature = Object.keys(feature).length === 0 && !(untrackOnFeature?.length);
  let head;
  if (plainFeature) {
    if (!mergeDefaultFeatureTemplate) {
      const fRoot = mkdtempSync(join(tmpdir(), 'katana-merge-ftpl-'));
      const fOrigin = join(fRoot, 'origin.git');
      const fSeed = join(fRoot, 'seed');
      cloneSeed(mergeSeedTemplate, fOrigin, fSeed);
      gitIn(fSeed, 'switch', '-q', '-c', 'feat-latency');
      const fHead = commit(fSeed, { 'src/feature.txt': 'fast\n' }, 'feature');
      gitIn(fSeed, 'push', '-q', 'origin', 'feat-latency');
      mergeDefaultFeatureTemplate = { root: fRoot, origin: fOrigin, seed: fSeed, head: fHead };
    }
    cloneSeed(mergeDefaultFeatureTemplate, origin, seed);
    head = mergeDefaultFeatureTemplate.head;
  } else {
    cloneSeed(mergeSeedTemplate, origin, seed);
    gitIn(seed, 'switch', '-q', '-c', 'feat-latency');
    for (const path of untrackOnFeature ?? []) gitIn(seed, 'rm', '-q', '--cached', path);
    head = commit(seed, { 'src/feature.txt': 'fast\n', ...feature }, 'feature');
    gitIn(seed, 'push', '-q', 'origin', 'feat-latency');
  }
  const moved = Object.keys(base).length > 0 || renameOnBase || symlinkOnBase;
  let baseSha;
  if (moved) {
    cpSync(seed, work, { recursive: true });
    gitIn(seed, 'switch', '-q', 'main');
    if (renameOnBase) gitIn(seed, 'mv', ...renameOnBase);
    if (symlinkOnBase) {
      rmSync(join(seed, symlinkOnBase[0]));
      symlinkSync(symlinkOnBase[1], join(seed, symlinkOnBase[0]));
    }
    baseSha = commit(seed, base, 'base moves');
    gitIn(seed, 'push', '-q', 'origin', 'main');
  } else {
    baseSha = mergeSeedTemplate.mainSha;
    cpSync(seed, work, { recursive: true });
  }
  const snapshot = join(root, 'snapshot.json');
  const writeSnapshot = (merge = { state: 'conflict', methods: ['merge', 'squash'] }) => writeFileSync(snapshot, JSON.stringify({
    format: 'katana-pr-snapshot/1', base: { ref: 'main', sha: baseSha }, head: { ref: 'feat-latency', sha: head }, merge,
  }));
  writeSnapshot();
  const pushes = () => gitIn(origin, 'rev-parse', 'refs/heads/feat-latency');
  return { work, head, baseSha, snapshot, writeSnapshot, pushes };
}

const mergeBase = (command, work, snapshot) => script('merge-base.mjs', [command, '--checkout', work, ...(snapshot ? ['--snapshot', snapshot] : [])]);
const parents = (work) => gitIn(work, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ').slice(1);

describe('MEI-316 merging the actual base into the feature branch (AC5-AC8)', () => {
  test('AC5: a required update fetches the PR\'s actual base and merges it into the feature branch, keeping both sides, without pushing', (t) => {
    const { work, head, baseSha, snapshot, pushes } = repos(t, { base: { 'src/other.txt': 'base work\n' } });
    const result = mergeBase('merge', work, snapshot);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(result.json.status, 'merged');
    assert.equal(result.json.baseSha, baseSha);
    assert.deepEqual(parents(work), [head, baseSha], 'the feature head first, then the base');
    assert.equal(gitIn(work, 'symbolic-ref', '--short', 'HEAD'), 'feat-latency', 'the merge lands on the feature branch');
    assert.equal(pushes(), head, 'nothing is pushed');
  });

  test('AC6: a base already contained in the branch needs no update and changes nothing', (t) => {
    const { work, head, snapshot } = repos(t);
    const result = mergeBase('merge', work, snapshot);
    assert.equal(result.json.status, 'up-to-date');
    assert.equal(gitIn(work, 'rev-parse', 'HEAD'), head);
  });

  test('AC7: independent additions to the same place are resolved by keeping both, and conclude checks the result', (t) => {
    const { work, head, baseSha, snapshot } = repos(t, { feature: { 'src/routes.txt': 'home\ncart\norders\n' }, base: { 'src/routes.txt': 'home\ncart\nsearch\n' } });
    const conflict = mergeBase('merge', work, snapshot);
    assert.equal(conflict.json.status, 'conflict');
    assert.deepEqual(conflict.json.conflicts, [{ path: 'src/routes.txt', kind: 'both modified' }]);

    const early = mergeBase('conclude', work);
    assert.equal(early.json.status, 'unresolved');

    writeFileSync(join(work, 'src/routes.txt'), 'home\ncart\n<<<<<<< ours\norders\n=======\nsearch\n>>>>>>> theirs\n');
    gitIn(work, 'add', 'src/routes.txt');
    assert.equal(mergeBase('conclude', work).json.status, 'markers', 'a marker left behind is refused');

    writeFileSync(join(work, 'src/routes.txt'), 'home\ncart\norders\nsearch\n');
    gitIn(work, 'add', 'src/routes.txt');
    const done = mergeBase('conclude', work);
    assert.equal(done.code, 0, done.stderr);
    assert.equal(done.json.status, 'merged');
    assert.deepEqual(parents(work), [head, baseSha]);
    assert.equal(readFileSync(join(work, 'src/routes.txt'), 'utf8'), 'home\ncart\norders\nsearch\n');
  });

  test('AC7: a derived file is regenerated from the reconciled inputs before concluding', (t) => {
    const { work, snapshot } = repos(t, { feature: { 'lock.txt': 'deps: a, b\n' }, base: { 'lock.txt': 'deps: a, c\n' } });
    assert.equal(mergeBase('merge', work, snapshot).json.status, 'conflict');
    writeFileSync(join(work, 'lock.txt'), 'deps: a, b, c\n');
    gitIn(work, 'add', 'lock.txt');
    const stray = join(work, 'notes.txt');
    writeFileSync(stray, 'scratch');
    assert.equal(mergeBase('conclude', work).json.status, 'unstaged', 'nothing outside the staged resolution is swept in');
    rmSync(stray);
    assert.equal(mergeBase('conclude', work).json.status, 'merged');
  });

  test('AC8: an ambiguous conflict is abandoned: the branch is back at its head, clean, with the affected paths reported', (t) => {
    const { work, head, snapshot, pushes } = repos(t, { feature: { 'src/pricing.txt': 'discount: 10%\n' }, base: { 'src/pricing.txt': 'discount: 0%\n' } });
    assert.equal(mergeBase('merge', work, snapshot).json.status, 'conflict');
    const abandoned = mergeBase('abandon', work);
    assert.equal(abandoned.code, 0, abandoned.stderr);
    assert.equal(abandoned.json.status, 'abandoned');
    assert.deepEqual(abandoned.json.paths, ['src/pricing.txt']);
    assert.equal(gitIn(work, 'rev-parse', 'HEAD'), head);
    assert.equal(gitIn(work, 'status', '--porcelain'), '');
    assert.equal(pushes(), head);
  });

  test('AC8: a host that allows only rebase merges forbids a merge commit, and nothing changes', (t) => {
    const { work, head, snapshot, writeSnapshot } = repos(t, { base: { 'src/other.txt': 'x\n' } });
    writeSnapshot({ state: 'update-required', methods: ['rebase'] });
    const result = mergeBase('merge', work, snapshot);
    assert.equal(result.code, 1);
    assert.equal(result.json.status, 'forbidden');
    assert.equal(gitIn(work, 'rev-parse', 'HEAD'), head);
  });

  test('unrelated local work is never mixed into the merge', (t) => {
    const { work, head, snapshot } = repos(t, { base: { 'src/other.txt': 'x\n' } });
    writeFileSync(join(work, 'src/feature.txt'), 'work in progress\n');
    const result = mergeBase('merge', work, snapshot);
    assert.equal(result.code, 1);
    assert.equal(result.json.status, 'dirty');
    assert.deepEqual(result.json.paths, ['src/feature.txt']);
    assert.equal(gitIn(work, 'rev-parse', 'HEAD'), head);
    assert.equal(readFileSync(join(work, 'src/feature.txt'), 'utf8'), 'work in progress\n');
  });

  test('a checkout that does not build on the PR head is refused', (t) => {
    const { work, snapshot } = repos(t, { base: { 'src/other.txt': 'x\n' } });
    gitIn(work, 'reset', '-q', '--hard', 'HEAD~1');
    const result = mergeBase('merge', work, snapshot);
    assert.equal(result.json.status, 'diverged');
  });

  test('the merge\'s starting point is kept in the git dir, outside the working tree', (t) => {
    const { work, snapshot } = repos(t, { feature: { 'src/routes.txt': 'a\n' }, base: { 'src/routes.txt': 'b\n' } });
    mergeBase('merge', work, snapshot);
    const state = join(work, '.git', 'katana', 'feat-latency', 'merge-base.json');
    assert.ok(existsSync(state), 'in the branch\'s run folder, which branch-shutdown removes');
    mergeBase('abandon', work);
    assert.ok(!existsSync(state));
  });

  test('F15: an ignored local file the base starts tracking is never overwritten', (t) => {
    const { work, head, snapshot } = repos(t, { feature: { '.gitignore': '.env\n' }, base: { '.env': 'SHARED=1\n' } });
    writeFileSync(join(work, '.env'), 'SECRET=local-only\n');
    const result = mergeBase('merge', work, snapshot);
    assert.equal(result.code, 1);
    assert.equal(result.json.status, 'dirty');
    assert.deepEqual(result.json.paths, ['.env']);
    assert.equal(readFileSync(join(work, '.env'), 'utf8'), 'SECRET=local-only\n');
    assert.equal(gitIn(work, 'rev-parse', 'HEAD'), head);
  });

  test('F15: a base rename onto an ignored local path is refused too', (t) => {
    const { work, head, snapshot } = repos(t, { feature: { '.gitignore': 'config.local\n' }, base: {} , renameOnBase: ['src/pricing.txt', 'config.local'] });
    writeFileSync(join(work, 'config.local'), 'mine\n');
    const result = mergeBase('merge', work, snapshot);
    assert.equal(result.json.status, 'dirty');
    assert.deepEqual(result.json.paths, ['config.local']);
    assert.equal(readFileSync(join(work, 'config.local'), 'utf8'), 'mine\n');
    assert.equal(gitIn(work, 'rev-parse', 'HEAD'), head);
  });

  test('F27: a file the branch stopped tracking, ignored here, blocks a base that changed it', (t) => {
    const { work, head, snapshot } = repos(t, { feature: { '.gitignore': 'lock.txt\n' }, untrackOnFeature: ['lock.txt'], base: { 'lock.txt': 'deps: base\n' } });
    writeFileSync(join(work, 'lock.txt'), 'deps: local\n');
    const result = mergeBase('merge', work, snapshot);
    assert.equal(result.json.status, 'dirty', JSON.stringify(result.json));
    assert.deepEqual(result.json.paths, ['lock.txt']);
    assert.equal(readFileSync(join(work, 'lock.txt'), 'utf8'), 'deps: local\n');
    assert.equal(gitIn(work, 'rev-parse', 'HEAD'), head);
  });

  test('F30: a file the branch stopped tracking, ignored here, blocks a base that turned it into a symlink', (t) => {
    const { work, head, snapshot } = repos(t, { feature: { '.gitignore': 'lock.txt\n' }, untrackOnFeature: ['lock.txt'], symlinkOnBase: ['lock.txt', 'src/routes.txt'] });
    writeFileSync(join(work, 'lock.txt'), 'deps: local\n');
    const result = mergeBase('merge', work, snapshot);
    assert.equal(result.json.status, 'dirty', JSON.stringify(result.json));
    assert.deepEqual(result.json.paths, ['lock.txt']);
    assert.equal(readFileSync(join(work, 'lock.txt'), 'utf8'), 'deps: local\n');
    assert.equal(gitIn(work, 'rev-parse', 'HEAD'), head);
  });

  test('F32: an ignored file or directory where the base adds the other, or the same name in another case, is refused', (t) => {
    const file = repos(t, { feature: { '.gitignore': 'out\n' }, base: { 'out/app.js': 'x\n' } });
    writeFileSync(join(file.work, 'out'), 'build log\n');
    assert.equal(mergeBase('merge', file.work, file.snapshot).json.status, 'dirty');
    assert.equal(readFileSync(join(file.work, 'out'), 'utf8'), 'build log\n');
    const dir = repos(t, { feature: { '.gitignore': 'cache/\n' }, base: { cache: 'x\n' } });
    mkdirSync(join(dir.work, 'cache'));
    writeFileSync(join(dir.work, 'cache', 'data.bin'), 'local\n');
    assert.deepEqual(mergeBase('merge', dir.work, dir.snapshot).json.paths, ['cache']);
    assert.equal(readFileSync(join(dir.work, 'cache', 'data.bin'), 'utf8'), 'local\n');
    const cased = repos(t, { feature: { '.gitignore': 'config.local\n' }, base: { 'Config.local': 'x\n' } });
    gitIn(cased.work, 'config', 'core.ignorecase', 'true');
    writeFileSync(join(cased.work, 'config.local'), 'mine\n');
    assert.deepEqual(mergeBase('merge', cased.work, cased.snapshot).json.paths, ['Config.local']);
    assert.equal(readFileSync(join(cased.work, 'config.local'), 'utf8'), 'mine\n');
  });

  test('F33: names git quotes and an ignored nested repository are compared as real paths', (t) => {
    const accented = repos(t, { feature: { '.gitignore': 'café\n' }, base: { 'café/app.js': 'x\n' } });
    writeFileSync(join(accented.work, 'café'), 'notes\n');
    assert.deepEqual(mergeBase('merge', accented.work, accented.snapshot).json.paths, ['café/app.js']);
    assert.equal(readFileSync(join(accented.work, 'café'), 'utf8'), 'notes\n');
    const cased = repos(t, { feature: { '.gitignore': 'été.env\n' }, base: { 'Été.env': 'x\n' } });
    gitIn(cased.work, 'config', 'core.ignorecase', 'true');
    writeFileSync(join(cased.work, 'été.env'), 'mine\n');
    assert.deepEqual(mergeBase('merge', cased.work, cased.snapshot).json.paths, ['Été.env']);
    assert.equal(readFileSync(join(cased.work, 'été.env'), 'utf8'), 'mine\n');
    const nested = repos(t, { feature: { '.gitignore': 'vendor/lib/\n' }, base: { 'vendor/lib/x.js': 'x\n' } });
    const lib = join(nested.work, 'vendor', 'lib');
    mkdirSync(lib, { recursive: true });
    execFileSync('git', ['init', '-q', lib]);
    writeFileSync(join(lib, 'local.js'), 'mine\n');
    assert.equal(mergeBase('merge', nested.work, nested.snapshot).json.status, 'dirty');
    assert.equal(readFileSync(join(lib, 'local.js'), 'utf8'), 'mine\n');
  });

  test('review F6: an ignored tree whose listing outgrows 1 MiB, such as installed dependencies, does not stop the merge', (t) => {
    const { work, snapshot } = repos(t, { feature: { '.gitignore': 'node_modules/\n' }, base: { 'src/other.txt': 'x\n' } });
    // ~225 bytes per NUL-separated path x 5,000 files = ~1.13 MiB (> 1 MiB default maxBuffer).
    const deep = join(
      work,
      'node_modules',
      'a-package-with-a-fairly-long-name-to-exceed-buffer',
      'nested-package-segment-one',
      'nested-package-segment-two',
      'lib',
      'distribution',
    );
    mkdirSync(deep, { recursive: true });
    for (let i = 0; i < 5_000; i += 1) {
      writeFileSync(join(deep, `module-file-with-a-very-long-deterministic-name-${String(i).padStart(5, '0')}.js`), '');
    }
    const result = mergeBase('merge', work, snapshot);
    assert.equal(result.json?.status, 'merged', result.stderr || JSON.stringify(result.json)?.slice(0, 300));
  });

  test('review F7: a conflicted name git would quote is reported as itself, and conclude refuses its markers', (t) => {
    const { work, snapshot } = repos(t, { feature: { 'my notes.txt': 'feature\n', 'café.txt': 'feature\n' }, base: { 'my notes.txt': 'base\n', 'café.txt': 'base\n' } });
    const conflict = mergeBase('merge', work, snapshot);
    assert.equal(conflict.json.status, 'conflict');
    assert.deepEqual(conflict.json.conflicts.map(({ path }) => path).sort(), ['café.txt', 'my notes.txt']);
    gitIn(work, 'add', '-A');
    const refused = mergeBase('conclude', work);
    assert.equal(refused.json.status, 'markers', JSON.stringify(refused.json));
    assert.deepEqual(refused.json.paths.sort(), ['café.txt', 'my notes.txt']);
  });

  test('F25: a file the branch stopped tracking, ignored here, does not block a base it did not change', (t) => {
    const { work, snapshot } = repos(t, { feature: { '.gitignore': 'lock.txt\n' }, untrackOnFeature: ['lock.txt'], base: { 'src/other.txt': 'x\n' } });
    writeFileSync(join(work, 'lock.txt'), 'deps: local\n');
    const result = mergeBase('merge', work, snapshot);
    assert.equal(result.json.status, 'merged', JSON.stringify(result.json));
    assert.equal(readFileSync(join(work, 'lock.txt'), 'utf8'), 'deps: local\n');
  });

  test('F18: a merge someone else started is neither abandoned nor joined', (t) => {
    const { work, snapshot } = repos(t, { feature: { 'src/routes.txt': 'a\n' }, base: { 'src/routes.txt': 'b\n' } });
    gitIn(work, 'fetch', '-q', 'origin', 'main');
    spawnSync('git', ['-C', work, 'merge', '--no-edit', 'FETCH_HEAD'], { encoding: 'utf8' });
    writeFileSync(join(work, 'src/routes.txt'), 'a\nb\n');
    gitIn(work, 'add', 'src/routes.txt');
    const abandoned = mergeBase('abandon', work);
    assert.equal(abandoned.code, 1);
    assert.equal(abandoned.json.status, 'nothing-to-abandon');
    assert.equal(readFileSync(join(work, 'src/routes.txt'), 'utf8'), 'a\nb\n', 'the staged resolution stays');
    const merged = mergeBase('merge', work, snapshot);
    assert.equal(merged.json.status, 'merge-in-progress');
    assert.match(merged.json.reason, /did not start/);
  });
});
