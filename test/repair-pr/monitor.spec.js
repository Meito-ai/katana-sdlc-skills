import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const MONITOR = fileURLToPath(new URL('../../src/skills/sdlc/flows/repair-pr/scripts/monitor.mjs', import.meta.url));

const SHOP = 'https://github.com/acme/shop/pull/12';
const CART = 'https://gitlab.example.test/acme/cart/-/merge_requests/5';
const SHOP_HEAD = 'a'.repeat(40);
const CART_HEAD = 'b'.repeat(40);
const PUSHED = 'c'.repeat(40);
const T0 = '2026-12-16T10:00:00.000Z';

/** `T0` plus `minutes` (fractions allowed), as ISO-8601. */
const at = (minutes) => new Date(Date.parse(T0) + minutes * 60_000).toISOString();

function runFolder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'katana-monitor-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Runs one monitor command at the controllable time `now`, with `input` as JSON on stdin. */
function monitor(command, run, { now, session, input, args = [] } = {}) {
  const argv = [MONITOR, command, run, ...(now ? ['--now', now] : []), ...(session ? ['--session', session] : []), ...args];
  const result = spawnSync(process.execPath, argv, { input: input === undefined ? '' : JSON.stringify(input), encoding: 'utf8' });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    // not JSON: the caller asserts on stderr
  }
  return { code: result.status, json, stderr: result.stderr };
}

const handoff = (overrides = {}) => ({
  item: 'SHOP-9',
  input: 'SHOP-9',
  publishedAt: T0,
  members: [{ repo: 'acme/shop', url: SHOP, checkout: '/work/shop', base: 'main', branch: 'feat-latency', verified: SHOP_HEAD, evidence: ['verification-0.md'] }],
  ...overrides,
});

const linkedHandoff = (overrides = {}) => handoff({
  members: [
    { repo: 'acme/shop', url: SHOP, checkout: '/work/shop', base: 'main', branch: 'feat-latency', verified: SHOP_HEAD },
    { repo: 'acme/cart', url: CART, checkout: '/work/cart', base: 'main', branch: 'feat-latency', verified: CART_HEAD },
  ],
  ...overrides,
});

describe('repair-pr monitoring helper: one bounded run (AC4)', () => {
  test('a handoff starts the run at first publication with a 30-minute deadline and three unused cycles', (t) => {
    const run = runFolder(t);
    const started = monitor('start', run, { now: at(4), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    assert.equal(started.code, 0, started.stderr);
    assert.equal(started.json.role, 'writer');
    assert.equal(started.json.entry, 'fresh');
    assert.equal(started.json.startedAt, T0);
    assert.equal(started.json.deadline, at(30));
    assert.deepEqual(started.json.cycles, { used: 0, limit: 3 });
    assert.equal(started.json.next.action, 'poll');
  });

  test('a fresh explicit run starts its clock at invocation, whatever the publication time', (t) => {
    const run = runFolder(t);
    const started = monitor('start', run, { now: at(90), session: 's1', input: handoff({ item: undefined, publishedAt: undefined }), args: ['--origin', 'explicit'] });
    assert.equal(started.code, 0, started.stderr);
    assert.equal(started.json.identity, SHOP, 'without an item key the PR identifies the run');
    assert.equal(started.json.startedAt, at(90));
    assert.equal(started.json.deadline, at(120));
  });

  test('observation charges no cycle; each reserved repair cycle does, and a fourth is refused', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    for (const minute of [2, 3, 4, 5]) {
      const observed = monitor('observe', run, { now: at(minute), session: 's1', input: [{ url: SHOP, verdict: 'pending', head: SHOP_HEAD, state: 'open' }] });
      assert.equal(observed.code, 0, observed.stderr);
      assert.deepEqual(observed.json.cycles, { used: 0, limit: 3 });
    }
    for (const used of [1, 2, 3]) {
      const reserved = monitor('reserve-cycle', run, { now: at(5 + used), session: 's1', args: ['--reason', `fix failing test, try ${used}`, '--url', SHOP] });
      assert.equal(reserved.code, 0, reserved.stderr);
      assert.deepEqual(reserved.json.cycles, { used, limit: 3 });
      closeCycle(run, 5 + used, 'kept-local', `try ${used} failed its checks`);
    }
    const refused = monitor('reserve-cycle', run, { now: at(9), session: 's1', args: ['--reason', 'one more', '--url', SHOP] });
    assert.equal(refused.code, 1);
    assert.equal(refused.json.status, 'cycle-cap');
    assert.deepEqual(monitor('status', run, { now: at(9) }).json.cycles, { used: 3, limit: 3 });
  });

  test('the deadline ends the run: no observation or cycle is accepted after it', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    const late = monitor('observe', run, { now: at(30), session: 's1', input: [{ url: SHOP, verdict: 'clean', head: SHOP_HEAD, state: 'open' }] });
    assert.equal(late.code, 0, late.stderr);
    assert.equal(late.json.status, 'ended');
    assert.equal(late.json.ended.status, 'expired');
    assert.equal(late.json.next.action, 'handoff');
    assert.equal(late.json.members[0].status, 'watching', 'an observation after the deadline is not taken');
    const cycle = monitor('reserve-cycle', run, { now: at(31), session: 's1', args: ['--reason', 'too late', '--url', SHOP] });
    assert.equal(cycle.code, 1);
    assert.equal(cycle.json.status, 'ended');
  });
});

