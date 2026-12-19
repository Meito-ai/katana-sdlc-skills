import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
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
const AGAIN = 'f'.repeat(40);
const T0 = '2026-12-16T10:00:00.000Z';
const at = (minutes) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

function tempDir(t, prefix = 'katana-recover-') {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function script(name, args, { input } = {}) {
  const result = spawnSync(process.execPath, [join(SCRIPTS, name), ...args], { input: input === undefined ? '' : JSON.stringify(input), encoding: 'utf8' });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    // not JSON: the caller asserts on stderr
  }
  return { code: result.status, json, stderr: result.stderr };
}

const monitor = (command, run, { now, session = 's1', input, args = [] } = {}) =>
  script('monitor.mjs', [command, run, ...(now ? ['--now', now] : []), ...(session ? ['--session', session] : []), ...args], { input });

const shopMember = { repo: 'acme/shop', url: SHOP, checkout: '/work/shop', base: 'main', branch: 'feat-latency', verified: SHOP_HEAD, evidence: ['verification-0.md'] };
const cartMember = { repo: 'acme/cart', url: CART, checkout: '/work/cart', base: 'main', branch: 'feat-latency', verified: CART_HEAD, evidence: ['verification-0.md'] };
const single = { item: 'SHOP-9', input: 'SHOP-9', publishedAt: T0, members: [shopMember] };
const linked = { item: 'SHOP-9', input: 'SHOP-9', publishedAt: T0, verifiedTogether: true, members: [shopMember, cartMember] };
const independent = {
  ...linked,
  members: [{ ...shopMember, restsOn: [] }, { ...cartMember, restsOn: [] }],
};

/** The input step 1 builds for an explicit request: each member at the head the host shows now. */
const request = (heads) => ({
  item: 'SHOP-9',
  members: Object.entries(heads).map(([url, head]) => ({ ...(url === SHOP ? shopMember : cartMember), verified: head, evidence: [] })),
});

function started(t, input = single) {
  const run = tempDir(t, 'katana-run-');
  const result = monitor('start', run, { now: at(1), input, args: ['--origin', 'handoff'] });
  assert.equal(result.code, 0, result.stderr || JSON.stringify(result.json));
  return run;
}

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

