import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';

import { addressLedger, assertVerdictsUnchanged, outcomeOf, parseBlocks } from '../../src/skills/sdlc/atomic/address-findings/scripts/address.mjs';
import { computeOutcome, parseLedger, renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';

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

  test('a decision-needed finding stays escalated until a settled answer is supplied', () => {
    const answered = [UPDATES[0], { id: 'F2', status: 'answered', reason: 'because' }];
    assert.throws(() => addressLedger(LEDGER, answered), /F2: is decision-needed, so its Status must be escalated/);
    const addressed = parseLedger(addressLedger(LEDGER, answered, ['F2']));
    assert.equal(addressed[1].status, 'answered');
    assert.equal(addressed[1].verdict, 'open');
  });

  // MEI-308 AC4: the implementer decides an unsettled choice and records it in the finding's reason.
  test('an (implementer) decision recorded in the reason settles a decision-needed finding', () => {
    const decided = (reason) => addressLedger(LEDGER, [UPDATES[0], { id: 'F2', status: 'fixed', reason }]);
    const addressed = parseLedger(decided('abc1234 caps the batch at 100; F2: Which limit? -> 100, per AC3 (implementer)'));
    assert.equal(addressed[1].status, 'fixed');
    assert.equal(addressed[1].verdict, 'open');

    assert.throws(() => decided('abc1234 caps the batch at 100'), /F2: is decision-needed/);
    assert.throws(() => decided('abc1234 caps it; F1: Which limit? -> 100, per AC3 (implementer)'), /F2: is decision-needed/);
    assert.throws(() => decided('abc1234 caps it; F2: Which limit? -> 100 (provisional)'), /F2: is decision-needed/);
    assert.throws(() => decided('abc1234 caps it; F2: Which limit? -> (implementer)'), /F2: is decision-needed/);
  });

  test('AC3: leaves every verdict and round as it was, and refuses a finding that is already closed', () => {
    const out = addressLedger(LEDGER, UPDATES);
    assertVerdictsUnchanged(LEDGER, out);
    assert.deepEqual(parseLedger(out).map((f) => [f.verdict, f.round]), [['open', 1], ['open', 1], ['closed', 1]]);
    assert.throws(() => addressLedger(LEDGER, [...UPDATES, { id: 'F3', status: 'answered', reason: 'x' }]), /F3: is not open/);
  });

  test('returning chosen findings to review answers only those, leaving the rest as they were', () => {
    const answered = [{ id: 'F1', status: 'answered', reason: 'Unsupported: names no criterion, safety rule or failing case; review to cite one' }];
    const out = parseLedger(addressLedger(LEDGER, answered, [], null, ['F1']));
    assert.deepEqual(out.map((f) => [f.id, f.status]), [['F1', 'answered'], ['F2', 'none'], ['F3', 'fixed']]);
    assert.equal(out.find((f) => f.id === 'F1').verdict, 'open', 'only review closes it');
    assert.throws(() => addressLedger(LEDGER, [], [], null, ['F1']), /F1: is open and was given no outcome/);
    assert.throws(() => addressLedger(LEDGER, [...answered, UPDATES[1]], [], null, ['F1']), /F2: is not one of --only F1/);
    assert.throws(() => addressLedger(LEDGER, answered, [], null, ['F1', 'F9']), /F9: --only names no open finding/);
    assert.throws(() => addressLedger(LEDGER, answered, [], null, ['F1', 'F3']), /F3: --only names no open finding/);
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

describe('the ledger outcome (MEI-248, AC2, AC3)', () => {
  test('AC2: a ledger whose outcome line disagrees with its findings is rejected, by apply and by validate', async () => {
    const wrong = LEDGER.replace('Outcome: decision needed', 'Outcome: accepted');
    assert.notEqual(wrong, LEDGER);
    assert.throws(() => parseBlocks(wrong), /Outcome: accepted does not match the findings, which give decision needed/);
    assert.throws(() => addressLedger(wrong, UPDATES), /does not match the findings/);

    const dir = await mkdtemp(join(tmpdir(), 'address-'));
    await writeFile(join(dir, 'wrong.md'), wrong);
    await assert.rejects(run('node', [CLI, 'validate', '--ledger', join(dir, 'wrong.md')]), (e) => e.code === 1 && /does not match/.test(e.stderr));
  });

  test('AC2: an outcome off the list or given twice is rejected', () => {
    assert.throws(() => parseBlocks(LEDGER.replace('decision needed', 'maybe')), /Outcome must be one of/);
    assert.throws(() => parseBlocks(LEDGER.replace('Outcome: decision needed', 'Outcome: decision needed\nOutcome: decision needed')), /Outcome appears twice/);
  });

  test('the addressed ledger keeps the outcome line, and review-change parses it', () => {
    const out = addressLedger(LEDGER, UPDATES);
    assert.match(out, /<!-- katana:review-ledger:v1 -->\n\nOutcome: decision needed\n/);
    assert.equal(parseLedger(out).length, 3);
  });

  test('AC3: a ledger written before the outcome line is still addressed, and comes out with the line', () => {
    const legacy = LEDGER.replace(/^Outcome: .*\n\n/m, '');
    assert.ok(!legacy.includes('Outcome:'));
    const out = addressLedger(legacy, UPDATES);
    assert.match(out, /\nOutcome: decision needed\n/);
    assert.equal(parseLedger(out).length, 3);
  });

  test('both scripts compute the same outcome, whatever the findings', () => {
    const cases = [
      [],
      [finding('F1', { severity: 'Nit' })],
      [finding('F1')],
      [finding('F1', { severity: 'Nit', decisionNeeded: true })],
      [finding('F1', { decisionNeeded: true, verdict: 'closed', status: 'fixed', reason: 'abc1234 x' })],
    ];
    for (const findings of cases) {
      assert.equal(outcomeOf(parseBlocks(renderLedger(findings))), computeOutcome(findings));
    }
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

describe('MEI-334 AC7-AC9: attempt budget recovery across retries and replacement IDs', () => {
  test('AC7, AC8: after two failed attempts, a retry or resumed worker has one attempt left, even under a replacement ID', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'address-attempts-'));
    const ledgerPath = join(dir, 'ledger.md');
    const historyPath = join(dir, 'attempts.md');

    // F5 replaces F2 under the same violated rule (CODING_STANDARDS.md JSDoc on exported functions); F6 is a fresh unrelated class.
    const currentLedger = renderLedger([
      finding('F5', {
        axis: 'Standards',
        location: 'src/preview-grouped.mjs:1',
        summary: 'New grouped preview export lacks JSDoc.',
        evidence: 'Exported function misses JSDoc required by CODING_STANDARDS.md.',
      }),
      finding('F6', {
        axis: 'Correctness',
        location: 'src/math.mjs:4',
        summary: 'Clamp ignores negative min.',
        evidence: 'AC1 requires returning min when value < min.',
      }),
    ]);
    await writeFile(ledgerPath, currentLedger);
    await writeFile(historyPath, [
      '# Review attempts', '',
      '## Attempts', '',
      '### Cycle 2 · Attempt 1 · CODING_STANDARDS.md: JSDoc on exported functions',
      '- IDs: F2',
      '- Owners: single',
      '- Approach: Add inline JSDoc to src/preview.mjs',
      '- Result: failed',
      '- Check: node --test "test/*.test.mjs" (fail)',
      '- Commit: none',
      '- Evidence: targeted check failed', '',
      '### Cycle 2 · Attempt 2 · CODING_STANDARDS.md: JSDoc on exported functions',
      '- IDs: F2',
      '- Owners: single',
      '- Approach: Add wrapper helper with JSDoc',
      '- Result: failed',
      '- Check: node --test "test/*.test.mjs" (fail)',
      '- Commit: none',
      '- Evidence: wrapper changed import path', '',
    ].join('\n'));

    const res = await run('node', [CLI, 'attempts', '--ledger', ledgerPath, '--history', historyPath, '--cycle', '2']);
    const data = JSON.parse(res.stdout);
    assert.equal(data.cycle, 2);
    assert.equal(data.limit, 3);
    assert.equal(data.findings.F5.used, 2, 'replacement ID F5 inherits 2 consumed attempts for the same violated rule');
    assert.equal(data.findings.F5.remaining, 1);
    assert.equal(data.findings.F5.exhausted, false);
    assert.equal(data.findings.F5.requiresMateriallyDifferent, true);
    assert.equal(data.findings.F6.used, 0, 'unrelated class starts with full budget of 3');
    assert.equal(data.findings.F6.remaining, 3);
  });

  test('AC9: flags exhaustion at 3 attempts, requires materially different approach in later cycle, and surfaces scope conflict', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'address-exhaust-'));
    const ledgerPath = join(dir, 'ledger.md');
    const historyPath = join(dir, 'attempts.md');

    await writeFile(ledgerPath, renderLedger([
      finding('F1', { evidence: 'Violates AC2 stable ID lookup.' }),
      finding('F2', { evidence: 'Conflicts with ADR-002 frozen signature.' }),
    ]));
    await writeFile(historyPath, [
      '# Review attempts', '',
      '## Attempts', '',
      '### Cycle 1 · Attempt 1 · AC2 stable ID lookup',
      '- IDs: F1', '- Owners: single', '- Approach: switch to map', '- Result: failed', '- Check: npm test (fail)', '- Commit: none', '- Evidence: failed 1', '',
      '### Cycle 1 · Attempt 2 · AC2 stable ID lookup',
      '- IDs: F1', '- Owners: single', '- Approach: normalize string keys', '- Result: failed', '- Check: npm test (fail)', '- Commit: none', '- Evidence: failed 2', '',
      '### Cycle 1 · Attempt 3 · AC2 stable ID lookup',
      '- IDs: F1', '- Owners: single', '- Approach: dual index lookup', '- Result: escalated', '- Check: npm test (fail)', '- Commit: none', '- Evidence: exhausted in cycle 1', '',
      '### Cycle 2 · Attempt 1 · ADR-002 frozen signature',
      '- IDs: F2', '- Owners: single', '- Approach: overload parameter', '- Result: scope-conflict', '- Check: npm test (fail)', '- Commit: none', '- Evidence: requires breaking ADR-002', '',
    ].join('\n'));

    // Cycle 1 shows F1 exhausted (3 used, 0 remaining)
    const c1 = JSON.parse((await run('node', [CLI, 'attempts', '--ledger', ledgerPath, '--history', historyPath, '--cycle', '1'])).stdout);
    assert.equal(c1.findings.F1.used, 3);
    assert.equal(c1.findings.F1.remaining, 0);
    assert.equal(c1.findings.F1.exhausted, true);

    // Cycle 2 grants a fresh 3-attempt cycle budget for F1 but flags previouslyExhausted + requiresMateriallyDifferent,
    // and marks F2 as scopeConflict.
    const c2 = JSON.parse((await run('node', [CLI, 'attempts', '--ledger', ledgerPath, '--history', historyPath, '--cycle', '2'])).stdout);
    assert.equal(c2.findings.F1.used, 0);
    assert.equal(c2.findings.F1.remaining, 3);
    assert.equal(c2.findings.F1.previouslyExhausted, true);
    assert.equal(c2.findings.F1.requiresMateriallyDifferent, true);
    assert.equal(c2.findings.F1.priorApproaches.length, 3);
    assert.equal(c2.findings.F2.scopeConflict, true);
  });

  test('an expansion attempt is recorded and counted, but is no scope conflict: the caller pauses instead', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'katana-address-expansion-'));
    const ledgerPath = join(dir, 'ledger.md');
    const historyPath = join(dir, 'attempts.md');
    await writeFile(ledgerPath, renderLedger([finding('F2', { evidence: 'A reviewer wording outside the listed phrases is not approved.' })]));
    await writeFile(historyPath, [
      '# Review attempts', '', '## Attempts', '',
      '### Cycle 1 · Attempt 1 · reply wording',
      '- IDs: F2', '- Owners: single', '- Approach: none: the only fix found classifies free-form replies', '- Result: expansion',
      '- Check: none', '- Commit: none', '- Evidence: AC1 lists four phrases; F2 cites a fifth wording', '',
    ].join('\n'));
    const c1 = JSON.parse((await run('node', [CLI, 'attempts', '--ledger', ledgerPath, '--history', historyPath, '--cycle', '1'])).stdout);
    assert.equal(c1.findings.F2.used, 1);
    assert.equal(c1.findings.F2.scopeConflict, false);
  });

  test('AC8: rejects malformed or missing history rather than inferring unused budget', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'address-bad-hist-'));
    const ledgerPath = join(dir, 'ledger.md');
    const historyPath = join(dir, 'attempts.md');
    await writeFile(ledgerPath, renderLedger([finding('F1')]));

    await assert.rejects(
      run('node', [CLI, 'attempts', '--ledger', ledgerPath, '--history', historyPath, '--cycle', '1']),
      (e) => e.code === 1 && /ENOENT|history/i.test(e.stderr),
    );

    await writeFile(historyPath, [
      '## Attempts', '',
      '### Cycle 1 · Attempt 4 · Off-by-one',
      '- IDs: F1', '- Owners: single', '- Approach: x', '- Result: failed', '- Check: npm test (fail)', '- Commit: none', '- Evidence: over cap', '',
    ].join('\n'));
    await assert.rejects(
      run('node', [CLI, 'attempts', '--ledger', ledgerPath, '--history', historyPath, '--cycle', '1']),
      (e) => e.code === 1 && /Attempt 4|1\.\.3|exceeds/i.test(e.stderr),
    );

    // Corrupt attempt heading inside ## Attempts must also fail rather than inferring unused budget
    await writeFile(historyPath, '## Attempts\n\n### Bad Heading\n- IDs: F1\n', 'utf8');
    await assert.rejects(
      run('node', [CLI, 'attempts', '--ledger', ledgerPath, '--history', historyPath, '--cycle', '1']),
      (e) => e.code === 1 && /malformed attempt heading/i.test(e.stderr),
    );
  });

  test('review fixes: supports inline history, transitive recurrence chains (F1->F2->F3), scope-conflict without prior attempts, and passing attempt without forcing materially different', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'address-chain-'));
    const ledgerPath = join(dir, 'ledger.md');
    await writeFile(ledgerPath, renderLedger([
      finding('F3', { summary: 'Third hop variant', evidence: 'Still fails check.' }),
      finding('F8', { summary: 'Signature freeze', evidence: 'Conflicts with frozen API signature.' }),
    ]));
    const inlineHistory = [
      '# Review attempts', '',
      '## Attempts', '',
      '### Cycle 3 · Attempt 1 · Stable key rule',
      '- IDs: F1', '- Owners: shop-web', '- Approach: fix web key', '- Result: passed', '- Check: npm test (pass)', '- Commit: 1234567', '- Evidence: passed in shop-web', '',
      '## Reassessment cycle 2',
      '- Status: recurrence', '',
      '### Recurrence · Stable key rule',
      '- Prior: F1', '- Current: F2', '',
      '## Reassessment cycle 3',
      '- Status: recurrence', '',
      '### Recurrence · Stable key rule',
      '- Prior: F2', '- Current: F3', '',
      '## Reassessment cycle 3',
      '- Status: scope-conflict',
      '- Class: frozen API signature',
      '- Conflict: breaks ADR-002',
      '- Evidence: incompatible', '',
    ].join('\n');

    const res = await run('node', [CLI, 'attempts', '--ledger', ledgerPath, '--history', inlineHistory, '--cycle', '3']);
    const data = JSON.parse(res.stdout);
    assert.equal(data.findings.F3.used, 1, 'F3 inherits F1 attempt transitively via F1->F2->F3');
    assert.equal(data.findings.F3.remaining, 2);
    assert.equal(data.findings.F3.requiresMateriallyDifferent, false, 'passing attempt in another repo does not force a materially different approach');
    assert.equal(data.findings.F8.scopeConflict, true, 'scope-conflict reassessment without prior attempts is detected via class matching');
  });
});