/** Writes a `katana-pr-snapshot/1` file of `url` read at `observedAt`, as snapshot.mjs would. */
function snapshotFile(dir, name, { url, head, observedAt, state = 'open', draft = false, bots = [] }) {
  const path = join(dir, `${name}.json`);
  writeFileSync(path, JSON.stringify({
    format: 'katana-pr-snapshot/1',
    host: url.includes('gitlab') ? 'gitlab' : 'github',
    observedAt,
    pr: { url, number: 1, repo: 'acme/x', title: 't', state, draft, author: 'dev', body: '' },
    base: { ref: 'main', sha: null },
    head: { ref: 'feat-latency', sha: head, committedAt: T0 },
    commits: [],
    checks: { status: 'reported', items: [] },
    merge: { state: 'mergeable', behindBase: false, approval: { outstanding: true }, methods: null, detail: '' },
    feedback: bots.map((id) => ({ id, kind: 'comment', author: { login: 'lint-bot[bot]', type: 'bot' }, revision: head, resolved: null, outdated: null, body: 'note', url: `${url}#${id}`, createdAt: observedAt })),
    linked: [],
    gaps: [],
  }));
  return path;
}

/** One observation pass of `members` at minute `minute`: each `{url, head, verdict, bots, state}`. */
function pass(t, run, minute, members, session = 's1') {
  const dir = runFolder(t);
  const rows = members.map((member, k) => ({
    url: member.url,
    verdict: member.verdict ?? 'clean',
    snapshot: snapshotFile(dir, `pr-${k + 1}`, { ...member, observedAt: at(minute) }),
    links: member.links ?? [`${member.url}/checks`],
    ...(member.reason ? { reason: member.reason } : {}),
    ...(member.findings ? { findings: member.findings } : {}),
  }));
  const result = monitor('observe', run, { now: at(minute), session, input: rows });
  assert.ok([0].includes(result.code), result.stderr || JSON.stringify(result.json));
  return result.json;
}

describe('repair-pr monitoring helper: the quiet period (AC5, AC6)', () => {
  test('success needs two quiet minutes and then a fresh eligible assessment across every remaining PR', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: linkedHandoff(), args: ['--origin', 'handoff'] });
    const shop = { url: SHOP, head: SHOP_HEAD };
    const cart = { url: CART, head: CART_HEAD };

    const first = pass(t, run, 2, [shop, cart]);
    assert.equal(first.quietSince, at(2));
    assert.equal(first.next.action, 'final-assessment');
    assert.equal(first.next.due, at(4));

    const early = pass(t, run, 3.5, [shop, cart]);
    assert.equal(early.status, 'active', 'one and a half quiet minutes verify nothing');

    const final = pass(t, run, 4, [shop, cart]);
    assert.equal(final.status, 'ended');
    assert.equal(final.ended.status, 'completed');
    assert.deepEqual(final.members.map((m) => m.status), ['verified', 'verified']);
  });

  test('a pending sibling holds the quiet period back: every remaining PR must be eligible', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: linkedHandoff(), args: ['--origin', 'handoff'] });
    for (const minute of [2, 3, 4, 5]) {
      const result = pass(t, run, minute, [{ url: SHOP, head: SHOP_HEAD }, { url: CART, head: CART_HEAD, verdict: 'pending' }]);
      assert.equal(result.quietSince, null);
      assert.equal(result.next.action, 'poll');
    }
  });

  test('a final poll that loses eligibility restarts the quiet period instead of reporting success', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD }]);
    const lost = pass(t, run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'pending' }]);
    assert.equal(lost.status, 'active');
    assert.equal(lost.quietSince, null);
    const again = pass(t, run, 4.5, [{ url: SHOP, head: SHOP_HEAD }]);
    assert.equal(again.quietSince, at(4.5), 'the quiet period starts over');
    assert.equal(pass(t, run, 6, [{ url: SHOP, head: SHOP_HEAD }]).status, 'active');
    assert.equal(pass(t, run, 6.5, [{ url: SHOP, head: SHOP_HEAD }]).ended.status, 'completed');
  });

  test('late automated feedback restarts the quiet period, even on a clean verdict', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD, bots: ['comment-1'] }]);
    const late = pass(t, run, 4, [{ url: SHOP, head: SHOP_HEAD, bots: ['comment-1', 'comment-2'] }]);
    assert.equal(late.status, 'active');
    assert.equal(late.quietSince, at(4));
    assert.equal(pass(t, run, 6, [{ url: SHOP, head: SHOP_HEAD, bots: ['comment-1', 'comment-2'] }]).ended.status, 'completed');
  });

  test('a PR missing from a pass is not observed, so the quiet period restarts', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: linkedHandoff(), args: ['--origin', 'handoff'] });
    pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD }, { url: CART, head: CART_HEAD }]);
    assert.equal(pass(t, run, 4, [{ url: SHOP, head: SHOP_HEAD }]).quietSince, null);
  });
});