/** A run whose one repair cycle cleared the push of SHOP_FIX and then lost the session. */
function inFlight(t) {
  const run = started(t);
  observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
  assert.equal(monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] }).code, 0);
  observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
  const cleared = monitor('check-write', run, { now: at(4.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
  assert.equal(cleared.code, 0, cleared.stderr || JSON.stringify(cleared.json));
  return run;
}

// ---------------------------------------------------------------------------------------------------------
// Interrupted and uncertain writes (R28, R14)
// ---------------------------------------------------------------------------------------------------------

describe('MEI-317 an interrupted or uncertain write is reconciled with the host first (AC1-AC3)', () => {
  test('AC1: a cleared write records the commit it pushes, and no second write is cleared until the host settles the first', (t) => {
    const run = inFlight(t);
    const status = monitor('status', run, { now: at(4.2) }).json;
    assert.equal(status.intendedWrites[0].state, 'in-flight');
    assert.equal(status.intendedWrites[0].to, SHOP_FIX, 'the intended commit is recorded before the push');

    const again = monitor('check-write', run, { now: at(4.3), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(again.code, 1);
    assert.equal(again.json.status, 'withheld');
    assert.match(again.json.reason, /outcome is unknown/);

    const settled = observe(run, 5, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    assert.deepEqual(settled.reconciled, [{ url: SHOP, cycle: 1, outcome: 'not-landed', head: SHOP_HEAD }]);
    assert.equal(settled.intendedWrites[0].state, 'failed');
    assert.match(settled.intendedWrites[0].reason, /not landed/);
    assert.equal(member(settled, SHOP).status, 'repairing', 'the cycle still holds the PR');

    const retry = monitor('check-write', run, { now: at(5.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(retry.code, 0, JSON.stringify(retry.json));
    assert.equal(retry.json.write.head, SHOP_FIX);
  });

  test('check-write needs the full commit the write leaves on the branch', (t) => {
    const run = inFlight(t);
    const missing = monitor('check-write', run, { now: at(4.2), args: ['--url', SHOP] });
    assert.equal(missing.json.status, 'malformed');
    assert.match(missing.json.reason, /--head/);
  });

  test('AC2: a resumed session finds the push landed: it records it without pushing again and leaves only the description refresh', (t) => {
    const run = inFlight(t);
    const resumed = monitor('start', run, { now: at(20), session: 's2', input: single, args: ['--origin', 'handoff'] });
    assert.equal(resumed.json.role, 'writer');
    assert.equal(resumed.json.entry, 'resumed');
    assert.deepEqual(resumed.json.next, { action: 'repair', cycle: 1, reserved: true, urls: [SHOP], waitSeconds: 0 });

    const landed = observe(run, 20.2, [{ url: SHOP, head: SHOP_FIX, verdict: 'stopped', reason: 'head moved' }], 's2');
    assert.deepEqual(landed.reconciled, [{ url: SHOP, cycle: 1, outcome: 'landed', head: SHOP_FIX }]);
    const shop = member(landed, SHOP);
    assert.equal(shop.status, 'watching', 'its own push is no outside change: nothing pauses');
    assert.equal(shop.expected, SHOP_FIX);
    assert.equal(shop.verified, SHOP_FIX, 'the gate verified the pushed commit before it was cleared');
    assert.equal(shop.refresh.head, SHOP_FIX);
    assert.equal(landed.intendedWrites[0].state, 'pushed');
    assert.match(landed.intendedWrites[0].reason, /landed/);
    assert.deepEqual(landed.next.urls, [], 'the cycle has nothing left but to close');

    const closed = monitor('close-cycle', run, { now: at(20.3), session: 's2', args: ['--outcome', 'pushed', '--reason', 'push reconciled as landed'] });
    assert.equal(closed.code, 0, JSON.stringify(closed.json));
    assert.deepEqual(closed.json.next, { action: 'refresh', urls: [SHOP], waitSeconds: 0 });

    observe(run, 20.5, [{ url: SHOP, head: SHOP_FIX, verdict: 'pending' }], 's2');
    const refresh = monitor('check-write', run, { now: at(20.6), session: 's2', args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(refresh.code, 0, JSON.stringify(refresh.json));
    assert.equal(refresh.json.write.expectedHead, SHOP_FIX);
    assert.equal(refresh.json.write.kind, 'refresh');
    const done = monitor('record-write', run, { now: at(20.8), session: 's2', args: ['--url', SHOP, '--outcome', 'refreshed', '--head', SHOP_FIX] });
    assert.equal(done.code, 0, JSON.stringify(done.json));
    assert.equal(member(done.json, SHOP).refresh, null);
    assert.equal(done.json.next.action, 'poll');
    const pushes = done.json.intendedWrites.filter((write) => write.kind !== 'refresh');
    assert.equal(pushes.length, 1, 'the push was never repeated');
  });

  test('AC2: an uncertain push that a fresh explicit run finds on the host is carried over, verified, with only its refresh left', (t) => {
    const run = inFlight(t);
    monitor('record-write', run, { now: at(4.5), args: ['--url', SHOP, '--outcome', 'uncertain', '--head', SHOP_FIX, '--reason', 'push timed out'] });
    assert.equal(monitor('status', run, { now: at(31) }).json.status, 'ended');

    const fresh = monitor('start', run, { now: at(40), session: 's2', input: request({ [SHOP]: SHOP_FIX }), args: ['--origin', 'explicit'] });
    assert.equal(fresh.json.entry, 'fresh');
    assert.equal(fresh.json.run, 2);
    assert.deepEqual(fresh.json.reconciled, [{ url: SHOP, run: 1, cycle: 1, outcome: 'landed', head: SHOP_FIX }]);
    const shop = member(fresh.json, SHOP);
    assert.equal(shop.verified, SHOP_FIX);
    assert.equal(shop.pendingVerification, null, 'the repair was verified before its push');
    assert.equal(shop.refresh.head, SHOP_FIX);
  });

  test('AC2: an interrupted push a fresh run finds missing keeps the verified head and repeats nothing', (t) => {
    const run = inFlight(t);
    const fresh = monitor('start', run, { now: at(40), session: 's2', input: request({ [SHOP]: SHOP_HEAD }), args: ['--origin', 'explicit'] });
    assert.deepEqual(fresh.json.reconciled, [{ url: SHOP, run: 1, cycle: 1, outcome: 'not-landed', head: SHOP_HEAD }]);
    const shop = member(fresh.json, SHOP);
    assert.equal(shop.verified, SHOP_HEAD);
    assert.equal(shop.pendingVerification, null);
    assert.equal(shop.refresh, null);
    assert.deepEqual(fresh.json.cycles, { used: 0, limit: 3 }, 'an explicit request after the run ended grants a fresh budget');
  });

  test('AC3: no write is cleared while the PR\'s open state or live head is not established, or once time is up', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });

    observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', state: null, findings: [finding] }]);
    const unknownState = monitor('check-write', run, { now: at(4.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(unknownState.json.status, 'withheld');
    assert.match(unknownState.json.reason, /open state/);

    observe(run, 5, [{ url: SHOP, verdict: 'unavailable', reason: 'the host refused', need: 'repo read access' }]);
    const unknownHead = monitor('check-write', run, { now: at(5.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(unknownHead.json.status, 'withheld');

    for (const minute of [15, 25]) assert.equal(monitor('beat', run, { now: at(minute) }).code, 0);
    observe(run, 29.5, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    const late = monitor('check-write', run, { now: at(30.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(late.json.status, 'ended');
    assert.equal(monitor('status', run, { now: at(30.2) }).json.intendedWrites[0].state, 'intended', 'nothing was cleared');
  });
});

// ---------------------------------------------------------------------------------------------------------
// Outside pushes and explicit re-entry (R18, R25, R24)
// ---------------------------------------------------------------------------------------------------------

/** A run paused by an outside push during its repair, with the repair kept local. */
function pausedByOutsidePush(t, input = single) {
  const run = started(t, input);
  const others = input.members.filter((each) => each.url !== SHOP).map((each) => ({ url: each.url, head: each.verified, verdict: 'clean' }));
  observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }, ...others]);
  monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
  const moved = observe(run, 5, [{ url: SHOP, head: OUTSIDE, verdict: 'stopped', reason: 'head moved' }, ...others]);
  assert.equal(member(moved, SHOP).status, 'paused');
  const withheld = monitor('check-write', run, { now: at(5.1), args: ['--url', SHOP, '--head', SHOP_FIX] });
  assert.equal(withheld.code, 1, 'no write follows an outside push');
  assert.ok(['withheld', 'ended'].includes(withheld.json.status), JSON.stringify(withheld.json));
  monitor('record-write', run, { now: at(5.2), args: ['--url', SHOP, '--outcome', 'withheld', '--head', SHOP_FIX, '--reason', 'head moved'] });
  return run;
}

describe('MEI-317 an outside push pauses, and following the printed command takes up the new head (AC4-AC7)', () => {
  test('AC4: the paused PR is handed off with both revisions, the preserved local repair and the exact command', (t) => {
    const run = pausedByOutsidePush(t);
    const report = monitor('handoff', run, { now: at(5.5) }).json;
    const shop = member(report, SHOP);
    assert.equal(shop.outcome, 'paused');
    assert.equal(shop.expectedHead, SHOP_HEAD);
    assert.equal(shop.observedHead, OUTSIDE);
    assert.ok(shop.risks.some((risk) => risk.includes(SHOP_FIX) && risk.includes('/work/shop')), 'the local repair and its checkout are named');
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
    assert.equal(report.combined.result, 'incomplete');
  });

  test('AC5, AC6: the explicit request adopts the observed head, drops stale evidence and verifies it before any success', (t) => {
    const run = pausedByOutsidePush(t);
    monitor('handoff', run, { now: at(5.5) });

    const fresh = monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(fresh.json.role, 'writer');
    const shop = member(fresh.json, SHOP);
    assert.deepEqual(shop.adopted, { from: SHOP_HEAD, to: OUTSIDE, at: at(8) });
    assert.equal(shop.expected, OUTSIDE);
    assert.match(shop.pendingVerification.reason, /moved from a{40} to e{40}/);
    assert.deepEqual(shop.preserved, { head: SHOP_FIX, checkout: '/work/shop', cycle: 1, at: at(5.2) }, 'the saved repair is kept, never replayed');
    assert.equal(shop.localRepair, null);

    const clean = observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }], 's2');
    assert.deepEqual(clean.next, { action: 'verify', urls: [SHOP], waitSeconds: 0 });
    assert.equal(clean.quietSince, null, 'no success can begin before the new head is verified');
    observe(run, 11.5, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }], 's2');
    assert.equal(member(monitor('status', run, { now: at(11.6) }).json, SHOP).status, 'watching', 'quiet CI alone does not verify it');

    const stale = monitor('record-verification', run, { now: at(12.5), session: 's2', args: ['--url', SHOP, '--head', SHOP_HEAD, '--outcome', 'pass', '--reason', 'verified'] });
    assert.equal(stale.code, 1);
    assert.equal(stale.json.status, 'stale');

    const passed = monitor('record-verification', run, {
      now: at(13), session: 's2', args: ['--url', SHOP, '--head', OUTSIDE, '--outcome', 'pass', '--reason', 'verified at the adopted head', '--evidence', 'repair-r/verification.md'],
    });
    assert.equal(passed.code, 0, JSON.stringify(passed.json));
    const verified = member(passed.json, SHOP);
    assert.equal(verified.verified, OUTSIDE);
    assert.equal(verified.pendingVerification, null);
    assert.equal(passed.json.next.action, 'poll');

    observe(run, 13.5, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }], 's2');
    const done = observe(run, 15.6, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }], 's2');
    assert.equal(member(done, SHOP).status, 'verified');
    const report = monitor('handoff', run, { now: at(15.7), session: 's2' }).json;
    assert.equal(report.combined.result, 'success');
    assert.deepEqual(member(report, SHOP).evidence.filter((path) => path.endsWith('.md')), ['repair-r/verification.md'], 'the former head\'s evidence no longer counts');
  });

  test('AC7: a contributor fix needs no repair; a second move pauses again without replaying the saved patch', (t) => {
    const run = pausedByOutsidePush(t);
    monitor('handoff', run, { now: at(5.5) });
    monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    const fixed = observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }], 's2');
    assert.notEqual(fixed.next.action, 'repair', 'the defect the saved patch fixed no longer fails');
    assert.equal(fixed.cycles.used, 0);

    const again = observe(run, 10, [{ url: SHOP, head: AGAIN, verdict: 'stopped', reason: 'head moved' }], 's2');
    const shop = member(again, SHOP);
    assert.equal(shop.status, 'paused');
    assert.match(shop.reason, /moved from e{40} to f{40}/);
    assert.equal(shop.localRepair, null, 'nothing is queued to replay');
    assert.equal(again.next.action, 'handoff');
    const report = monitor('handoff', run, { now: at(10.1), session: 's2' }).json;
    assert.equal(member(report, SHOP).next.command, `/repair-pr ${SHOP}`);
  });

  test('AC6: siblings verified with the moved PR are verified again with it, and the set stays incomplete until they are', (t) => {
    const run = pausedByOutsidePush(t, linked);
    const first = monitor('handoff', run, { now: at(5.5) }).json;
    assert.equal(member(first, CART).outcome, 'paused');

    const fresh = monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE, [CART]: CART_HEAD }), args: ['--origin', 'explicit'] });
    assert.ok(member(fresh.json, CART).pendingVerification, 'the sibling rests on the moved head');
    assert.match(member(fresh.json, CART).pendingVerification.reason, /rests on/);

    const both = observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, { url: CART, head: CART_HEAD, verdict: 'clean' }], 's2');
    assert.deepEqual(both.next, { action: 'verify', urls: [SHOP, CART], waitSeconds: 0 });

    const unfinished = monitor('handoff', run, { now: at(9.5), session: 's3' }).json;
    assert.equal(unfinished.combined.result, 'incomplete');
    for (const url of [SHOP, CART]) {
      const entry = member(unfinished, url);
      assert.ok(entry.observedHead && entry.attempts && entry.risks && entry.evidence, `${url} lists head, attempts, risks and evidence`);
      assert.match(entry.next.blocker, /not verified/);
      assert.equal(entry.next.command, `/repair-pr ${url}`);
    }

    const passed = monitor('record-verification', run, {
      now: at(10), session: 's2', args: ['--url', SHOP, '--head', OUTSIDE, '--url', CART, '--head', CART_HEAD, '--outcome', 'pass', '--reason', 'the set verified together'],
    });
    assert.equal(passed.code, 0, JSON.stringify(passed.json));
    assert.deepEqual(member(passed.json, CART).dependsOn, [{ url: SHOP, revision: OUTSIDE }]);
    assert.ok([SHOP, CART].every((url) => member(passed.json, url).pendingVerification === null));
  });

  test('a taken-up head declined because inspect cannot read it stays declined and is handed off with the access needed and how to restore it', (t) => {
    const run = pausedByOutsidePush(t, independent);
    monitor('start', run, { now: at(8), input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    const declined = monitor('decline', run, {
      now: at(8.5),
      args: ['--url', SHOP, '--reason', '/work/shop is not a git checkout', '--need', 'a local checkout of the PR\'s repository', '--restore', 'clone the repository or name its checkout', '--unverifiable'],
    });
    assert.equal(declined.code, 0, JSON.stringify(declined.json));
    assert.notEqual(declined.json.next.action, 'verify', 'a declined head is not verified');
    for (const minute of [9, 10]) {
      const later = observe(run, minute, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, { url: CART, head: CART_HEAD, verdict: 'clean' }]);
      assert.equal(later.status, 'active');
      assert.equal(member(later, SHOP).status, 'blocked', 'clean CI does not undo the decline at that head');
      assert.notEqual(later.next.action, 'verify');
    }
    const shop = member(monitor('handoff', run, { now: at(10.5) }).json, SHOP);
    assert.equal(shop.outcome, 'blocked');
    assert.equal(shop.next.blocker, '/work/shop is not a git checkout: needs a local checkout of the PR\'s repository');
    assert.equal(shop.next.remedy, 'clone the repository or name its checkout');
  });

  test('a taken-up head declined before any observation names the reason as its blocker', (t) => {
    const run = pausedByOutsidePush(t);
    monitor('handoff', run, { now: at(5.5) });
    monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    monitor('decline', run, { now: at(8.5), session: 's2', args: ['--url', SHOP, '--reason', 'dirty: the checkout has local changes (cart.js)'] });
    const shop = member(monitor('handoff', run, { now: at(9), session: 's2' }).json, SHOP);
    assert.equal(shop.next.blocker, 'dirty: the checkout has local changes (cart.js)');
  });

  test('a failed verification of the adopted head blocks it there, is not retried at that head, and names the remedy', (t) => {
    const run = pausedByOutsidePush(t);
    monitor('handoff', run, { now: at(5.5) });
    monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }], 's2');
    const failed = monitor('record-verification', run, {
      now: at(10), session: 's2', args: ['--url', SHOP, '--head', OUTSIDE, '--outcome', 'fail', '--reason', 'AC2 fails: the total is not rounded', '--evidence', 'repair-r/verification.md'],
    });
    assert.equal(failed.code, 0, JSON.stringify(failed.json));
    assert.equal(member(failed.json, SHOP).status, 'blocked');
    const later = observe(run, 11, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }], 's2');
    assert.equal(member(later, SHOP).status, 'blocked', 'clean CI does not clear a failed verification');
    assert.notEqual(later.next.action, 'verify');
    const report = monitor('handoff', run, { now: at(11.1), session: 's2' }).json;
    const shop = member(report, SHOP);
    assert.match(shop.next.blocker, /AC2 fails/);
    assert.match(shop.next.remedy, /push/);
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
  });
});

