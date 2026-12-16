import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { sameRevision, signals, validateSnapshot } from '../../src/skills/sdlc/atomic/assess-pr/scripts/signals.mjs';

const SCRIPT = fileURLToPath(new URL('../../src/skills/sdlc/atomic/assess-pr/scripts/signals.mjs', import.meta.url));
const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);

/** A clean, open PR at HEAD; `patch` overrides any top-level field. */
function snapshot(patch = {}) {
  return {
    format: 'katana-pr-snapshot/1',
    host: 'github',
    observedAt: '2026-12-16T12:00:00Z',
    pr: { url: 'https://github.com/acme/shop/pull/12', number: 12, repo: 'acme/shop', title: 'Bound checkout latency', state: 'open', draft: false, author: { login: 'dev', type: 'human' }, body: '' },
    base: { ref: 'main', sha: 'c'.repeat(40) },
    head: { ref: 'feat-latency', sha: HEAD, committedAt: '2026-12-16T10:00:00Z' },
    commits: [{ sha: HEAD, subject: 'feat: bound latency', author: 'dev', committedAt: '2026-12-16T10:00:00Z' }],
    checks: { status: 'reported', items: [{ name: 'CI / test', state: 'pass', revision: HEAD, required: true, url: null }] },
    merge: { state: 'mergeable', behindBase: false, approval: { outstanding: false }, methods: ['squash'], detail: 'CLEAN' },
    feedback: [],
    linked: [],
    gaps: [],
    ...patch,
  };
}

const feedback = (id, patch = {}) => ({
  id, kind: 'review-comment', author: { login: 'lint-bot[bot]', type: 'bot' }, revision: HEAD, resolved: null, outdated: null,
  path: 'src/checkout.js', line: 10, body: 'Possible null dereference of `cart`.', url: `https://example.test/${id}`, createdAt: '2026-12-16T11:00:00Z', ...patch,
});