/** Closes the active repair cycle at minute `minute` with `outcome`. */
function closeCycle(run, minute, outcome, reason, session = 's1') {
  const closed = monitor('close-cycle', run, { now: at(minute), session, args: ['--outcome', outcome, '--reason', reason] });
  assert.equal(closed.code, 0, closed.stderr || JSON.stringify(closed.json));
  return closed.json;
}

const handoffReport = (run, minute, session = 's1') => {
  const result = monitor('handoff', run, { now: at(minute), session });
  assert.equal(result.code, 0, result.stderr || JSON.stringify(result.json));
  return result.json;
};
const row = (report, url) => report.members.find((member) => member.url === url);

describe('repair-pr monitoring helper: merges, closures and outside pushes (AC7, AC8)', () => {
  test('a merge retires that PR at once and its open sibling goes on to verified success, reported apart', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: linkedHandoff(), args: ['--origin', 'handoff'] });
    const merged = pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'pending' }, { url: CART, head: CART_HEAD, state: 'merged', verdict: 'stopped' }]);
    assert.equal(row(merged, CART).status, 'merged');
    assert.equal(merged.status, 'active', 'the open sibling is still monitored');
    pass(t, run, 3, [{ url: SHOP, head: SHOP_HEAD }]);
    pass(t, run, 5, [{ url: SHOP, head: SHOP_HEAD }]);
    const report = handoffReport(run, 5);
    assert.equal(report.combined.result, 'success');
    assert.equal(row(report, SHOP).outcome, 'verified');
    assert.equal(row(report, CART).outcome, 'merged');
    assert.equal(row(report, CART).next.final, 'merged before monitoring verified it');
    assert.equal(row(report, CART).next.command, null, 'a merged PR gets a final status, no repair loop');
  });

  test('an unmerged closure is final for that PR but withholds overall success', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: linkedHandoff(), args: ['--origin', 'handoff'] });
    pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD }, { url: CART, head: CART_HEAD, state: 'closed', verdict: 'stopped' }]);
    pass(t, run, 4, [{ url: SHOP, head: SHOP_HEAD }]);
    const report = handoffReport(run, 4);
    assert.equal(row(report, CART).outcome, 'closed');
    assert.equal(row(report, CART).next.final, 'closed without merging');
    assert.equal(row(report, SHOP).outcome, 'verified');
    assert.equal(report.combined.result, 'incomplete');
    assert.match(report.combined.reasons.join('\n'), /closed without merging/);
  });

  test('when every PR has merged, the run ends at once with final statuses and no success claim', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    const merged = pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD, state: 'merged', verdict: 'stopped' }]);
    assert.equal(merged.status, 'ended');
    assert.equal(merged.next.action, 'handoff');
    assert.equal(handoffReport(run, 2).combined.result, 'final');
  });

  test('an outside push pauses that PR and the siblings verified with it, and with none left the run hands off at once', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: linkedHandoff(), args: ['--origin', 'handoff'] });
    const pushed = pass(t, run, 2, [{ url: SHOP, head: PUSHED, verdict: 'stopped' }, { url: CART, head: CART_HEAD }]);
    assert.deepEqual(pushed.members.map((m) => m.status), ['paused', 'paused']);
    assert.equal(pushed.status, 'ended');
    assert.equal(pushed.next.action, 'handoff');
    const report = handoffReport(run, 2);
    const shop = row(report, SHOP);
    assert.equal(shop.outcome, 'paused');
    assert.equal(shop.expectedHead, SHOP_HEAD);
    assert.equal(shop.observedHead, PUSHED);
    assert.equal(shop.checkout, '/work/shop', 'the local work stays where it was, and the report says where');
    assert.match(shop.next.blocker, new RegExp(`${SHOP_HEAD}.*${PUSHED}`));
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
    assert.match(row(report, CART).next.blocker, new RegExp(`rests on ${SHOP.replaceAll('.', '\\.')}`));
    assert.equal(report.combined.result, 'incomplete');
  });

  test('an independent sibling goes on after an outside push to another PR', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: linkedHandoff({ verifiedTogether: false }), args: ['--origin', 'handoff'] });
    const pushed = pass(t, run, 2, [{ url: SHOP, head: PUSHED, verdict: 'stopped' }, { url: CART, head: CART_HEAD }]);
    assert.equal(row(pushed, SHOP).status, 'paused');
    assert.equal(row(pushed, CART).status, 'watching');
    assert.equal(pushed.status, 'active');
    assert.equal(pass(t, run, 4, [{ url: CART, head: CART_HEAD }]).status, 'ended');
    const report = handoffReport(run, 4);
    assert.equal(row(report, CART).outcome, 'verified');
    assert.equal(report.combined.result, 'incomplete', 'a paused sibling withholds overall success');
  });

  test('a paused PR takes no more observations in this run', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: linkedHandoff({ verifiedTogether: false }), args: ['--origin', 'handoff'] });
    pass(t, run, 2, [{ url: SHOP, head: PUSHED, verdict: 'stopped' }, { url: CART, head: CART_HEAD, verdict: 'pending' }]);
    const later = pass(t, run, 3, [{ url: SHOP, head: SHOP_HEAD }, { url: CART, head: CART_HEAD, verdict: 'pending' }]);
    assert.equal(row(later, SHOP).status, 'paused');
    assert.equal(row(later, SHOP).observed, PUSHED);
  });
});