describe('a decline keeps why it holds a PR back until the head moves', () => {
  const unreadable = '/work/shop is not a git checkout';
  const access = 'a local checkout of the PR\'s repository';
  const restore = 'clone the repository or name its checkout';

  /** An independent pair whose SHOP head moved and was taken up on request, owing a verification. */
  function takenUp(t) {
    const run = pausedByOutsidePush(t, independent);
    const fresh = monitor('start', run, { now: at(8), input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(fresh.code, 0, JSON.stringify(fresh.json));
    return run;
  }
  const decline = (run, minute, args) => {
    const result = monitor('decline', run, { now: at(minute), args: ['--url', SHOP, ...args] });
    assert.equal(result.code, 0, result.stderr || JSON.stringify(result.json));
    return result.json;
  };
  const cart = { url: CART, head: CART_HEAD, verdict: 'clean' };

  test('an align refusal declined with what it needs keeps that need and its remedy into the handoff', (t) => {
    const run = takenUp(t);
    observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'repair', findings: [finding] }, cart]);
    decline(run, 9.5, ['--reason', unreadable, '--need', access, '--restore', restore, '--unverifiable']);
    observe(run, 10, [{ url: SHOP, head: OUTSIDE, verdict: 'repair', findings: [finding] }, cart]);
    const shop = member(monitor('handoff', run, { now: at(10.5) }).json, SHOP);
    assert.match(shop.next.blocker, new RegExp(`^${unreadable}: needs ${access}`));
    assert.equal(shop.next.remedy, restore);
  });

  test('AC2 (F31): a decline followed by lost host access at the same head names both blockers, both remedies and the retry command, and clears host access once restored', (t) => {
    const run = takenUp(t);
    decline(run, 8.5, ['--reason', unreadable, '--need', access, '--restore', restore, '--unverifiable']);
    observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'repair', findings: [finding] }, cart]);
    observe(run, 10, [{ url: SHOP, verdict: 'unavailable', reason: 'checks cannot be read', need: 'a host token', restore: 'sign in again' }, cart]);
    const status = monitor('status', run, { now: at(10.2) }).json;
    assert.deepEqual(member(status, SHOP).declined, { head: OUTSIDE, reason: unreadable, need: access, restore, holdsVerification: true });
    // Observer read during active run shows both the decline and the host-access need without ending the run.
    const view = member(monitor('handoff', run, { now: at(10.3), session: 'observer' }).json, SHOP);
    assert.equal(view.outcome, 'blocked');
    assert.match(view.next.blocker, new RegExp(`${unreadable}: needs ${access}`));
    assert.match(view.next.blocker, /checks cannot be read: needs a host token/);
    assert.match(view.next.remedy, new RegExp(restore));
    assert.match(view.next.remedy, /sign in again/);
    assert.equal(view.next.command, `/repair-pr ${SHOP}`);

    // Once host access returns, the stale host-access blocker clears while the unverifiable decline still holds.
    observe(run, 10.4, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, cart]);
    const afterRestore = member(monitor('handoff', run, { now: at(10.5) }).json, SHOP);
    assert.equal(afterRestore.next.blocker, `${unreadable}: needs ${access}`);
    assert.equal(afterRestore.next.remedy, restore);
    assert.doesNotMatch(afterRestore.next.blocker, /host token/);
    assert.doesNotMatch(afterRestore.next.remedy, /sign in again/);
  });

  test('AC1 (F30): a decline followed by failed verification at the same head names both blockers and remedies and keeps writes refused', (t) => {
    const run = takenUp(t);
    observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'repair', findings: [finding] }, cart]);
    decline(run, 9.2, ['--reason', 'external: flaky runner']);
    const clean = observe(run, 9.5, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, cart]);
    assert.deepEqual(clean.next, { action: 'verify', urls: [SHOP], waitSeconds: 0 });
    const failed = monitor('record-verification', run, {
      now: at(10), args: ['--url', SHOP, '--head', OUTSIDE, '--outcome', 'fail', '--reason', 'AC2 fails: total not rounded', '--evidence', 'verify-1/verification.md'],
    });
    assert.equal(failed.code, 0, JSON.stringify(failed.json));

    assert.equal(monitor('reserve-cycle', run, { now: at(10.1), args: ['--reason', 'retry', '--url', SHOP] }).json.status, 'not-repairable');
    assert.equal(monitor('check-write', run, { now: at(10.2), args: ['--url', SHOP, '--head', AGAIN] }).json.status, 'withheld');

    const shop = member(monitor('handoff', run, { now: at(10.5) }).json, SHOP);
    assert.equal(shop.outcome, 'blocked');
    assert.match(shop.next.blocker, /external: flaky runner/);
    assert.match(shop.next.blocker, /verification of e{40} failed: AC2 fails: total not rounded/);
    assert.match(shop.next.remedy, /a person settles what the blocker names/);
    assert.match(shop.next.remedy, /fix what the verification names on the head branch and push/);
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
  });

  for (const order of ['fail-then-unavailable', 'unavailable-then-fail']) {
    test(`MEI-330: multiple simultaneous blockers (${order}) all appear with remedies while safeguards remain enforced`, (t) => {
      const run = takenUp(t);
      // Exhaust all 3 repair cycles in this run (1 was already used by pausedByOutsidePush).
      for (const n of [2, 3]) {
        assert.equal(monitor('reserve-cycle', run, { now: at(8.2 + n * 0.2), args: ['--reason', `cart try ${n}`, '--url', CART] }).code, 0);
        assert.equal(monitor('close-cycle', run, { now: at(8.3 + n * 0.2), args: ['--outcome', 'kept-local', '--reason', `try ${n} kept local`] }).code, 0);
      }
      observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'repair', findings: [finding] }, cart]);
      decline(run, 9.2, ['--reason', 'external: upstream outage', '--need', 'upstream status', '--restore', 'wait for upstream recovery']);
      if (order === 'fail-then-unavailable') {
        observe(run, 9.4, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, cart]);
        assert.equal(monitor('record-verification', run, {
          now: at(9.6), args: ['--url', SHOP, '--head', OUTSIDE, '--outcome', 'fail', '--reason', 'AC2 fails: total not rounded'],
        }).code, 0);
        observe(run, 9.8, [{ url: SHOP, verdict: 'unavailable', reason: 'HTTP 401', need: 'a signed-in gh session', restore: 'run gh auth login' }, cart]);
      } else {
        observe(run, 9.4, [{ url: SHOP, verdict: 'unavailable', reason: 'HTTP 401', need: 'a signed-in gh session', restore: 'run gh auth login' }, cart]);
        assert.equal(monitor('record-verification', run, {
          now: at(9.6), args: ['--url', SHOP, '--head', OUTSIDE, '--outcome', 'fail', '--reason', 'AC2 fails: total not rounded'],
        }).code, 0);
      }

      // Single-writer, cycle-cap and write safeguards remain intact.
      assert.equal(monitor('observe', run, { now: at(9.9), session: 's2', input: [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }] }).json.status, 'not-writer');
      assert.equal(monitor('reserve-cycle', run, { now: at(9.9), args: ['--reason', 'fourth', '--url', SHOP] }).json.status, 'cycle-cap');
      assert.equal(monitor('check-write', run, { now: at(9.9), args: ['--url', SHOP, '--head', AGAIN] }).json.status, 'withheld');

      const report = monitor('handoff', run, { now: at(10) }).json;
      const shop = member(report, SHOP);
      assert.equal(shop.outcome, 'blocked');
      assert.match(shop.next.blocker, /external: upstream outage: needs upstream status/);
      assert.match(shop.next.blocker, /verification of e{40} failed: AC2 fails: total not rounded/);
      assert.match(shop.next.blocker, /HTTP 401: needs a signed-in gh session/);
      assert.match(shop.next.blocker, /3 of 3 repair cycles are used/);
      assert.match(shop.next.remedy, /wait for upstream recovery/);
      assert.match(shop.next.remedy, /fix what the verification names on the head branch and push/);
      assert.match(shop.next.remedy, /run gh auth login/);
      assert.match(shop.next.remedy, /authorize another bounded attempt/);
      assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
    });
  }

  test('MEI-330: a subsequent commit invalidates old decline, failed verification and host-access blockers', (t) => {
    const run = takenUp(t);
    observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'repair', findings: [finding] }, cart]);
    decline(run, 9.2, ['--reason', unreadable, '--need', access, '--restore', restore, '--unverifiable']);
    assert.equal(monitor('record-verification', run, {
      now: at(9.4), args: ['--url', SHOP, '--head', OUTSIDE, '--outcome', 'fail', '--reason', 'AC2 fails: total not rounded'],
    }).code, 0);
    observe(run, 9.6, [{ url: SHOP, verdict: 'unavailable', reason: 'HTTP 401', need: 'a signed-in gh session', restore: 'run gh auth login' }, cart]);

    const moved = observe(run, 10, [{ url: SHOP, head: AGAIN, verdict: 'stopped', reason: 'head moved' }, cart]);
    assert.equal(member(moved, SHOP).status, 'paused');
    const pausedReport = member(monitor('handoff', run, { now: at(10.1), session: 'observer' }).json, SHOP);
    assert.equal(pausedReport.outcome, 'paused');
    assert.doesNotMatch(pausedReport.next.blocker, /not a git checkout|AC2 fails|HTTP 401/);

    const adopted = monitor('start', run, { now: at(10.5), input: request({ [SHOP]: AGAIN }), args: ['--origin', 'explicit'] });
    assert.equal(adopted.code, 0, JSON.stringify(adopted.json));
    const shop = member(adopted.json, SHOP);
    assert.equal(shop.declined, null);
    assert.equal(shop.pendingVerification.failed, null);

    const clean = observe(run, 11, [{ url: SHOP, head: AGAIN, verdict: 'clean' }, cart]);
    assert.deepEqual(clean.next, { action: 'verify', urls: [SHOP], waitSeconds: 0 });
    const unverified = member(monitor('handoff', run, { now: at(11.1), session: 'observer' }).json, SHOP);
    assert.equal(unverified.outcome, 'unverified');
    assert.doesNotMatch(unverified.next.blocker, /not a git checkout|AC2 fails|HTTP 401/);
    assert.doesNotMatch(unverified.next.remedy, /clone the repository|sign in|gh auth login/);
  });

  test('AC4 (F32): decline rejects unknown --status and --paths flags while carrying them in --reason', (t) => {
    const run = takenUp(t);
    const rejectedStatus = monitor('decline', run, { now: at(8.5), args: ['--url', SHOP, '--unverifiable', '--status', 'dirty', '--reason', 'local changes'] });
    assert.equal(rejectedStatus.code, 2);
    const rejectedPaths = monitor('decline', run, { now: at(8.5), args: ['--url', SHOP, '--unverifiable', '--paths', 'cart.js', '--reason', 'local changes'] });
    assert.equal(rejectedPaths.code, 2);
    const accepted = decline(run, 8.6, ['--unverifiable', '--reason', 'dirty: the checkout has local changes (cart.js)']);
    assert.equal(member(accepted, SHOP).declined.reason, 'dirty: the checkout has local changes (cart.js)');
  });

  test('AC5 (F34): an interrupted takeover followed by a fresh explicit run lists the adopted commit under top-level adopted so the flow inspects it before verifying', (t) => {
    const run = pausedByOutsidePush(t, linked);
    monitor('handoff', run, { now: at(5.5) });
    // Run 2 takes over OUTSIDE, then ends before verification completes.
    const takeover = monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE, [CART]: CART_HEAD }), args: ['--origin', 'explicit'] });
    assert.deepEqual(takeover.json.adopted, [{ url: SHOP, from: SHOP_HEAD, to: OUTSIDE, preserved: { head: SHOP_FIX, checkout: '/work/shop', cycle: 1, at: at(5.2) }, dependents: [CART] }]);
    monitor('handoff', run, { now: at(9), session: 's2' });

    // Run 3 starts fresh at the SAME adopted head OUTSIDE: it must still list SHOP under top-level adopted.
    const fresh = monitor('start', run, { now: at(12), session: 's3', input: request({ [SHOP]: OUTSIDE, [CART]: CART_HEAD }), args: ['--origin', 'explicit'] });
    assert.equal(fresh.code, 0, JSON.stringify(fresh.json));
    assert.equal(fresh.json.entry, 'fresh');
    assert.equal(fresh.json.run, 3);
    assert.deepEqual(fresh.json.adopted, [{ url: SHOP, from: SHOP_HEAD, to: OUTSIDE, preserved: { head: SHOP_FIX, checkout: '/work/shop', cycle: 1, at: at(5.2) }, dependents: [CART] }]);
    assert.ok(member(fresh.json, SHOP).pendingVerification);
    assert.ok(member(fresh.json, CART).pendingVerification);
  });

  test('AC5 (F34): an interrupted takeover resumed in the same active run after writer lease expiry also lists the unverified adopted commit under adopted', (t) => {
    const run = pausedByOutsidePush(t, linked);
    // Still active? No, linked paused both and ended run 1; start run 2 with session s2 adopting OUTSIDE.
    const takeover = monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE, [CART]: CART_HEAD }), args: ['--origin', 'explicit'] });
    assert.equal(takeover.json.run, 2);
    // s2 disappears without inspecting or verifying; after the 15-minute lease (and before the 30-minute deadline), s3 resumes run 2.
    const resumed = monitor('start', run, { now: at(25), session: 's3', input: request({ [SHOP]: OUTSIDE, [CART]: CART_HEAD }), args: ['--origin', 'explicit'] });
    assert.equal(resumed.code, 0, JSON.stringify(resumed.json));
    assert.equal(resumed.json.entry, 'resumed');
    assert.equal(resumed.json.run, 2);
    assert.deepEqual(resumed.json.adopted, [{ url: SHOP, from: SHOP_HEAD, to: OUTSIDE, preserved: { head: SHOP_FIX, checkout: '/work/shop', cycle: 1, at: at(5.2) }, dependents: [CART] }]);
  });

  test('MEI-330: host access lost during an active repair cycle that closes stopped reports both the stopped decline and the host-access need', (t) => {
    const run = takenUp(t);
    observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'repair', findings: [finding] }, cart]);
    assert.equal(monitor('reserve-cycle', run, { now: at(9.2), args: ['--reason', 'F1', '--url', SHOP] }).code, 0);
    observe(run, 9.4, [{ url: SHOP, verdict: 'unavailable', reason: 'HTTP 401', need: 'a signed-in gh session', restore: 'run gh auth login' }, cart]);
    assert.equal(monitor('close-cycle', run, { now: at(9.6), args: ['--outcome', 'stopped', '--reason', 'ambiguous conflict in cart.js'] }).code, 0);
    const shop = member(monitor('handoff', run, { now: at(9.8) }).json, SHOP);
    assert.equal(shop.outcome, 'blocked');
    assert.match(shop.next.blocker, /repair cycle 2 stopped: ambiguous conflict in cart\.js/);
    assert.match(shop.next.blocker, /HTTP 401: needs a signed-in gh session/);
    assert.doesNotMatch(shop.next.blocker, /unavailable: repair cycle 2 stopped/);
    assert.match(shop.next.remedy, /run gh auth login/);
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
  });

  test('AC5 (F34): resuming skips an already-declined unverifiable PR and omits merged siblings from adopted dependents', (t) => {
    const run = pausedByOutsidePush(t, linked);
    monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE, [CART]: CART_HEAD }), args: ['--origin', 'explicit'] });
    observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'pending' }, { url: CART, head: CART_HEAD, state: 'merged', verdict: 'stopped' }], 's2');
    const resumed = monitor('start', run, { now: at(25), session: 's3', input: request({ [SHOP]: OUTSIDE, [CART]: CART_HEAD }), args: ['--origin', 'explicit'] });
    assert.equal(resumed.json.entry, 'resumed');
    assert.deepEqual(resumed.json.adopted, [{ url: SHOP, from: SHOP_HEAD, to: OUTSIDE, preserved: { head: SHOP_FIX, checkout: '/work/shop', cycle: 1, at: at(5.2) }, dependents: [] }]);

    // Declining SHOP as unverifiable (with another watching sibling) means a later resume does not re-list it under adopted.
    const ind = takenUp(t);
    decline(ind, 8.5, ['--reason', unreadable, '--unverifiable']);
    const afterDecline = monitor('start', ind, { now: at(25), session: 's2', input: request({ [SHOP]: OUTSIDE, [CART]: CART_HEAD }), args: ['--origin', 'explicit'] });
    assert.equal(afterDecline.json.entry, 'resumed');
    assert.equal(afterDecline.json.adopted, undefined);
  });

  test('a decline with only a reason, then a clean observation, is handed off with the decline as its blocker', (t) => {
    const run = takenUp(t);
    decline(run, 8.5, ['--reason', 'git fetch origin failed: timed out', '--unverifiable']);
    observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, cart]);
    const shop = member(monitor('handoff', run, { now: at(9.5) }).json, SHOP);
    assert.equal(shop.next.blocker, 'git fetch origin failed: timed out');
  });

  test('an inspect failure declined without a need still names a remedy, and the flow passes need and restore only when printed', (t) => {
    const run = takenUp(t);
    decline(run, 8.5, ['--reason', 'git fetch origin failed: timed out', '--unverifiable']);
    observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'pending' }, cart]);
    const shop = member(monitor('handoff', run, { now: at(9.5) }).json, SHOP);
    assert.doesNotMatch(shop.next.blocker, /needs/);
    assert.ok(shop.next.remedy && shop.next.remedy !== 'null', JSON.stringify(shop.next));
  });

  test('a head declined for a cause outside the change is still verified once it is observed clean', (t) => {
    const run = takenUp(t);
    observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'repair', findings: [finding] }, cart]);
    decline(run, 9.5, ['--reason', 'external: flaky runner']);
    const clean = observe(run, 10, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, cart]);
    assert.equal(member(clean, SHOP).status, 'watching');
    assert.deepEqual(clean.next, { action: 'verify', urls: [SHOP], waitSeconds: 0 });
  });

  test('a head declined as unverifiable stays blocked until it moves, and the moved head is verified', (t) => {
    const run = takenUp(t);
    const declined = decline(run, 8.5, ['--reason', unreadable, '--unverifiable']);
    assert.equal(member(declined, SHOP).declined.holdsVerification, true);
    for (const [minute, verdict] of [[9, 'clean'], [9.5, 'pending'], [10, 'clean']]) {
      const later = observe(run, minute, [{ url: SHOP, head: OUTSIDE, verdict }, cart]);
      assert.equal(member(later, SHOP).status, 'blocked', `${verdict} at minute ${minute}`);
      assert.notEqual(later.next.action, 'verify');
    }
    const moved = observe(run, 10.5, [{ url: SHOP, head: AGAIN, verdict: 'stopped', reason: 'head moved' }, cart]);
    assert.equal(member(moved, SHOP).status, 'paused');
    const takenAgain = monitor('start', run, { now: at(11), input: request({ [SHOP]: AGAIN }), args: ['--origin', 'explicit'] });
    assert.equal(member(takenAgain.json, SHOP).declined, null, 'the decline belonged to the former head');
    const clean = observe(run, 11.5, [{ url: SHOP, head: AGAIN, verdict: 'clean' }, cart]);
    assert.deepEqual(clean.next, { action: 'verify', urls: [SHOP], waitSeconds: 0 });
  });
});