describe('assess-pr signals', () => {
  test('a clean open PR at the expected head has no stop, gap or pending signal', () => {
    const result = signals(snapshot(), HEAD);
    assert.equal(result.stop, null);
    assert.deepEqual(result.incomplete, []);
    assert.deepEqual(result.pending, []);
    assert.equal(result.merge.class, 'current');
    assert.equal(result.checks.passing.length, 1);
  });

  test('AC10: merged, closed or a moved head stops the assessment ahead of every other signal', () => {
    const failing = { status: 'unavailable', reason: 'HTTP 403', items: [] };
    assert.equal(signals(snapshot({ pr: { ...snapshot().pr, state: 'merged' }, checks: failing }), HEAD).stop, 'merged');
    assert.equal(signals(snapshot({ pr: { ...snapshot().pr, state: 'closed' }, merge: { state: 'conflict' } }), HEAD).stop, 'closed without merging');
    assert.equal(signals(snapshot(), OLD).stop, `head moved: expected ${OLD}, observed ${HEAD}`);
    // A short form of the same revision is the same head.
    assert.equal(signals(snapshot(), HEAD.slice(0, 12)).stop, null);
  });

  test('AC5: checks of an older revision are disregarded, pending stay pending, and no configured checks is acceptable', () => {
    const result = signals(snapshot({
      checks: {
        status: 'reported',
        items: [
          { name: 'CI / test', state: 'fail', revision: OLD, required: true, url: null },
          { name: 'CI / test', state: 'pending', revision: HEAD, required: true, url: null },
          { name: 'CI / lint', state: 'pass', revision: HEAD, required: false, url: null },
        ],
      },
    }), HEAD);
    assert.deepEqual(result.checks.failing, []);
    assert.deepEqual(result.checks.disregarded.map(({ revision }) => revision), [OLD]);
    assert.deepEqual(result.checks.pending.map(({ name }) => name), ['CI / test']);
    assert.match(result.pending.join('\n'), /checks still running: CI \/ test/);

    const none = signals(snapshot({ checks: { status: 'none-configured', items: [] } }), HEAD);
    assert.equal(none.checks.noneConfigured, true);
    assert.deepEqual(none.pending, []);
    assert.deepEqual(none.incomplete, []);

    const onlyOld = signals(snapshot({ checks: { status: 'reported', items: [{ name: 'CI / test', state: 'pass', revision: OLD, required: true }] } }), HEAD);
    assert.match(onlyOld.pending.join('\n'), new RegExp(`no check has reported for ${HEAD}`));
  });

  test('AC6: unreadable checks or feedback make the assessment incomplete; a missing log only limits it', () => {
    const result = signals(snapshot({
      checks: { status: 'unavailable', reason: 'HTTP 403 Resource not accessible', items: [] },
      gaps: [{ what: 'feedback: reviews', reason: 'HTTP 403' }, { what: 'log: CI / test', reason: 'HTTP 410 logs expired' }],
    }), HEAD);
    assert.deepEqual(result.incomplete, ['checks unavailable: HTTP 403 Resource not accessible', 'feedback: reviews: HTTP 403']);
    assert.deepEqual(result.limits, ['log: CI / test: HTTP 410 logs expired']);
    assert.match(signals(snapshot({ merge: { state: 'unknown', detail: 'mergeable=null' } }), HEAD).incomplete.join(), /mergeability unknown/);
  });

  test('AC9: conflicts, required and optional updates, approvals and computing are told apart', () => {
    const cls = (merge) => signals(snapshot({ merge }), HEAD).merge;
    assert.equal(cls({ state: 'conflict' }).class, 'conflict');
    assert.equal(cls({ state: 'update-required', behindBase: true }).class, 'update-required');
    assert.equal(cls({ state: 'mergeable', behindBase: true }).class, 'optional-update');
    assert.equal(cls({ state: 'blocked', behindBase: false, approval: { outstanding: true } }).approvalOutstanding, true);
    assert.equal(cls({ state: 'blocked', behindBase: false, approval: { outstanding: true } }).class, 'current');
    const computing = signals(snapshot({ merge: { state: 'computing', behindBase: null } }), HEAD);
    assert.equal(computing.merge.class, 'computing');
    assert.match(computing.pending.join(), /still computing mergeability/);
  });

  test('AC7, AC8: feedback is split into current bot items, human evidence, duplicates and stale items', () => {
    const result = signals(snapshot({
      feedback: [
        feedback('review-comment-1'),
        feedback('review-comment-2', { body: '**Possible  null dereference of `cart`.**', createdAt: '2026-12-16T11:05:00Z' }),
        feedback('review-comment-3', { revision: OLD }),
        feedback('review-comment-4', { resolved: true }),
        feedback('issue-comment-5', { kind: 'comment', revision: null, path: null, line: null, createdAt: '2026-12-16T09:00:00Z' }),
        feedback('issue-comment-6', { kind: 'comment', revision: null, path: null, line: null, author: { login: 'alice', type: 'human' }, body: 'Please also rename the cart module.' }),
      ],
    }), HEAD);
    assert.deepEqual(result.feedback.bot.map(({ id }) => id), ['review-comment-1']);
    assert.deepEqual(result.feedback.human.map(({ id }) => id), ['issue-comment-6']);
    assert.deepEqual(result.feedback.duplicates, [{ id: 'review-comment-2', of: 'review-comment-1' }]);
    assert.deepEqual(result.feedback.stale.map(({ id }) => id).sort(), ['issue-comment-5', 'review-comment-3', 'review-comment-4']);
  });

  test('F2: unpinned feedback is dated by instant, whatever UTC offset the head commit carries', () => {
    const result = signals(snapshot({
      head: { ref: 'feat-latency', sha: HEAD, committedAt: '2026-12-16T12:00:00.000+02:00' },
      feedback: [
        feedback('note-after', { revision: null, createdAt: '2026-12-16T10:30:00.000Z' }),
        feedback('note-before', { revision: null, body: 'Other.', createdAt: '2026-12-16T09:30:00.000Z' }),
      ],
    }), HEAD);
    assert.deepEqual(result.feedback.bot.map(({ id }) => id), ['note-after']);
    assert.deepEqual(result.feedback.stale.map(({ id }) => id), ['note-before']);
  });

  test('a malformed snapshot is named, field by field', () => {
    assert.deepEqual(validateSnapshot([]), ['not a JSON object']);
    const problems = validateSnapshot(snapshot({ format: 'other', checks: { status: 'maybe', items: [] }, feedback: [{ id: 'x', author: { type: 'robot' } }] }));
    assert.ok(problems.some((p) => p.startsWith('format is not')));
    assert.ok(problems.some((p) => p.startsWith('checks.status')));
    assert.ok(problems.some((p) => p.startsWith('feedback[0].author.type')));
    assert.throws(() => signals(snapshot({ gaps: null }), HEAD), /^Error: snapshot is malformed: gaps is not a list$/);
    assert.throws(() => signals(snapshot(), 'main'), /expected-head is not a revision/);
    assert.equal(sameRevision(HEAD, OLD), false);
  });

  test('the CLI prints the signals and fails a malformed snapshot with its reason', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-assess-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const good = join(dir, 'pr.json');
    writeFileSync(good, JSON.stringify(snapshot()));
    const ok = spawnSync(process.execPath, [SCRIPT, '--snapshot', good, '--expected-head', HEAD], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(ok.stdout).observedHead, HEAD);

    const bad = join(dir, 'bad.json');
    writeFileSync(bad, '{not json');
    const failed = spawnSync(process.execPath, [SCRIPT, '--snapshot', bad, '--expected-head', HEAD], { encoding: 'utf8' });
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /^snapshot is malformed/);

    const usage = spawnSync(process.execPath, [SCRIPT, '--snapshot', good], { encoding: 'utf8' });
    assert.equal(usage.status, 1);
    assert.match(usage.stderr, /usage:/);
  });
});
