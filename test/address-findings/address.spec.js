import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';

import { addressLedger, assertVerdictsUnchanged } from '../../src/skills/sdlc/atomic/address-findings/scripts/address.mjs';
import { parseLedger, renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';

// address-findings' ledger script (MEI-217, AC1-AC3).

const CLI = new URL('../../src/skills/sdlc/atomic/address-findings/scripts/address.mjs', import.meta.url).pathname;
const run = promisify(execFile);

// Runs the CLI with `input` on stdin; rejects with the exit code and stderr on failure.
const runWithStdin = (args, input) =>
  new Promise((resolve, reject) => {
    const child = spawn('node', [CLI, ...args]);
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('close', (code) => (code === 0 ? resolve() : reject({ code, stderr })));
    child.stdin.end(input);
  });

const finding = (id, extra = {}) => ({
  id,
  axis: 'Correctness',
  severity: 'Important',
  decisionNeeded: false,
  location: 'src/a.js:12',
  summary: 'Off-by-one.',
  evidence: 'i < items.length - 1',
  status: 'none',
  reason: '',
  verdict: 'open',
  round: 1,
  ...extra,
});

const LEDGER = renderLedger([
  finding('F1'),
  finding('F2', { decisionNeeded: true }),
  finding('F3', { status: 'fixed', reason: 'abc1234 done', verdict: 'closed', round: 1 }),
]);

const UPDATES = [
  { id: 'F1', status: 'fixed', reason: 'abc1234 loop now reads the last item' },
  { id: 'F2', status: 'escalated', reason: 'two fixes differ in behaviour' },
];

describe('address-findings ledger script', () => {
  test('AC1: gives each open finding a Status and a Reason, in a ledger review-change reads', () => {
    const out = parseLedger(addressLedger(LEDGER, UPDATES));
    assert.deepEqual(out.slice(0, 2).map((f) => [f.status, f.reason]), [
      ['fixed', 'abc1234 loop now reads the last item'],
      ['escalated', 'two fixes differ in behaviour'],
    ]);
  });

  test('AC1: fails when an open finding is given no outcome, an empty reason or a fix with no commit', () => {
    assert.throws(() => addressLedger(LEDGER, UPDATES.slice(0, 1)), /F2: is open and was given no outcome/);
    assert.throws(() => addressLedger(LEDGER, [{ ...UPDATES[0], reason: ' ' }, UPDATES[1]]), /F1: Reason must not be empty/);
    assert.throws(() => addressLedger(LEDGER, [{ ...UPDATES[0], reason: 'fixed it' }, UPDATES[1]]), /F1: .*fix commit/);
  });

  test('AC2: a decision-needed finding can only be escalated', () => {
    const answered = [UPDATES[0], { id: 'F2', status: 'answered', reason: 'because' }];
    assert.throws(() => addressLedger(LEDGER, answered), /F2: is decision-needed, so its Status must be escalated/);
  });

  test('AC3: leaves every verdict and round as it was, and refuses a finding that is already closed', () => {
    const out = addressLedger(LEDGER, UPDATES);
    assertVerdictsUnchanged(LEDGER, out);
    assert.deepEqual(parseLedger(out).map((f) => [f.verdict, f.round]), [['open', 1], ['open', 1], ['closed', 1]]);
    assert.throws(() => addressLedger(LEDGER, [...UPDATES, { id: 'F3', status: 'answered', reason: 'x' }]), /F3: is not open/);
  });

  test('AC3: the check names a changed verdict', () => {
    assert.throws(() => assertVerdictsUnchanged(LEDGER, LEDGER.replace('- Verdict: open', '- Verdict: closed')), /F1: Verdict changed/);
  });

  test('the CLI writes the ledger, or exits 1 naming the finding', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'address-'));
    await writeFile(join(dir, 'in.md'), LEDGER);
    await runWithStdin(['apply', '--ledger', join(dir, 'in.md'), '--output', join(dir, 'out.md')], JSON.stringify(UPDATES));
    assert.match(await readFile(join(dir, 'out.md'), 'utf8'), /- Status: escalated/);

    await assert.rejects(
      runWithStdin(['apply', '--ledger', join(dir, 'in.md'), '--output', join(dir, 'x.md')], JSON.stringify(UPDATES.slice(0, 1))),
      (error) => error.code === 1 && /F2/.test(error.stderr),
    );
  });
});

describe('address-findings validate', () => {
  test('passes a ledger with open findings and fails a malformed one', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'address-'));
    await writeFile(join(dir, 'ok.md'), LEDGER);
    await writeFile(join(dir, 'bad.md'), LEDGER.replace('- Axis: Correctness\n', ''));
    const ok = await run('node', [CLI, 'validate', '--ledger', join(dir, 'ok.md')]);
    assert.match(ok.stdout, /ok: 3 finding/);
    await assert.rejects(run('node', [CLI, 'validate', '--ledger', join(dir, 'bad.md')]), (e) => e.code === 1 && /F1: missing Axis/.test(e.stderr));
  });
});
