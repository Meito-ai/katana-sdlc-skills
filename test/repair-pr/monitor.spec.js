import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