describe('repair-pr monitoring helper: the handoff (AC10, AC11, AC14)', () => {
  test('at the deadline every unverified PR is unfinished, with blocker, remedy and its real URL, and its review status kept', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'pending', reason: 'test is still running', links: ['https://github.com/acme/shop/actions/runs/5'], draft: true }]);
    pass(t, run, 31, [{ url: SHOP, head: SHOP_HEAD, verdict: 'pending' }]);
    const report = handoffReport(run, 31);
    const shop = row(report, SHOP);
    assert.equal(report.ended.status, 'expired');
    assert.equal(shop.outcome, 'unverified');
    assert.equal(shop.lastVerdict, 'pending');
    assert.equal(shop.reviewStatus, 'draft', 'the review status is reported as it was observed, never changed');
    assert.match(shop.next.blocker, /deadline/);
    assert.match(shop.next.blocker, /test is still running/);
    assert.ok(shop.next.remedy);
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
    assert.deepEqual(shop.evidence, ['verification-0.md', 'https://github.com/acme/shop/actions/runs/5']);
    assert.equal(report.combined.result, 'incomplete');
  });

  test('used-up repair cycles are the blocker, and the attempts are listed', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    for (const n of [1, 2, 3]) {
      monitor('reserve-cycle', run, { now: at(1 + n), session: 's1', args: ['--reason', `retry flaky test ${n}`, '--url', SHOP] });
      closeCycle(run, 1 + n, 'kept-local', `try ${n} still fails`);
    }
    pass(t, run, 5, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', reason: 'test fails: cart total off by one' }]);
    const report = handoffReport(run, 5);
    const shop = row(report, SHOP);
    assert.equal(shop.outcome, 'blocked');
    assert.deepEqual(shop.attempts.map((a) => a.reason), ['retry flaky test 1', 'retry flaky test 2', 'retry flaky test 3']);
    assert.match(shop.next.blocker, /3 of 3 repair cycles/);
    assert.match(shop.next.blocker, /cart total off by one/);
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
  });

  test('AC3 (F33): a declined PR keeps the repair-cycle cap note when all cycles are used', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    for (const n of [1, 2, 3]) {
      assert.equal(monitor('reserve-cycle', run, { now: at(1 + n), session: 's1', args: ['--reason', `retry flaky test ${n}`, '--url', SHOP] }).code, 0);
      closeCycle(run, 1 + n, 'kept-local', `try ${n} still fails`);
    }
    const declined = monitor('decline', run, {
      now: at(5), session: 's1', args: ['--url', SHOP, '--reason', 'external: upstream outage', '--need', 'upstream fix', '--restore', 'wait for upstream'],
    });
    assert.equal(declined.code, 0, declined.stderr || JSON.stringify(declined.json));
    assert.equal(monitor('reserve-cycle', run, { now: at(5.1), session: 's1', args: ['--reason', 'fourth', '--url', SHOP] }).json.status, 'ended');
    const shop = row(handoffReport(run, 5.2), SHOP);
    assert.equal(shop.outcome, 'blocked');
    assert.match(shop.next.blocker, /external: upstream outage: needs upstream fix/);
    assert.match(shop.next.blocker, /3 of 3 repair cycles are used/);
    assert.match(shop.next.remedy, /wait for upstream/);
    assert.match(shop.next.remedy, /authorize another bounded attempt/);
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
  });

  test('a PR that cannot be read is blocked with the access it needs and how to restore it', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    const blocked = monitor('observe', run, { now: at(2), session: 's1', input: [{ url: SHOP, verdict: 'unavailable', reason: 'HTTP 401', need: 'a signed-in gh session for github.com', restore: 'run gh auth login' }] });
    assert.equal(blocked.json.status, 'ended');
    const shop = row(handoffReport(run, 2), SHOP);
    assert.equal(shop.next.blocker, 'HTTP 401: needs a signed-in gh session for github.com');
    assert.equal(shop.next.remedy, 'run gh auth login');
    assert.equal(shop.next.command, `/repair-pr ${SHOP}`);
  });

  test('the report lists every member in publication order with URL, revision, outcome, attempts, risks, evidence and next action', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: linkedHandoff(), args: ['--origin', 'handoff'] });
    pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD }, { url: CART, head: CART_HEAD }]);
    pass(t, run, 4, [{ url: SHOP, head: SHOP_HEAD }, { url: CART, head: CART_HEAD }]);
    const report = handoffReport(run, 4);
    assert.deepEqual(report.members.map((m) => m.url), [SHOP, CART]);
    for (const member of report.members) {
      for (const key of ['url', 'observedHead', 'outcome', 'attempts', 'risks', 'evidence', 'next']) assert.ok(key in member, `${member.url} has ${key}`);
      assert.equal(member.next.command, null, 'a verified PR needs no next command');
    }
    assert.equal(report.combined.result, 'success');
  });

  test('a writer\'s handoff before monitoring finishes ends the run and leaves each open PR unverified', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD }]);
    const report = handoffReport(run, 3);
    assert.equal(report.ended.status, 'stopped');
    assert.equal(row(report, SHOP).outcome, 'unverified');
    assert.equal(row(report, SHOP).next.command, `/repair-pr ${SHOP}`);
    assert.equal(report.combined.result, 'incomplete');
  });
});

