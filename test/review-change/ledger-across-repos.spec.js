import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  checkHandoffStamp,
  checkLedgerChange,
  parseLedger,
  renderLedger,
} from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';

// review-change's ledger across repos (MEI-303 AC3): each finding names the repo that owns it and the
// revision it was confirmed at, so two findings at the same relative path in different repos stay
// apart, and fixes and rechecks go to the owner.

const WEB = 'a'.repeat(40);
const API = 'b'.repeat(40);

const finding = (id, repo, revision, extra = {}) => ({
  id,
  axis: 'Correctness',
  severity: 'Important',
  decisionNeeded: false,
  repo,
  revision,
  location: 'src/api.mjs:3',
  summary: `${repo} breaks the order contract.`,
  evidence: 'Reads `total` while the provider now sends `amount`.',
  status: 'none',
  reason: '',
  verdict: 'open',
  round: 1,
  ...extra,
});

describe('a ledger across repos', () => {
  test('findings at the same relative path in two repos round-trip with their owner and revision', () => {
    const findings = [finding('F1', 'shop-web', WEB), finding('F2', 'orders-api', API)];
    const markdown = renderLedger(findings);
    assert.match(markdown, /## F1\n- Axis: Correctness\n- Severity: Important\n- Decision needed: no\n- Repo: shop-web\n- Revision: a{40}\n- Location: src\/api\.mjs:3/);
    assert.deepEqual(parseLedger(markdown), findings);
  });

  test('a single-repo ledger carries no Repo or Revision line, exactly as before', () => {
    const { repo, revision, ...single } = finding('F1');
    const markdown = renderLedger([single]);
    assert.doesNotMatch(markdown, /Repo:|Revision:/);
    assert.deepEqual(parseLedger(markdown), [single]);
  });

  test('a finding with a repo needs a full revision, and a revision needs a repo', () => {
    assert.throws(() => renderLedger([finding('F1', 'shop-web', 'abc123')]), /F1: Revision must be a full commit SHA/);
    assert.throws(() => renderLedger([finding('F1', undefined, WEB)]), /F1: Repo must be/);
    assert.throws(() => renderLedger([finding('F1', 'shop web', WEB)]), /F1: Repo must be/);
  });

  test('a ledger names the owning repo on every finding or on none', () => {
    const { repo, revision, ...single } = finding('F2');
    assert.throws(() => renderLedger([finding('F1', 'shop-web', WEB), single]), /F2: Repo must be named on every finding/);
  });

  test('a later round may not move a finding to another repo or revision', () => {
    const before = [finding('F1', 'shop-web', WEB)];
    const moved = [finding('F1', 'orders-api', WEB, { status: 'fixed', reason: '1234567 renamed' })];
    assert.match(checkLedgerChange(before, moved, 'implementer').problems.join('\n'), /F1: Repo changed/);
    const rewound = [finding('F1', 'shop-web', API, { verdict: 'closed', round: 2 })];
    assert.match(checkLedgerChange(before, rewound, 'review').problems.join('\n'), /F1: Revision changed/);
  });
});

describe('checkHandoffStamp', () => {
  const handoff = [
    '# Build handoff', '', 'Item: SHOP-12', 'Outcome: pass', '',
    '## Changed repos', '', '| Repo | Base | Head | Status | Mutation | Report |', '|---|---|---|---|---|---|',
    `| shop-web | ${'1'.repeat(40)} | ${WEB} | pass | not configured | \`/r/web.md\` |`,
    `| orders-api | ${'2'.repeat(40)} | ${API} | pass | not configured | \`/r/api.md\` |`, '',
    '## Unchanged repos', '', '| Repo | Revision |', '|---|---|', '',
    '## Checks', '', '| Repo | Command | Exit | Result |', '|---|---|---|---|', '',
  ].join('\n');
  const report = (apiRevision) => [
    '# Verification report', '', `Commit: ${'c'.repeat(40)}`, '',
    '## Participants', '| Repository | Role | Base | Revision | Checkout |', '|---|---|---|---|---|',
    `| shop-web | changed | ${'1'.repeat(40)} | ${WEB} | pinned |`,
    `| orders-api | changed | ${'2'.repeat(40)} | ${apiRevision} | pinned |`, '',
    '## Evidence', '| Criterion | Result | Where |', '|---|---|---|', '| AC1 | evidence | x |', '',
  ].join('\n');

  test('passes when the integrated report tested every changed repo at its handed-off head', () => {
    assert.deepEqual(checkHandoffStamp(report(API), handoff), { ok: true, commit: 'c'.repeat(40) });
  });

  test('fails naming the repo the report tested at another revision', () => {
    const result = checkHandoffStamp(report('d'.repeat(40)), handoff);
    assert.equal(result.ok, false);
    assert.match(result.message, /orders-api: report tested d{40}, handoff head b{40}/);
  });

  test('fails when the report has no participants table', () => {
    assert.match(checkHandoffStamp(`Commit: ${'c'.repeat(40)}\n`, handoff).message, /no Participants/);
  });
});