describe('MEI-317 recovery shares the run with active siblings, and a new run needs a fresh request (AC9, AC10)', () => {
  test('AC9: while an independent sibling is still watched, recovery joins the run: the same budget and deadline, one writer', (t) => {
    const run = pausedByOutsidePush(t, independent);
    const status = monitor('status', run, { now: at(5.3) }).json;
    assert.equal(member(status, CART).status, 'watching', 'the independent sibling goes on');

    const second = monitor('start', run, { now: at(6), session: 's2', input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(second.json.role, 'observer', 'the live writer keeps the run');
    assert.equal(member(second.json, SHOP).status, 'paused', 'an observer adopts nothing');

    const resumed = monitor('start', run, { now: at(9), session: 's2', input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(resumed.json.role, 'writer');
    assert.equal(resumed.json.entry, 'resumed');
    assert.equal(resumed.json.run, 1);
    assert.equal(resumed.json.deadline, at(30));
    assert.deepEqual(resumed.json.cycles, { used: 1, limit: 3 });
    assert.deepEqual(resumed.json.adopted.map((entry) => [entry.url, entry.to]), [[SHOP, OUTSIDE]]);
    assert.equal(member(resumed.json, SHOP).status, 'watching');
    assert.ok(member(resumed.json, SHOP).pendingVerification);
    assert.equal(member(resumed.json, CART).pendingVerification ?? null, null, 'the independent sibling keeps its verification');
  });

  test('AC10: once the run has ended only a fresh explicit request opens a new bounded run, and earlier runs stay on record', (t) => {
    const run = pausedByOutsidePush(t);
    monitor('handoff', run, { now: at(5.5) });
    const auto = monitor('start', run, { now: at(7), session: 's2', input: { ...single, members: [{ ...shopMember, verified: OUTSIDE }] }, args: ['--origin', 'handoff'] });
    assert.equal(auto.json.entry, 'ended', 'an automatic retry grants no budget');
    const fresh = monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(fresh.json.entry, 'fresh');
    assert.equal(fresh.json.run, 2);
    assert.equal(fresh.json.deadline, at(38));
    assert.ok(existsSync(join(run, 'repair-pr', 'run-1.json')), 'the earlier run is kept');
    assert.equal(JSON.parse(readFileSync(join(run, 'repair-pr', 'run-2.json'), 'utf8')).previous, 1);
  });
});

describe('MEI-317 lost or untrusted state is rebuilt only on an explicit request (AC8, AC11, AC12, AC14)', () => {
  function untrusted(t, { recent = false } = {}) {
    const run = tempDir(t, 'katana-run-');
    mkdirSync(join(run, 'repair-pr'), { recursive: true });
    const path = join(run, 'repair-pr', 'run-1.json');
    writeFileSync(path, '{"format": "katana-repair-run/1", "cycles": {"used": 7');
    if (!recent) {
      const hourAgo = new Date(Date.now() - 60 * 60_000);
      utimesSync(path, hourAgo, hourAgo);
    }
    return run;
  }

  test('AC8, AC14: a handoff never resets an untrusted run; it names the record and the command that starts a fresh one', (t) => {
    const run = untrusted(t);
    const handed = monitor('start', run, { now: at(1), input: single, args: ['--origin', 'handoff'] });
    assert.equal(handed.code, 1);
    assert.equal(handed.json.status, 'untrusted');
    assert.deepEqual(handed.json.commands, [`/repair-pr ${SHOP}`]);
    assert.equal(readFileSync(join(run, 'repair-pr', 'run-1.json'), 'utf8').length > 0, true, 'the record is left as it is');
  });

  test('AC8, AC12: an explicit request reports the earlier run incomplete with what is missing, then rebuilds evidence from the live head', (t) => {
    const run = untrusted(t);
    const fresh = monitor('start', run, { now: at(1), input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(fresh.code, 0, JSON.stringify(fresh.json));
    assert.equal(fresh.json.run, 2);
    assert.equal(fresh.json.prior.run, 1);
    assert.equal(fresh.json.prior.status, 'incomplete');
    assert.ok(fresh.json.prior.missing.length > 0);
    assert.deepEqual(fresh.json.cycles, { used: 0, limit: 3 });
    assert.match(member(fresh.json, SHOP).pendingVerification.reason, /cannot be trusted/);
    const report = monitor('handoff', run, { now: at(1.5), session: fresh.json.session }).json;
    assert.equal(report.prior.status, 'incomplete');
  });

  test('AC12: an untrusted record written moments ago may still have a writer, so nothing starts', (t) => {
    const run = untrusted(t, { recent: true });
    const busy = monitor('start', run, { input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(busy.code, 1);
    assert.equal(busy.json.status, 'busy');
    assert.deepEqual(busy.json.commands, [`/repair-pr ${SHOP}`]);
  });

  test('AC12: with no earlier run here, the live head is verified before success is claimed', (t) => {
    const run = tempDir(t, 'katana-run-');
    const fresh = monitor('start', run, { now: at(1), input: request({ [SHOP]: SHOP_HEAD }), args: ['--origin', 'explicit'] });
    assert.match(member(fresh.json, SHOP).pendingVerification.reason, /no earlier run/);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'clean' }], fresh.json.session);
    const later = observe(run, 4.5, [{ url: SHOP, head: SHOP_HEAD, verdict: 'clean' }], fresh.json.session);
    assert.equal(member(later, SHOP).status, 'watching');
    assert.equal(later.next.action, 'verify');
  });

  test('an explicit request after a run that verified the same head carries that verification over', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'clean' }]);
    observe(run, 4.5, [{ url: SHOP, head: SHOP_HEAD, verdict: 'clean' }]);
    monitor('handoff', run, { now: at(5) });
    const fresh = monitor('start', run, { now: at(60), session: 's2', input: request({ [SHOP]: SHOP_HEAD }), args: ['--origin', 'explicit'] });
    const shop = member(fresh.json, SHOP);
    assert.equal(shop.pendingVerification, null);
    assert.equal(shop.verified, SHOP_HEAD);
    const record = JSON.parse(readFileSync(join(run, 'repair-pr', 'run-2.json'), 'utf8'));
    assert.deepEqual(record.members[0].evidence, ['verification-0.md'], 'the evidence for that head still counts');
  });
});

// ---------------------------------------------------------------------------------------------------------
// Review regressions: what each write settles, carried state and adoption edges
// ---------------------------------------------------------------------------------------------------------

/** A run whose cycle-1 push landed and was reconciled, leaving its description refresh owed (session s2). */
function refreshOwed(t) {
  const run = inFlight(t);
  monitor('start', run, { now: at(20), session: 's2', input: single, args: ['--origin', 'handoff'] });
  observe(run, 20.2, [{ url: SHOP, head: SHOP_FIX, verdict: 'pending' }], 's2');
  assert.equal(monitor('close-cycle', run, { now: at(20.3), session: 's2', args: ['--outcome', 'pushed', '--reason', 'landed'] }).code, 0);
  return run;
}

const pushes = (json) => json.intendedWrites.filter((write) => write.kind !== 'refresh');

describe('a recorded outcome settles the write it belongs to', () => {
  test('a failed push of a later cycle is recorded on that push, not on an earlier refresh still in flight', (t) => {
    const run = refreshOwed(t);
    observe(run, 20.5, [{ url: SHOP, head: SHOP_FIX, verdict: 'pending' }], 's2');
    assert.equal(monitor('check-write', run, { now: at(20.6), session: 's2', args: ['--url', SHOP, '--head', SHOP_FIX] }).json.write.kind, 'refresh');
    observe(run, 21, [{ url: SHOP, head: SHOP_FIX, verdict: 'repair', findings: [finding] }], 's2');
    assert.equal(monitor('reserve-cycle', run, { now: at(21.5), session: 's2', args: ['--reason', 'F1', '--url', SHOP] }).code, 0);
    observe(run, 22, [{ url: SHOP, head: SHOP_FIX, verdict: 'repair', findings: [finding] }], 's2');
    assert.equal(monitor('check-write', run, { now: at(22.1), session: 's2', args: ['--url', SHOP, '--head', AGAIN] }).code, 0);
    const failed = monitor('record-write', run, { now: at(22.5), session: 's2', args: ['--url', SHOP, '--outcome', 'failed', '--head', AGAIN, '--reason', 'push rejected'] });
    assert.equal(failed.code, 0, JSON.stringify(failed.json));
    assert.equal(pushes(failed.json).find((write) => write.cycle === 2).state, 'failed');
    assert.equal(failed.json.intendedWrites.find((write) => write.kind === 'refresh').state, 'in-flight');
    assert.equal(member(failed.json, SHOP).localRepair.head, AGAIN, 'the repair kept local is on record');
  });

  test('recording withheld after check-write refused for the PR\'s own unsettled push leaves that push for the host to settle', (t) => {
    const run = inFlight(t);
    const refused = monitor('check-write', run, { now: at(4.3), args: ['--url', SHOP, '--head', SHOP_FIX] });
    assert.equal(refused.json.status, 'withheld');
    const recorded = monitor('record-write', run, { now: at(4.4), args: ['--url', SHOP, '--outcome', 'withheld', '--head', SHOP_FIX, '--reason', refused.json.reason] });
    assert.equal(recorded.code, 0, JSON.stringify(recorded.json));
    assert.equal(recorded.json.intendedWrites[0].state, 'in-flight');
    const landed = observe(run, 5, [{ url: SHOP, head: SHOP_FIX, verdict: 'pending' }]);
    assert.deepEqual(landed.reconciled, [{ url: SHOP, cycle: 1, outcome: 'landed', head: SHOP_FIX }]);
    const shop = member(landed, SHOP);
    assert.equal(shop.status, 'watching', 'its own push is no outside change');
    assert.equal(shop.localRepair, null);
  });

  test('an outcome for a refresh that is not in flight never rewrites a push already settled', (t) => {
    const run = refreshOwed(t);
    const withheld = monitor('record-write', run, { now: at(20.4), session: 's2', args: ['--url', SHOP, '--outcome', 'withheld', '--reason', 'refresh withheld: stale observation'] });
    assert.equal(withheld.code, 0, JSON.stringify(withheld.json));
    assert.equal(pushes(withheld.json)[0].state, 'pushed');
    assert.equal(member(withheld.json, SHOP).localRepair, null);
    assert.equal(member(withheld.json, SHOP).refresh.failed, null, 'a withheld refresh is cleared again after a fresh observation');
    const failed = monitor('record-write', run, { now: at(20.45), session: 's2', args: ['--url', SHOP, '--outcome', 'failed', '--reason', 'nothing was cleared'] });
    assert.equal(failed.code, 1);
    assert.equal(failed.json.status, 'malformed');
    assert.equal(pushes(monitor('status', run, { now: at(20.5) }).json)[0].state, 'pushed');
  });
});

describe('a fresh run carries over the earlier run\'s unfinished work', () => {
  test('a push found not landed leaves its commit on record as the repair kept local', (t) => {
    const run = inFlight(t);
    const fresh = monitor('start', run, { now: at(40), session: 's2', input: request({ [SHOP]: SHOP_HEAD }), args: ['--origin', 'explicit'] });
    assert.deepEqual(member(fresh.json, SHOP).localRepair, { head: SHOP_FIX, checkout: '/work/shop', cycle: 1, at: at(4.1) });
    const report = monitor('handoff', run, { now: at(41), session: 's2' }).json;
    assert.ok(member(report, SHOP).risks.some((risk) => risk.includes(SHOP_FIX)), 'the handoff names it');
  });

  test('a repair kept local at an unchanged head stays on record', (t) => {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    monitor('record-write', run, { now: at(4), args: ['--url', SHOP, '--outcome', 'withheld', '--head', SHOP_FIX, '--reason', 'gate: lint fails'] });
    assert.equal(monitor('close-cycle', run, { now: at(4.2), args: ['--outcome', 'kept-local', '--reason', 'gate failed'] }).code, 0);
    monitor('handoff', run, { now: at(5) });
    const fresh = monitor('start', run, { now: at(40), session: 's2', input: request({ [SHOP]: SHOP_HEAD }), args: ['--origin', 'explicit'] });
    assert.deepEqual(member(fresh.json, SHOP).localRepair, { head: SHOP_FIX, checkout: '/work/shop', cycle: 1, at: at(4) });
  });

  test('a fresh run lists the head it takes up under adopted, with the repair set aside and its dependents', (t) => {
    const run = pausedByOutsidePush(t, linked);
    monitor('handoff', run, { now: at(5.5) });
    const fresh = monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE, [CART]: CART_HEAD }), args: ['--origin', 'explicit'] });
    assert.deepEqual(fresh.json.adopted, [{ url: SHOP, from: SHOP_HEAD, to: OUTSIDE, preserved: { head: SHOP_FIX, checkout: '/work/shop', cycle: 1, at: at(5.2) }, dependents: [CART] }]);
  });

  test('the handoff names where an aligned checkout keeps the repair set aside', (t) => {
    const run = pausedByOutsidePush(t);
    monitor('handoff', run, { now: at(5.5) });
    monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    const report = monitor('handoff', run, { now: at(9), session: 's2' }).json;
    assert.ok(member(report, SHOP).risks.some((risk) => risk.includes(`refs/katana/preserved/feat-latency/${SHOP_FIX.slice(0, 12)}`)));
  });
});