describe('repair-pr monitoring helper: resuming, joining and fresh budgets (AC9, AC12, AC13)', () => {
  test('a resume after an interruption keeps the deadline, the used cycles and the retired PRs', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: linkedHandoff(), args: ['--origin', 'handoff'] });
    monitor('reserve-cycle', run, { now: at(2), session: 's1', args: ['--reason', 'fix lint', '--url', SHOP] });
    pass(t, run, 3, [{ url: SHOP, head: SHOP_HEAD, verdict: 'pending' }, { url: CART, head: CART_HEAD, state: 'merged', verdict: 'stopped' }]);

    // s1 stops beating; after its lease a new session takes the same run over.
    // A cycle is active, so its writer's lease is the longer one.
    const resumed = monitor('start', run, { now: at(19), session: 's2', input: { members: [{ url: SHOP, verified: PUSHED }] }, args: ['--origin', 'explicit'] });
    assert.equal(resumed.code, 0, resumed.stderr);
    assert.equal(resumed.json.entry, 'resumed');
    assert.equal(resumed.json.role, 'writer');
    assert.equal(resumed.json.run, 1);
    assert.equal(resumed.json.deadline, at(30));
    assert.deepEqual(resumed.json.cycles, { used: 1, limit: 3 });
    assert.equal(row(resumed.json, CART).status, 'merged', 'a retired PR is not taken up again');
    assert.equal(row(resumed.json, SHOP).expected, SHOP_HEAD, 'the recorded progress governs, not the new request');

    const stale = monitor('observe', run, { now: at(20), session: 's1', input: [{ url: SHOP, verdict: 'clean', head: SHOP_HEAD }] });
    assert.equal(stale.code, 1);
    assert.equal(stale.json.status, 'not-writer', 'the interrupted session writes nothing more');
  });

  test('a writer that beats keeps the run through a long step; one that stops beating loses it after its lease', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    assert.equal(monitor('beat', run, { now: at(3.5), session: 's1' }).code, 0);
    assert.equal(monitor('start', run, { now: at(6), session: 's2', input: handoff(), args: ['--origin', 'handoff'] }).json.role, 'observer');
    assert.equal(monitor('start', run, { now: at(6.6), session: 's2', input: handoff(), args: ['--origin', 'handoff'] }).json.role, 'writer');
  });

  test('a duplicate handoff or a second request during an active run joins it as an observer: one writer', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'pending' }]);
    for (const [session, origin] of [['s2', 'handoff'], ['s3', 'explicit']]) {
      const joined = monitor('start', run, { now: at(3), session, input: handoff(), args: ['--origin', origin] });
      assert.equal(joined.code, 0, joined.stderr);
      assert.equal(joined.json.role, 'observer');
      assert.equal(joined.json.entry, 'joined');
      assert.equal(joined.json.writer, 's1');
      assert.equal(joined.json.run, 1);
      const write = monitor('observe', run, { now: at(3), session, input: [{ url: SHOP, verdict: 'clean', head: SHOP_HEAD }] });
      assert.equal(write.json.status, 'not-writer');
      assert.equal(monitor('reserve-cycle', run, { now: at(3), session, args: ['--reason', 'x'] }).json.status, 'not-writer');
      const view = handoffReport(run, 3, session);
      assert.equal(view.role, 'observer');
      assert.equal(view.status, 'active', 'an observer\'s report ends nothing');
    }
    assert.equal(readdirSync(join(run, 'repair-pr')).filter((name) => name.endsWith('.json')).length, 1);
    assert.equal(pass(t, run, 4, [{ url: SHOP, head: SHOP_HEAD, verdict: 'pending' }]).writer, 's1');
  });

  test('two invocations at the same moment make one run with one writer', async (t) => {
    const run = runFolder(t);
    const { spawn } = await import('node:child_process');
    const startOne = (session) => new Promise((resolve) => {
      const child = spawn(process.execPath, [MONITOR, 'start', run, '--now', at(1), '--session', session, '--origin', 'handoff']);
      let out = '';
      child.stdout.on('data', (chunk) => { out += chunk; });
      child.on('close', () => resolve(JSON.parse(out)));
      child.stdin.end(JSON.stringify(handoff()));
    });
    const results = await Promise.all(['s1', 's2', 's3', 's4'].map(startOne));
    assert.equal(results.filter((result) => result.role === 'writer').length, 1);
    assert.ok(results.every((result) => result.run === 1));
  });

  test('an explicit request after a completed, stopped or expired run starts a fresh budget and keeps the history', (t) => {
    for (const ending of ['completed', 'stopped', 'expired']) {
      const run = runFolder(t);
      monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
      monitor('reserve-cycle', run, { now: at(2), session: 's1', args: ['--reason', 'fix lint', '--url', SHOP] });
      if (ending === 'completed') {
        pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD }]);
        pass(t, run, 4, [{ url: SHOP, head: SHOP_HEAD }]);
      } else if (ending === 'stopped') {
        handoffReport(run, 3);
      }
      // An expired run whose session vanished is ended by the next invocation.
      const fresh = monitor('start', run, { now: at(60), session: 's2', input: { members: [{ url: SHOP, verified: SHOP_HEAD }] }, args: ['--origin', 'explicit'] });
      assert.equal(fresh.code, 0, fresh.stderr);
      assert.equal(fresh.json.entry, 'fresh', ending);
      assert.equal(fresh.json.run, 2, ending);
      assert.equal(fresh.json.startedAt, at(60), ending);
      assert.equal(fresh.json.deadline, at(90), ending);
      assert.deepEqual(fresh.json.cycles, { used: 0, limit: 3 }, ending);
      const names = readdirSync(join(run, 'repair-pr')).filter((name) => name.endsWith('.json')).sort();
      assert.deepEqual(names, ['run-1.json', 'run-2.json'], `${ending}: the earlier run stays apart`);
    }
  });

  test('an automatic handoff after a run ended never grants a fresh budget', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    handoffReport(run, 3);
    const again = monitor('start', run, { now: at(5), session: 's2', input: handoff(), args: ['--origin', 'handoff'] });
    assert.equal(again.code, 0, again.stderr);
    assert.equal(again.json.entry, 'ended');
    assert.equal(again.json.run, 1);
    assert.equal(again.json.next.action, 'handoff');
    assert.deepEqual(readdirSync(join(run, 'repair-pr')).filter((name) => name.endsWith('.json')), ['run-1.json']);
  });

  test('a PR first handed off after its run ended is named with the command that monitors it', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    handoffReport(run, 3);
    const again = monitor('start', run, { now: at(5), session: 's2', input: linkedHandoff(), args: ['--origin', 'handoff'] });
    assert.deepEqual(again.json.notMonitored, [{ url: CART, command: `/repair-pr ${CART}` }]);
  });

  test('a record that does not add up is never used', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    const path = join(run, 'repair-pr', 'run-1.json');
    const record = JSON.parse(readFileSync(path, 'utf8'));
    writeFileSync(path, JSON.stringify({ ...record, deadline: at(300) }));
    const result = monitor('start', run, { now: at(2), session: 's2', input: handoff(), args: ['--origin', 'handoff'] });
    assert.equal(result.code, 1);
    assert.equal(result.json.status, 'untrusted');
    assert.match(result.json.reason, /deadline/);
    const live = monitor('start', run, { now: at(2), session: 's2', input: handoff(), args: ['--origin', 'explicit'] });
    assert.equal(live.json.status, 'busy', 'its writer may still be alive, so an explicit request waits too');
    const later = monitor('start', run, { now: at(20), session: 's2', input: handoff(), args: ['--origin', 'explicit'] });
    assert.equal(later.json.run, 2, 'the untrusted record is kept and never used');
    assert.match(later.json.prior.reason, /deadline/);
  });
});

describe('repair-pr monitoring helper: publication and the handoff from implement-issue (AC2, AC3)', () => {
  test('the first publication time is kept as later PRs of the item appear', (t) => {
    const run = runFolder(t);
    const first = monitor('published', run, { now: at(0), args: ['--url', SHOP] });
    assert.equal(first.code, 0, first.stderr);
    const second = monitor('published', run, { now: at(6), args: ['--url', CART] });
    assert.equal(second.json.publishedAt, T0);
    assert.deepEqual(second.json.urls, [SHOP, CART]);
    const started = monitor('start', run, { now: at(7), session: 's1', input: linkedHandoff({ publishedAt: at(6) }), args: ['--origin', 'handoff'] });
    assert.equal(started.json.startedAt, T0, 'the clock starts at the first publication');
  });

  test('a partial publication hands off the known URLs and names the unfinished step with the command that resumes it', (t) => {
    const run = runFolder(t);
    const partial = linkedHandoff({
      members: [
        { repo: 'acme/shop', url: SHOP, checkout: '/work/shop', base: 'main', branch: 'feat-latency', verified: SHOP_HEAD },
        { repo: 'acme/cart', checkout: '/work/cart', base: 'main', branch: 'feat-latency' },
      ],
      unfinished: { step: 'open-pr for acme/cart', reason: 'glab mr create failed: 403 Forbidden' },
    });
    const started = monitor('start', run, { now: at(1), session: 's1', input: partial, args: ['--origin', 'handoff'] });
    assert.equal(started.code, 0, started.stderr);
    assert.deepEqual(started.json.members.map((m) => [m.url, m.status]), [[SHOP, 'watching'], [null, 'unpublished']]);
    const report = handoffReport(run, 2);
    const cart = report.members[1];
    assert.equal(cart.outcome, 'unpublished');
    assert.match(cart.next.blocker, /open-pr for acme\/cart: glab mr create failed: 403 Forbidden/);
    assert.equal(cart.next.command, '/implement-issue SHOP-9');
    assert.deepEqual(report.unfinished, { step: 'open-pr for acme/cart', reason: 'glab mr create failed: 403 Forbidden' });
  });

  test('a resumed publication joins the same run and adds the PR it opened, without a fresh budget', (t) => {
    const run = runFolder(t);
    const partial = linkedHandoff({
      members: [
        { repo: 'acme/shop', url: SHOP, verified: SHOP_HEAD },
        { repo: 'acme/cart' },
      ],
      unfinished: { step: 'open-pr for acme/cart', reason: 'network' },
    });
    monitor('start', run, { now: at(1), session: 's1', input: partial, args: ['--origin', 'handoff'] });
    const joined = monitor('start', run, { now: at(9), session: 's2', input: linkedHandoff({ publishedAt: at(8) }), args: ['--origin', 'handoff'] });
    assert.equal(joined.json.entry, 'resumed');
    assert.equal(joined.json.deadline, at(30));
    assert.deepEqual(joined.json.members.map((m) => [m.url, m.status]), [[SHOP, 'watching'], [CART, 'watching']]);
    assert.deepEqual(row(joined.json, SHOP).dependsOn, [{ url: CART, revision: CART_HEAD }], 'the PR published later joins what the set rests on');
    assert.equal(monitor('status', run, { now: at(9) }).json.members.length, 2);
  });

  test('the helper finds the run folder of the branch\'s own worktree, the one implement-issue uses', async (t) => {
    const { execFileSync } = await import('node:child_process');
    const root = runFolder(t);
    const main = join(root, 'main');
    const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    execFileSync('git', ['init', '-q', '-b', 'main', main]);
    git(main, '-c', 'user.email=dev@example.test', '-c', 'user.name=dev', 'commit', '-q', '--allow-empty', '-m', 'init');
    git(main, 'worktree', 'add', '-q', '-b', 'feat-latency', join(root, 'feat-latency'));
    const own = join(git(join(root, 'feat-latency'), 'rev-parse', '--path-format=absolute', '--git-dir'), 'katana', 'feat-latency');
    const found = monitor('folder', '', { args: ['--branch', 'feat-latency', '--cwd', main] });
    assert.equal(found.code, 0, found.stderr);
    assert.equal(found.json.run, own);
    const elsewhere = monitor('folder', '', { args: ['--branch', 'feat-other', '--cwd', main] });
    assert.equal(elsewhere.json.run, join(git(main, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'katana', 'feat-other'));
  });
});

/** Two separate repositories, each with a worktree on `branch`, as a factory home and one target. */
function homeAndTarget(t, branch = 'feat-latency') {
  const root = runFolder(t);
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const repo = (name) => {
    const main = join(root, name, 'main');
    execFileSync('git', ['init', '-q', '-b', 'main', main]);
    git(main, '-c', 'user.email=dev@example.test', '-c', 'user.name=dev', 'commit', '-q', '--allow-empty', '-m', 'init');
    const worktree = join(root, name, branch);
    git(main, 'worktree', 'add', '-q', '-b', branch, worktree);
    return { main, worktree, run: join(git(worktree, 'rev-parse', '--path-format=absolute', '--git-dir'), 'katana', branch) };
  };
  return { home: repo('home'), target: repo('shop') };
}

describe('repair-pr monitoring helper: one run across repos (AC4, AC9, AC12)', () => {
  test('an explicit request from a target repo finds the home\'s run: no fresh budget and one writer', (t) => {
    const { home, target } = homeAndTarget(t);
    const input = handoff({ members: [{ repo: 'acme/shop', url: SHOP, checkout: target.worktree, base: 'main', branch: 'feat-latency', verified: SHOP_HEAD }] });
    const started = monitor('start', home.run, { now: at(1), session: 's1', input, args: ['--origin', 'handoff'] });
    assert.equal(started.code, 0, started.stderr);

    for (const cwd of [target.worktree, target.main]) {
      const found = monitor('folder', '', { args: ['--branch', 'feat-latency', '--cwd', cwd] });
      assert.equal(found.json.run, home.run, `from ${cwd} the request finds the home's run`);
    }

    // Even a caller holding the target's own folder lands on the same run.
    const joined = monitor('start', target.run, { now: at(2), session: 's2', input: { members: [{ url: SHOP, verified: SHOP_HEAD }] }, args: ['--origin', 'explicit'] });
    assert.equal(joined.json.role, 'observer');
    assert.equal(joined.json.writer, 's1');
    const resumed = monitor('start', target.run, { now: at(10), session: 's2', input: { members: [{ url: SHOP, verified: SHOP_HEAD }] }, args: ['--origin', 'explicit'] });
    assert.equal(resumed.json.entry, 'resumed');
    assert.equal(resumed.json.run, 1);
    assert.equal(resumed.json.deadline, at(30), 'the budget is not replenished');
    assert.deepEqual(readdirSync(join(home.run, 'repair-pr')).filter((name) => /^run-\d+\.json$/.test(name)), ['run-1.json']);
    assert.deepEqual(readdirSync(join(target.run, 'repair-pr')).filter((name) => /^run-\d+\.json$/.test(name)), [], 'no second record in the target');
  });
});

describe('repair-pr monitoring helper: what each result rests on and what the run intends (AC8, lifecycle)', () => {
  test('each member records the verified revision of every sibling its result rests on', (t) => {
    const run = runFolder(t);
    const started = monitor('start', run, { now: at(1), session: 's1', input: linkedHandoff(), args: ['--origin', 'handoff'] });
    assert.deepEqual(row(started.json, SHOP).dependsOn, [{ url: CART, revision: CART_HEAD }]);
    assert.deepEqual(row(started.json, CART).dependsOn, [{ url: SHOP, revision: SHOP_HEAD }]);
    const pushed = pass(t, run, 2, [{ url: SHOP, head: PUSHED, verdict: 'stopped' }, { url: CART, head: CART_HEAD }]);
    assert.match(row(pushed, CART).reason, new RegExp(`rests on ${SHOP.replaceAll('.', '\\.')} at ${SHOP_HEAD}`));
  });

  test('a member names what it rests on itself, so an unrelated sibling goes on', (t) => {
    const run = runFolder(t);
    const input = linkedHandoff({
      members: [
        { repo: 'acme/shop', url: SHOP, verified: SHOP_HEAD, restsOn: [] },
        { repo: 'acme/cart', url: CART, verified: CART_HEAD, restsOn: [{ url: SHOP, revision: SHOP_HEAD }] },
      ],
    });
    monitor('start', run, { now: at(1), session: 's1', input, args: ['--origin', 'handoff'] });
    const pushed = pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD }, { url: CART, head: PUSHED, verdict: 'stopped' }]);
    assert.equal(row(pushed, CART).status, 'paused');
    assert.equal(row(pushed, SHOP).status, 'watching', 'shop rests on nothing cart pushed');
  });

  test('a reserved cycle records its intended writes, and seen automated feedback is kept as handled', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD, bots: ['comment-1'] }]);
    pass(t, run, 3, [{ url: SHOP, head: SHOP_HEAD, bots: ['comment-1', 'comment-2'] }]);
    const reserved = monitor('reserve-cycle', run, { now: at(4), session: 's1', args: ['--reason', 'fix lint', '--url', SHOP] });
    assert.deepEqual(reserved.json.intendedWrites, [{ cycle: 1, url: SHOP, from: SHOP_HEAD, at: at(4), state: 'intended' }]);
    assert.deepEqual(row(reserved.json, SHOP).handledFeedback, ['comment-1', 'comment-2']);
  });
});