describe('verifying and adopting heads keep the run safe', () => {
  test('the writer keeps the run through a long verification of a taken-up head', (t) => {
    const run = pausedByOutsidePush(t);
    monitor('handoff', run, { now: at(5.5) });
    monitor('start', run, { now: at(8), session: 's2', input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(observe(run, 9, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }], 's2').next.action, 'verify');
    const passed = monitor('record-verification', run, { now: at(12.4), session: 's2', args: ['--url', SHOP, '--head', OUTSIDE, '--outcome', 'pass', '--reason', 'verified'] });
    assert.equal(passed.code, 0, JSON.stringify(passed.json));
    assert.equal(member(passed.json, SHOP).pendingVerification, null);
  });

  /** A linked run whose cycle 1 repairs the cart while the shop is taken up at OUTSIDE at minute 4. */
  function siblingTakenUpDuringCycle(t, { clearBefore = false } = {}) {
    const run = started(t, linked);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'clean' }, { url: CART, head: CART_HEAD, verdict: 'repair', findings: [finding] }]);
    assert.equal(monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', CART] }).code, 0);
    if (clearBefore) {
      observe(run, 3.2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'clean' }, { url: CART, head: CART_HEAD, verdict: 'repair', findings: [finding] }]);
      assert.equal(monitor('check-write', run, { now: at(3.3), args: ['--url', CART, '--head', CART_FIX] }).code, 0);
    }
    const taken = monitor('start', run, { now: at(4), input: request({ [SHOP]: OUTSIDE, [CART]: CART_HEAD }), args: ['--origin', 'explicit'] });
    assert.deepEqual(taken.json.adopted.map((entry) => entry.dependents), [[CART]]);
    return run;
  }

  test('a dependent owing verification with a sibling taken up during its cycle is not pushed; the next cycle\'s gate verifies it with that head', (t) => {
    const run = siblingTakenUpDuringCycle(t);
    observe(run, 5, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, { url: CART, head: CART_HEAD, verdict: 'repair', findings: [finding] }]);
    const refused = monitor('check-write', run, { now: at(5.1), args: ['--url', CART, '--head', CART_FIX] });
    assert.equal(refused.code, 1, 'its gate may have verified it with the sibling\'s former head');
    assert.equal(refused.json.status, 'withheld');
    assert.match(refused.json.reason, /owes a verification/);
    assert.equal(pushes(refused.json).find((write) => write.url === CART).state, 'intended', 'nothing was cleared');
    monitor('record-write', run, { now: at(5.2), args: ['--url', CART, '--outcome', 'withheld', '--head', CART_FIX, '--reason', refused.json.reason] });
    assert.equal(monitor('close-cycle', run, { now: at(5.3), args: ['--outcome', 'kept-local', '--reason', 'owes a verification'] }).code, 0);

    const again = observe(run, 6, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, { url: CART, head: CART_HEAD, verdict: 'repair', findings: [finding] }]);
    assert.ok(member(again, CART).pendingVerification, 'still owed');
    assert.equal(monitor('reserve-cycle', run, { now: at(6.5), args: ['--reason', 'F1', '--url', CART] }).code, 0);
    observe(run, 7, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, { url: CART, head: CART_HEAD, verdict: 'repair', findings: [finding] }]);
    const cleared = monitor('check-write', run, { now: at(7.1), args: ['--url', CART, '--head', AGAIN] });
    assert.equal(cleared.code, 0, JSON.stringify(cleared.json));
    const pushed = monitor('record-write', run, { now: at(7.3), args: ['--url', CART, '--outcome', 'pushed', '--head', AGAIN] });
    assert.equal(member(pushed.json, CART).pendingVerification, null, 'a cycle reserved after the take-up verified it with the sibling\'s new head');
  });

  test('a push cleared before a sibling was taken up keeps the owed verification when observation finds it landed', (t) => {
    const run = siblingTakenUpDuringCycle(t, { clearBefore: true });
    const landed = observe(run, 5, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, { url: CART, head: CART_FIX, verdict: 'pending' }]);
    assert.deepEqual(landed.reconciled.map((entry) => entry.outcome), ['landed']);
    assert.ok(member(landed, CART).pendingVerification, 'its gate ran before the sibling was taken up');
    monitor('close-cycle', run, { now: at(5.4), args: ['--outcome', 'pushed', '--reason', 'pushed'] });
    const both = observe(run, 6, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, { url: CART, head: CART_FIX, verdict: 'clean' }]);
    assert.deepEqual(both.next, { action: 'verify', urls: [SHOP, CART], waitSeconds: 0 });
  });

  test('a push recorded after a sibling was taken up keeps the owed verification', (t) => {
    const run = siblingTakenUpDuringCycle(t, { clearBefore: true });
    const pushed = monitor('record-write', run, { now: at(5.3), args: ['--url', CART, '--outcome', 'pushed', '--head', CART_FIX] });
    assert.equal(pushed.code, 0, JSON.stringify(pushed.json));
    assert.ok(member(pushed.json, CART).pendingVerification);
  });

  test('a fresh run keeps the verification a landed dependent owed with a sibling taken up during its cycle', (t) => {
    const run = siblingTakenUpDuringCycle(t, { clearBefore: true });
    assert.equal(monitor('status', run, { now: at(31) }).json.status, 'ended');
    const fresh = monitor('start', run, { now: at(40), session: 's2', input: request({ [SHOP]: OUTSIDE, [CART]: CART_FIX }), args: ['--origin', 'explicit'] });
    assert.deepEqual(fresh.json.reconciled, [{ url: CART, run: 1, cycle: 1, outcome: 'landed', head: CART_FIX }]);
    assert.ok(member(fresh.json, CART).pendingVerification, 'the landed push was verified with the sibling\'s former head');
    const both = observe(run, 41, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }, { url: CART, head: CART_FIX, verdict: 'clean' }], 's2');
    assert.deepEqual(both.next, { action: 'verify', urls: [SHOP, CART], waitSeconds: 0 });
  });

  const BILLING = 'https://github.com/acme/shop/pull/1';
  const BILLING_HEAD = '1'.repeat(40);
  const BILLING_MOVED = '2'.repeat(40);
  const billingMember = { repo: 'acme/shop', url: BILLING, checkout: '/work/billing', base: 'main', branch: 'feat-billing', verified: BILLING_HEAD, evidence: [], restsOn: [] };
  // An independent fourth PR keeps the run going while the other three are paused.
  const WEB = 'https://github.com/acme/web/pull/7';
  const WEB_HEAD = '3'.repeat(40);
  const restingOnBoth = {
    ...single,
    members: [
      billingMember, { ...shopMember, restsOn: [] },
      { ...cartMember, restsOn: [{ url: BILLING, revision: BILLING_HEAD }, { url: SHOP, revision: SHOP_HEAD }] },
      { repo: 'acme/web', url: WEB, verified: WEB_HEAD, evidence: [], restsOn: [] },
    ],
  };

  for (const order of [[SHOP, BILLING], [BILLING, SHOP]]) {
    test(`a dependent stays paused while another sibling it rests on is still moved (${order.map((url) => url.split('/').pop()).join(' moved first, then ')})`, (t) => {
      const run = started(t, restingOnBoth);
      const moved = { [SHOP]: OUTSIDE, [BILLING]: BILLING_MOVED };
      observe(run, 2, [...order.map((url) => ({ url, head: moved[url], verdict: 'clean' })), { url: CART, head: CART_HEAD, verdict: 'clean' }, { url: WEB, head: WEB_HEAD, verdict: 'clean' }]);
      const taken = monitor('start', run, { now: at(3), input: { item: 'SHOP-9', members: [{ ...billingMember, verified: BILLING_MOVED }] }, args: ['--origin', 'explicit'] });
      assert.deepEqual(taken.json.adopted.map((entry) => entry.url), [BILLING]);
      const cart = member(taken.json, CART);
      assert.equal(cart.status, 'paused', 'the other sibling it rests on is still moved');
      assert.match(cart.reason, new RegExp(`rests on ${SHOP.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')} at`));
      assert.equal(monitor('reserve-cycle', run, { now: at(3.5), args: ['--reason', 'F1', '--url', CART] }).json.status, 'not-repairable');
    });
  }

  /** Cycle 1 keeps SHOP_FIX local; cycle 2 clears a push of AGAIN, built on it, and never records it. */
  function newerPushOnKeptRepair(t) {
    const run = started(t);
    observe(run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    monitor('reserve-cycle', run, { now: at(3), args: ['--reason', 'F1', '--url', SHOP] });
    monitor('record-write', run, { now: at(3.5), args: ['--url', SHOP, '--outcome', 'withheld', '--head', SHOP_FIX, '--reason', 'gate: lint fails'] });
    assert.equal(monitor('close-cycle', run, { now: at(3.6), args: ['--outcome', 'kept-local', '--reason', 'gate failed'] }).code, 0);
    observe(run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    assert.equal(monitor('reserve-cycle', run, { now: at(4.5), args: ['--reason', 'F1', '--url', SHOP] }).code, 0);
    observe(run, 5, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    assert.equal(monitor('check-write', run, { now: at(5.1), args: ['--url', SHOP, '--head', AGAIN] }).code, 0);
    return run;
  }
  const keptLocal = (risks, head) => risks.some((risk) => risk.includes(head) && /kept local/.test(risk));

  test('a push found not landed names its newer commit as the repair, not the older kept-local one it builds on', (t) => {
    const run = newerPushOnKeptRepair(t);
    const settled = observe(run, 6, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', findings: [finding] }]);
    assert.deepEqual(settled.reconciled.map((entry) => entry.outcome), ['not-landed']);
    assert.equal(member(settled, SHOP).localRepair.head, AGAIN);
    const risks = member(monitor('handoff', run, { now: at(6.5) }).json, SHOP).risks;
    assert.ok(keptLocal(risks, AGAIN) && !keptLocal(risks, SHOP_FIX), JSON.stringify(risks));
  });

  test('a fresh run carries the newer not-landed push over the older kept-local repair', (t) => {
    const run = newerPushOnKeptRepair(t);
    assert.equal(monitor('status', run, { now: at(31) }).json.status, 'ended');
    const fresh = monitor('start', run, { now: at(40), session: 's2', input: request({ [SHOP]: SHOP_HEAD }), args: ['--origin', 'explicit'] });
    assert.equal(member(fresh.json, SHOP).localRepair.head, AGAIN);
    const risks = member(monitor('handoff', run, { now: at(41), session: 's2' }).json, SHOP).risks;
    assert.ok(keptLocal(risks, AGAIN) && !keptLocal(risks, SHOP_FIX), JSON.stringify(risks));
  });

  test('taking up a head sets aside the newer unsettled push, not the older kept-local repair', (t) => {
    const run = newerPushOnKeptRepair(t);
    observe(run, 6, [{ url: SHOP, head: OUTSIDE, verdict: 'stopped', reason: 'head moved' }]);
    const taken = monitor('start', run, { now: at(7), input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(taken.json.adopted[0].preserved.head, AGAIN);
    assert.equal(member(taken.json, SHOP).preserved.head, AGAIN);
  });

  test('a fresh run that takes up a head sets aside the newer unsettled push', (t) => {
    const run = newerPushOnKeptRepair(t);
    assert.equal(monitor('status', run, { now: at(31) }).json.status, 'ended');
    const fresh = monitor('start', run, { now: at(40), session: 's2', input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(fresh.json.adopted[0].preserved.head, AGAIN);
  });

  test('the handoff of an interrupted cycle names the newer unsettled push, not the older kept-local repair, as the run\'s repair', (t) => {
    const run = newerPushOnKeptRepair(t);
    const risks = member(monitor('handoff', run, { now: at(5.5) }).json, SHOP).risks;
    assert.ok(risks.some((risk) => risk.includes(AGAIN)), JSON.stringify(risks));
    assert.ok(!keptLocal(risks, SHOP_FIX), JSON.stringify(risks));
  });

  test('taking up a head settles the run\'s earlier unsettled push, so observation stops reporting it', (t) => {
    const run = inFlight(t);
    const moved = observe(run, 5, [{ url: SHOP, head: OUTSIDE, verdict: 'stopped', reason: 'head moved' }]);
    assert.deepEqual(moved.reconciled.map((entry) => entry.outcome), ['unexplained']);
    const taken = monitor('start', run, { now: at(6), input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(member(taken.json, SHOP).preserved.head, SHOP_FIX, 'its commit is set aside, not replayed');
    for (const minute of [7, 8]) assert.equal(observe(run, minute, [{ url: SHOP, head: OUTSIDE, verdict: 'clean' }]).reconciled, undefined);
    const report = monitor('handoff', run, { now: at(8.5) }).json;
    assert.ok(!member(report, SHOP).risks.some((risk) => /reconcile with the host/.test(risk)), JSON.stringify(member(report, SHOP).risks));
  });

  test('a taken-up head may hold the superseded push, so the handoff does not call that push set aside', (t) => {
    const run = inFlight(t);
    observe(run, 5, [{ url: SHOP, head: OUTSIDE, verdict: 'stopped', reason: 'head moved' }]);
    const taken = monitor('start', run, { now: at(6), input: request({ [SHOP]: OUTSIDE }), args: ['--origin', 'explicit'] });
    assert.equal(member(taken.json, SHOP).preserved.unsettled, true, 'its outcome was never known');
    const risks = member(monitor('handoff', run, { now: at(6.5) }).json, SHOP).risks.filter((risk) => risk.includes(SHOP_FIX));
    assert.equal(risks.length, 1, JSON.stringify(risks));
    assert.match(risks[0], /no known outcome/);
    assert.match(risks[0], new RegExp(`unless ${OUTSIDE} holds it`));
  });
});

// ---------------------------------------------------------------------------------------------------------
// The checkout: what changed, and a safe place to continue (R25, R26)
// ---------------------------------------------------------------------------------------------------------

const run = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const IDENTITY = ['-c', 'user.name=Katana', '-c', 'user.email=katana@example.test'];

function commit(cwd, file, content, message, who = IDENTITY) {
  writeFileSync(join(cwd, file), content);
  run(cwd, 'add', file);
  execFileSync('git', ['-C', cwd, ...who, 'commit', '-q', '-m', message]);
  return run(cwd, 'rev-parse', 'HEAD');
}

let recoverTemplate = null;
after(() => {
  if (recoverTemplate) rmSync(recoverTemplate.root, { recursive: true, force: true });
});

/** An origin with a verified feature branch, our checkout of it and a contributor's clone. */
function repos(t) {
  if (!recoverTemplate) {
    const tRoot = mkdtempSync(join(tmpdir(), 'katana-recover-tpl-'));
    const tOrigin = join(tRoot, 'origin.git');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', tOrigin]);
    const seed = join(tRoot, 'seed');
    execFileSync('git', ['clone', '-q', tOrigin, seed]);
    commit(seed, 'cart.js', 'total\n', 'base');
    run(seed, 'push', '-q', 'origin', 'HEAD:main');
    run(seed, 'switch', '-q', '-c', 'feat-latency');
    const verified = commit(seed, 'cart.js', 'total\nround\n', 'feat: round totals');
    run(seed, 'push', '-q', 'origin', 'feat-latency');
    const tOurs = join(tRoot, 'ours');
    execFileSync('git', ['clone', '-q', '-b', 'feat-latency', tOrigin, tOurs]);
    const tTheirs = join(tRoot, 'theirs');
    execFileSync('git', ['clone', '-q', '-b', 'feat-latency', tOrigin, tTheirs]);
    recoverTemplate = { root: tRoot, origin: tOrigin, ours: tOurs, theirs: tTheirs, verified };
  }
  const root = tempDir(t, 'katana-recover-git-');
  const origin = join(root, 'origin.git');
  const ours = join(root, 'ours');
  const theirs = join(root, 'theirs');
  cpSync(recoverTemplate.origin, origin, { recursive: true });
  cpSync(recoverTemplate.ours, ours, { recursive: true });
  cpSync(recoverTemplate.theirs, theirs, { recursive: true });
  for (const work of [ours, theirs]) {
    const cfg = join(work, '.git', 'config');
    writeFileSync(cfg, readFileSync(cfg, 'utf8').replaceAll(recoverTemplate.origin, origin));
  }
  return { root, origin, ours, theirs, verified: recoverTemplate.verified };
}

const CONTRIBUTOR = ['-c', 'user.name=Dana Contributor', '-c', 'user.email=dana@example.test'];
const recover = (...args) => script('recover.mjs', args);

describe('MEI-317 recover.mjs reads what changed and aligns a checkout only when nothing is lost (AC4, AC5, AC11)', () => {
  test('AC4, AC5: inspect lists the contributor\'s commits since the verified head and the checkout\'s own unpushed repair', (t) => {
    const { ours, theirs, verified } = repos(t);
    const local = commit(ours, 'cart.js', 'total\nround\ntax\n', 'fix: tax after rounding');
    const pushed = commit(theirs, 'notes.md', 'why\n', 'docs: explain rounding', CONTRIBUTOR);
    run(theirs, 'push', '-q', 'origin', 'feat-latency');

    const seen = recover('inspect', '--checkout', ours, '--branch', 'feat-latency', '--base', 'main', '--from', verified, '--to', pushed);
    assert.equal(seen.code, 0, seen.stderr || JSON.stringify(seen.json));
    assert.equal(seen.json.ancestry, 'descendant');
    assert.deepEqual(seen.json.commits, [{ sha: pushed, author: 'Dana Contributor', subject: 'docs: explain rounding' }]);
    assert.deepEqual(seen.json.files, ['notes.md']);
    assert.equal(seen.json.checkout.clean, true);
    assert.equal(seen.json.checkout.head, local);
    assert.equal(seen.json.checkout.relation, 'diverged');
    assert.deepEqual(seen.json.checkout.extra, [local]);
    assert.equal(run(ours, 'rev-parse', 'HEAD'), local, 'inspecting moves nothing');
  });

  test('AC5: align keeps the run\'s own repair under a preserved ref and moves the checkout to the contributor\'s head', (t) => {
    const { ours, theirs, verified } = repos(t);
    const local = commit(ours, 'cart.js', 'total\nround\ntax\n', 'fix: tax after rounding');
    const pushed = commit(theirs, 'notes.md', 'why\n', 'docs: explain rounding', CONTRIBUTOR);
    run(theirs, 'push', '-q', 'origin', 'feat-latency');
    recover('inspect', '--checkout', ours, '--branch', 'feat-latency', '--base', 'main', '--from', verified, '--to', pushed);

    const aligned = recover('align', '--checkout', ours, '--branch', 'feat-latency', '--to', pushed, '--from', verified, '--local', local);
    assert.equal(aligned.code, 0, aligned.stderr || JSON.stringify(aligned.json));
    assert.equal(aligned.json.status, 'aligned');
    assert.equal(aligned.json.preserved.head, local);
    assert.match(aligned.json.preserved.ref, /^refs\/katana\/preserved\/feat-latency\//);
    assert.equal(run(ours, 'rev-parse', aligned.json.preserved.ref), local, 'the saved repair is still reachable');
    assert.equal(run(ours, 'rev-parse', 'HEAD'), pushed, 'the checkout continues from the contributor\'s head');
    assert.equal(run(ours, 'symbolic-ref', '--short', 'HEAD'), 'feat-latency');
  });

  test('a checkout behind the new head fast-forwards; one already there is left as it is', (t) => {
    const { ours, theirs, verified } = repos(t);
    const pushed = commit(theirs, 'notes.md', 'why\n', 'docs: explain rounding', CONTRIBUTOR);
    run(theirs, 'push', '-q', 'origin', 'feat-latency');
    recover('inspect', '--checkout', ours, '--branch', 'feat-latency', '--base', 'main', '--from', verified, '--to', pushed);
    const forward = recover('align', '--checkout', ours, '--branch', 'feat-latency', '--to', pushed);
    assert.equal(forward.json.status, 'fast-forwarded', JSON.stringify(forward.json));
    assert.equal(run(ours, 'rev-parse', 'HEAD'), pushed);
    assert.equal(recover('align', '--checkout', ours, '--branch', 'feat-latency', '--to', pushed).json.status, 'at-head');
  });

  test('AC11: someone else\'s unpushed work, local changes or rewritten history leave the checkout untouched', (t) => {
    const { ours, theirs, verified } = repos(t);
    const mine = commit(ours, 'cart.js', 'total\nround\nmine\n', 'wip: not the run\'s repair');
    const pushed = commit(theirs, 'notes.md', 'why\n', 'docs: explain rounding', CONTRIBUTOR);
    run(theirs, 'push', '-q', 'origin', 'feat-latency');
    recover('inspect', '--checkout', ours, '--branch', 'feat-latency', '--base', 'main', '--from', verified, '--to', pushed);

    const unpushed = recover('align', '--checkout', ours, '--branch', 'feat-latency', '--to', pushed, '--from', verified, '--local', 'f'.repeat(40));
    assert.equal(unpushed.code, 1);
    assert.equal(unpushed.json.status, 'unpushed');
    assert.deepEqual(unpushed.json.extra, [mine]);
    assert.equal(run(ours, 'rev-parse', 'HEAD'), mine);

    writeFileSync(join(ours, 'cart.js'), 'edited\n');
    const dirty = recover('align', '--checkout', ours, '--branch', 'feat-latency', '--to', pushed, '--from', verified, '--local', mine);
    assert.equal(dirty.json.status, 'dirty');
    assert.equal(readFileSync(join(ours, 'cart.js'), 'utf8'), 'edited\n');
  });

  test('AC11: a force-pushed head that drops the verified commit reads as diverged and is never aligned to', (t) => {
    const { ours, theirs, verified } = repos(t);
    run(theirs, 'reset', '-q', '--hard', 'HEAD~1');
    const rewritten = commit(theirs, 'cart.js', 'total\nrewritten\n', 'feat: another approach', CONTRIBUTOR);
    run(theirs, 'push', '-q', '--force', 'origin', 'feat-latency');

    const seen = recover('inspect', '--checkout', ours, '--branch', 'feat-latency', '--base', 'main', '--from', verified, '--to', rewritten);
    assert.equal(seen.json.ancestry, 'diverged');
    assert.deepEqual(seen.json.dropped, [verified], 'the commits the new head no longer holds are named');
    const refused = recover('align', '--checkout', ours, '--branch', 'feat-latency', '--to', rewritten, '--from', verified);
    assert.equal(refused.code, 1);
    assert.equal(refused.json.status, 'diverged');
    assert.equal(run(ours, 'rev-parse', 'HEAD'), verified);
  });

  test('a dirty checkout names each changed path in full, an unstaged edit included', (t) => {
    const { ours, theirs } = repos(t);
    const pushed = commit(theirs, 'notes.md', 'why\n', 'docs: explain rounding', CONTRIBUTOR);
    run(theirs, 'push', '-q', 'origin', 'feat-latency');
    writeFileSync(join(ours, 'cart.js'), 'edited\n');
    writeFileSync(join(ours, 'zeta.txt'), 'new\n');
    const dirty = recover('align', '--checkout', ours, '--branch', 'feat-latency', '--to', pushed);
    assert.equal(dirty.json.status, 'dirty');
    assert.deepEqual(dirty.json.paths, ['cart.js', 'zeta.txt']);
  });

  test('a dirty checkout names a rename seen only in the work tree by its new path alone', (t) => {
    const { ours, theirs } = repos(t);
    const pushed = commit(theirs, 'notes.md', 'why\n', 'docs: explain rounding', CONTRIBUTOR);
    run(theirs, 'push', '-q', 'origin', 'feat-latency');
    run(ours, 'mv', 'cart.js', 'basket.js');
    run(ours, 'reset', '-q');
    run(ours, 'add', '-N', 'basket.js');
    const dirty = recover('align', '--checkout', ours, '--branch', 'feat-latency', '--to', pushed);
    assert.equal(dirty.json.status, 'dirty');
    assert.deepEqual(dirty.json.paths, ['basket.js']);
  });

  test('a head the remote does not hold is reported as unreadable, with what restores it', (t) => {
    const { ours, verified } = repos(t);
    const missing = recover('inspect', '--checkout', ours, '--branch', 'feat-latency', '--base', 'main', '--from', verified, '--to', '9'.repeat(40));
    assert.equal(missing.code, 1);
    assert.equal(missing.json.status, 'unavailable');
    assert.ok(missing.json.need);
  });
});