describe('repair-pr monitoring helper: nothing published, and what a repair needs (AC3, AC14, R27)', () => {
  test('a handoff with no URL starts no run: implement-issue reports it itself', (t) => {
    const run = runFolder(t);
    const none = monitor('start', run, { now: at(1), session: 's1', input: handoff({ members: [{ repo: 'acme/shop', branch: 'feat-latency' }], unfinished: { step: 'push', reason: 'rejected' } }), args: ['--origin', 'handoff'] });
    assert.equal(none.code, 1);
    assert.equal(none.json.status, 'nothing-published');
    const dir = join(run, 'repair-pr');
    assert.deepEqual(existsSync(dir) ? readdirSync(dir).filter((name) => name.startsWith('run-')) : [], [], 'no record');
  });

  test('a PR that needs a repair lists each actionable finding with its correction', (t) => {
    const run = runFolder(t);
    monitor('start', run, { now: at(1), session: 's1', input: handoff(), args: ['--origin', 'handoff'] });
    const findings = [
      { id: 'F1', correction: 'round the cart total before tax', evidence: 'https://github.com/acme/shop/actions/runs/5' },
      { id: 'F2', correction: 'merge main into the branch to clear the conflict in cart.js', evidence: 'mergeable: conflict' },
    ];
    pass(t, run, 2, [{ url: SHOP, head: SHOP_HEAD, verdict: 'repair', reason: 'test fails', findings }]);
    const shop = row(handoffReport(run, 2), SHOP);
    assert.deepEqual(shop.next.findings, findings);
    assert.match(shop.next.blocker, /F1: round the cart total before tax/);
    assert.match(shop.next.blocker, /F2: merge main/);
  });

  test('repair-pr/SKILL.md documents the JSON keys parsed by monitor.mjs start and observe', () => {
    const skill = readFileSync(new URL('../../src/skills/sdlc/flows/repair-pr/SKILL.md', import.meta.url), 'utf8');
    for (const key of [
      'item', 'input', 'publishedAt', 'members', 'url', 'repo', 'checkout', 'base', 'branch',
      'verified', 'evidence', 'unfinished', 'verifiedTogether', 'restsOn',
      'verdict', 'snapshot', 'reason', 'links', 'findings',
    ]) {
      assert.match(skill, new RegExp(`\\b${key}\\b`), `repair-pr/SKILL.md missing monitor.mjs JSON key "${key}"`);
    }
  });
});
