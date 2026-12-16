import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test, { describe } from 'node:test';

import { parseLedger, renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';

const script = fileURLToPath(new URL(
  '../../src/skills/sdlc/flows/implement-issue/scripts/rounds.mjs', import.meta.url,
));
const repoFactsScript = fileURLToPath(new URL(
  '../../src/skills/sdlc/flows/implement-issue/scripts/repo-facts.mjs', import.meta.url,
));
const evidenceRisk = fileURLToPath(new URL(
  '../../src/skills/sdlc/atomic/open-pr/scripts/evidence-risk.mjs', import.meta.url,
));
const sha = '0123456789abcdef0123456789abcdef01234567';

test('the fix budget survives an interrupted cycle and allows no fourth cycle', (t) => {
  const run = mkdtempSync(join(tmpdir(), 'katana-rounds-'));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  const call = (command, ...args) => spawnSync(process.execPath, [script, command, run, ...args], {
    encoding: 'utf8',
  });
  const read = (command, ...args) => {
    const result = call(command, ...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };

  assert.deepEqual(read('status'), { completed: null, active: null, remaining: 3 });
  assert.deepEqual(read('begin', '0', sha), {
    completed: null, active: { round: 0, commit: sha }, remaining: 3,
  });
  read('complete', '0', sha);
  read('begin', '1', sha);
  assert.deepEqual(read('status'), {
    completed: { round: 0, commit: sha }, active: { round: 1, commit: sha }, remaining: 2,
  });
  assert.notEqual(call('begin', '2', sha).status, 0);
  read('complete', '1', sha);
  read('begin', '2', sha);
  read('complete', '2', sha);
  read('begin', '3', sha);
  assert.deepEqual(read('complete', '3', sha), {
    completed: { round: 3, commit: sha }, active: null, remaining: 0,
  });
  assert.match(call('begin', '4', sha).stderr, /limit/);
});

test('MEI-291 AC4: a mapped feature fail routes through fix cycles and stops before publication when unresolved; gaps alone open a draft PR with warning', (t) => {
  const run = mkdtempSync(join(tmpdir(), 'katana-route-'));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  const call = (command, ...args) => spawnSync(process.execPath, [script, command, run, ...args], {
    encoding: 'utf8',
  });
  const read = (command, ...args) => {
    const result = call(command, ...args);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };

  const acceptedLedger = join(run, 'ledger.md');
  writeFileSync(acceptedLedger, '# Review ledger\n\n<!-- katana:review-ledger:v1 -->\n\nOutcome: accepted\n', 'utf8');

  const failingReport = join(run, 'verification-fail.md');
  writeFileSync(
    failingReport,
    [
      '# Verification report',
      '',
      `Commit: ${sha}`,
      '',
      '## Checks',
      '| Command | Exit | Result |',
      '|---|---|---|',
      '| `npm test` | 0 | pass |',
      'Checks left changes: none',
      '',
      '## Evidence',
      `Evidence: ${join(run, 'evidence')}`,
      '| Criterion | Result | Where |',
      '|---|---|---|',
      `| AC1 (R10) | evidence | orders-export/expired-session · HTTP 401 · \`${join(run, 'evidence/a.txt')}\` · commit ${sha} |`,
      `| Feature: cli-summary/summary-counts | fail | shared dependency src/seed.mjs changed · Expected Orders: 2 \\| Paid: 1, got Orders: 0 · \`${join(run, 'evidence/b.txt')}\` · commit ${sha} |`,
      '',
    ].join('\n'),
    'utf8',
  );

  // Round 0 completes with mapped feature fail -> must route to fix-cycle 1
  read('begin', '0', sha);
  read('complete', '0', sha);
  const r0 = read('route', '--verification', failingReport, '--ledger', acceptedLedger);
  assert.equal(r0.action, 'fix-cycle');
  assert.equal(r0.nextRound, 1);
  assert.ok(r0.failures.some((f) => /Feature: cli-summary\/summary-counts/.test(f)));

  // Exhaust all 3 fix cycles with mapped fail still unresolved -> stop before publication
  for (const n of ['1', '2', '3']) {
    read('begin', n, sha);
    read('complete', n, sha);
  }
  const r3 = read('route', '--verification', failingReport, '--ledger', acceptedLedger);
  assert.equal(r3.action, 'stop-before-publish');
  assert.equal(r3.remaining, 0);
  assert.ok(r3.failures.some((f) => /Feature: cli-summary\/summary-counts/.test(f)));

  // When failure is resolved and only a gap remains -> open-pr as a draft and evidence-risk.mjs names the gap
  const gapOnlyReport = join(run, 'verification-gap.md');
  writeFileSync(
    gapOnlyReport,
    failingReport
      ? readFileSync(failingReport, 'utf8').replace(
          `| Feature: cli-summary/summary-counts | fail | shared dependency src/seed.mjs changed · Expected Orders: 2 \\| Paid: 1, got Orders: 0 · \`${join(run, 'evidence/b.txt')}\` · commit ${sha} |`,
          `| Feature: orders-export/filtered-csv | gap | shared dependency src/seed.mjs changed · Missing ORDERS_API_TOKEN · commit ${sha} |`,
        )
      : '',
    'utf8',
  );
  const rGap = read('route', '--verification', gapOnlyReport, '--ledger', acceptedLedger);
  assert.equal(rGap.action, 'open-pr');
  assert.equal(rGap.draft, 'yes');
  assert.deepEqual(rGap.failures, []);
  assert.ok(rGap.gaps.some((g) => /Feature: orders-export\/filtered-csv/.test(g)));

  const riskRes = spawnSync(process.execPath, [evidenceRisk, '--verification', gapOnlyReport], { encoding: 'utf8' });
  assert.equal(riskRes.status, 0, riskRes.stderr);
  assert.match(riskRes.stdout, /Feature: orders-export\/filtered-csv — shared dependency src\/seed\.mjs changed · Missing ORDERS_API_TOKEN/);

  // Cross-repo contract failure or failed mutation run also blocks publication
  const failedCoverage = join(run, 'coverage-fail.md');
  writeFileSync(
    failedCoverage,
    `Commit: ${sha}\n\n## Cross-repo\n| Contract | Result | Where |\n|---|---|---|\n| Orders API · billing | fail | Breaking field removal |\n`,
    'utf8',
  );
  const rContractFail = read('route', '--verification', gapOnlyReport, '--ledger', acceptedLedger, '--coverage', failedCoverage);
  assert.equal(rContractFail.action, 'stop-before-publish');
  assert.ok(rContractFail.failures.some((f) => /contract failed: Orders API/.test(f)));

  const failedMutationReport = join(run, 'mutation-fail.md');
  writeFileSync(
    failedMutationReport,
    readFileSync(gapOnlyReport, 'utf8') + '\n## Mutation\nMutation run: failed\n',
    'utf8',
  );
  const rMutationFail = read('route', '--verification', failedMutationReport, '--ledger', acceptedLedger);
  assert.equal(rMutationFail.action, 'stop-before-publish');
  assert.ok(rMutationFail.failures.some((f) => /mutation run failed/.test(f)));
});

test('one publication decision: ready for review only with complete evidence and an accepted review, withheld on any failure', (t) => {
  const run = mkdtempSync(join(tmpdir(), 'katana-publish-'));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  const read = (...args) => {
    const result = spawnSync(process.execPath, [script, ...args.slice(0, 1), run, ...args.slice(1)], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  const file = (name, text) => {
    const path = join(run, name);
    writeFileSync(path, text, 'utf8');
    return path;
  };
  const report = (rows, check = '| `npm test` | 0 | pass |') => file(`report-${rows.length}-${check.length}.md`, [
    '# Verification report', '', `Commit: ${sha}`, '',
    '## Checks', '| Command | Exit | Result |', '|---|---|---|', check, 'Checks left changes: none', '',
    '## Evidence', `Evidence: ${join(run, 'evidence')}`, '| Criterion | Result | Where |', '|---|---|---|', ...rows, '',
  ].join('\n'));
  const ledger = (outcome, findings = '') => file(`ledger-${outcome.replace(' ', '-')}.md`,
    `# Review ledger\n\n<!-- katana:review-ledger:v1 -->\n\nOutcome: ${outcome}\n${findings}`);
  read('begin', '0', sha);
  read('complete', '0', sha);

  const complete = report([
    `| AC1 | evidence | journey · \`${join(run, 'evidence/a.txt')}\` · commit ${sha} |`,
    '| AC2 | not user-visible | |',
  ]);
  const ready = read('route', '--verification', complete, '--ledger', ledger('accepted'));
  assert.equal(ready.action, 'open-pr');
  assert.equal(ready.draft, 'no', 'complete evidence and an accepted review open the PR ready for review');
  assert.deepEqual([ready.failures, ready.gaps], [[], []]);

  const unreviewed = read('route', '--verification', complete);
  assert.deepEqual([unreviewed.action, unreviewed.draft], ['open-pr', 'yes'], 'without an accepted review the PR is never ready for review');

  const gap = read('route', '--verification', report([`| AC1 | gap | no staging token · commit ${sha} |`]), '--ledger', ledger('accepted'));
  assert.deepEqual([gap.action, gap.draft, gap.gaps], ['open-pr', 'yes', [`AC1: no staging token · commit ${sha}`]]);

  const failedCheck = read('route', '--verification', report([`| AC1 | gap | no staging token · commit ${sha} |`], '| `npm test` | 1 | fail |'), '--ledger', ledger('accepted'));
  assert.notEqual(failedCheck.action, 'open-pr', 'a failed check withholds publication');
  assert.equal(failedCheck.draft, undefined);

  const blocking = read('route', '--verification', complete, '--ledger', ledger('revision needed'));
  assert.notEqual(blocking.action, 'open-pr', 'a blocking finding withholds publication');
  assert.ok(blocking.failures.includes('review ledger outcome: revision needed'));
});

test('an unresolved independent claim stops publication at cycle three and names the attempted correction', (t) => {
  const run = mkdtempSync(join(tmpdir(), 'katana-rounds-blockers-'));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  const call = (...[command, ...args]) => {
    const result = spawnSync(process.execPath, [script, command, run, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  };
  for (const round of ['0', '1', '2', '3']) {
    call('begin', round, sha);
    call('complete', round, sha);
  }
  const verification = join(run, 'verification.md');
  const ledger = join(run, 'ledger.md');
  const finding = {
    axis: 'Correctness', severity: 'Important', decisionNeeded: false, location: 'src/index.mjs:2',
    evidence: 'Observed after rename.', round: 1,
  };
  writeFileSync(verification, `Commit: ${sha}\n`);
  writeFileSync(ledger, renderLedger([
    { ...finding, id: 'F1', summary: 'Lookup by position', status: 'fixed', reason: 'abcdef1 use stable key', verdict: 'closed' },
    { ...finding, id: 'F2', summary: 'No result for unknown key', status: 'escalated', reason: 'Targeted test failed after fallback', verdict: 'open' },
  ]));
  const result = call('route', '--verification', verification, '--ledger', ledger);
  assert.equal(result.action, 'stop-before-publish');
  assert.equal(result.remaining, 0);
  assert.deepEqual(result.blockers, [{
    id: 'F2', summary: 'No result for unknown key', status: 'escalated', reason: 'Targeted test failed after fallback',
  }]);
});

test('MEI-291 AC9: implement-issue resolves Verification: and preserves it when recording missing repo facts', (t) => {
  const repo = mkdtempSync(join(tmpdir(), 'katana-repofacts-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));

  const agentsPath = join(repo, 'AGENTS.md');
  writeFileSync(
    agentsPath,
    [
      '# App',
      '',
      '<!-- katana-skills:start -->',
      '## Katana skills',
      '',
      '### Implementation',
      '',
      'Verification: custom/verify-pack',
      'Formal model: TLA+',
      '<!-- katana-skills:end -->',
      '',
    ].join('\n'),
    'utf8',
  );

  // Read resolves Verification: so implement-issue can pass verification-map to verify-change
  const readBefore = spawnSync(process.execPath, [repoFactsScript, 'read', '--repo', repo], { encoding: 'utf8' });
  assert.equal(readBefore.status, 0, readBefore.stderr);
  const before = JSON.parse(readBefore.stdout);
  assert.equal(before.verification, 'custom/verify-pack');
  assert.equal(before.verificationMap, join(repo, 'custom/verify-pack'));
  assert.equal(before.checks, null);

  // Record missing Checks:, E2E:, Mutation: while preserving existing Verification: and Formal model:
  const rec = spawnSync(
    process.execPath,
    [repoFactsScript, 'record', '--repo', repo, '--checks', '`npm test`', '--e2e', 'none', '--mutation', 'none'],
    { encoding: 'utf8' },
  );
  assert.equal(rec.status, 0, rec.stderr);

  const updatedText = readFileSync(agentsPath, 'utf8');
  assert.match(updatedText, /^Verification: custom\/verify-pack$/m);
  assert.match(updatedText, /^Formal model: TLA\+$/m);
  assert.match(updatedText, /^Checks: `npm test`$/m);
  assert.match(updatedText, /^E2E: none$/m);
  assert.match(updatedText, /^Mutation: none$/m);

  // Re-reading still returns the preserved Verification: path
  const readAfter = spawnSync(process.execPath, [repoFactsScript, 'read', '--repo', repo], { encoding: 'utf8' });
  assert.equal(readAfter.status, 0, readAfter.stderr);
  const after = JSON.parse(readAfter.stdout);
  assert.equal(after.verification, 'custom/verify-pack');
  assert.equal(after.verificationMap, join(repo, 'custom/verify-pack'));
  assert.equal(after.checks, '`npm test`');

  // Verification: none resolves verificationMap to null
  writeFileSync(
    agentsPath,
    updatedText.replace('Verification: custom/verify-pack', 'Verification: none'),
    'utf8',
  );
  const readNone = spawnSync(process.execPath, [repoFactsScript, 'read', '--repo', repo], { encoding: 'utf8' });
  assert.equal(readNone.status, 0, readNone.stderr);
  assert.equal(JSON.parse(readNone.stdout).verificationMap, null);
});

// MEI-327 AC3: the flow withholds the verifier's handoff until check-change's report is clean and passing
// at the pinned commit. A budget-blocked eval stays an explicit gap and never withholds it.
const checksReport = ({ commit = sha, checks = [['npm test', 0, 'pass']], left = 'none', mutation = null, evidence = null } = {}) => [
  '# Verification report', '', `Commit: ${commit}`, 'Branch: feat-x', 'Base:   main', '',
  '## Checks', '| Command | Exit | Result |', '|---|---|---|',
  ...checks.map(([command, exit, result]) => `| \`${command}\` | ${exit} | ${result} |`),
  `Checks left changes: ${left}`, '',
  '## Mutation', ...(mutation ?? ['Surviving mutants: not recorded']), '',
  '## Evidence', ...(evidence ?? ['Evidence: off']), '',
].join('\n');

describe('ready: the handoff guard', () => {
  const ready = (t, report, commit = sha) => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-ready-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, 'checks-0.md');
    writeFileSync(path, report);
    const result = spawnSync(process.execPath, [script, 'ready', path, '--commit', commit], { encoding: 'utf8' });
    return { status: result.status, stderr: result.stderr, json: result.stdout ? JSON.parse(result.stdout) : null };
  };

  test('a clean, passing report at the pinned commit is ready', (t) => {
    const res = ready(t, checksReport({ mutation: ['Mutation command: npx stryker run', `Mutation base: ${sha}`, 'Mutation run: completed', 'Surviving mutants: none'] }));
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(res.json, { ready: true, commit: sha, reasons: [], gaps: [] });
  });

  test('a budget-blocked eval is a gap, not a reason to withhold', (t) => {
    const res = ready(t, checksReport({ evidence: ['Evidence: <run>/build-evidence-0', '| Criterion | Result | Where |', '|---|---|---|', '| AC1 | gap | eval budget: estimate $4.10 over the $2 cap |'] }));
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(res.json.gaps, ['AC1: eval budget: estimate $4.10 over the $2 cap']);
  });

  const withheld = [
    ['a failed check', { checks: [['npm test', 1, 'fail']] }, /check failed: npm test \(exit 1\)/],
    ['tooling that dirtied the checkout', { left: 'src/gen.js' }, /checks left changes: src\/gen.js/],
    ['a failed mutation run', { mutation: ['Mutation command: npx stryker run', `Mutation base: ${sha}`, 'Mutation run: failed'] }, /mutation run failed/],
    ['a configured mutation run that never completed', { mutation: ['Mutation command: npx stryker run', `Mutation base: ${sha}`] }, /mutation run incomplete/],
    ['a failing build-time eval', { evidence: ['Evidence: <run>/build-evidence-0', '| Criterion | Result | Where |', '|---|---|---|', '| AC2 | fail | journey/x: expected 3 rows, saw 2 |'] }, /AC2: journey\/x: expected 3 rows, saw 2/],
    ['a report from another commit', { commit: 'f'.repeat(40) }, /report ran on f{40}, pinned commit is 0123/],
  ];
  for (const [what, fields, reason] of withheld) {
    test(`withholds the handoff for ${what}`, (t) => {
      const res = ready(t, checksReport(fields));
      assert.equal(res.status, 3, res.stderr);
      assert.equal(res.json.ready, false);
      assert.match(res.json.reasons.join('\n'), reason);
    });
  }

  test('withholds a report with no Checks section', (t) => {
    const res = ready(t, `# Verification report\n\nCommit: ${sha}\n`);
    assert.equal(res.status, 3);
    assert.match(res.json.reasons.join('\n'), /no Checks section/);
  });
});

// MEI-327 AC7, AC9, AC10: a preliminary ledger never routes; serial and overlapped schedules that
// confirm the same findings reach the same route and publication decision.
describe('route: preliminary and reconciled ledgers', () => {
  const evidence = (rows) => ['Evidence: <run>/evidence-0', '| Criterion | Result | Where |', '|---|---|---|', ...rows];
  const open = {
    id: 'F1', axis: 'Correctness', severity: 'Important', decisionNeeded: false, location: 'src/a.js:3',
    summary: 'Positional IDs collide after a rename.', evidence: 'Selector keys rows by index; rule: stable IDs.',
    status: 'none', reason: '', verdict: 'open', round: 1,
  };
  const nit = { ...open, id: 'F2', severity: 'Nit', summary: 'Variable name is vague.', evidence: 'Standards: naming.' };

  const routeWith = (t, report, ledgerText) => {
    const run = mkdtempSync(join(tmpdir(), 'katana-route-pre-'));
    t.after(() => rmSync(run, { recursive: true, force: true }));
    writeFileSync(join(run, 'round-0.start'), `${sha}\n`);
    writeFileSync(join(run, 'verification-0.md'), report);
    writeFileSync(join(run, 'review-change-0.md'), ledgerText);
    const result = spawnSync(process.execPath, [script, 'route', run, '--verification', join(run, 'verification-0.md'), '--ledger', join(run, 'review-change-0.md')], { encoding: 'utf8' });
    return { status: result.status, stderr: result.stderr, json: result.stdout ? JSON.parse(result.stdout) : null };
  };

  test('route refuses a preliminary ledger', (t) => {
    const res = routeWith(t, checksReport(), renderLedger([nit], { preliminary: sha }));
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, new RegExp(`ledger is preliminary at ${sha}: reconcile the final evidence first`));
  });

  test('route refuses a ledger with an empty Preliminary stamp, as ledger.mjs and open-pr do', (t) => {
    const text = renderLedger([nit]).replace(/^(Outcome: .*)$/m, '$1\n\nPreliminary:');
    const res = routeWith(t, checksReport(), text);
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /ledger is preliminary/);
  });

  const cases = [
    ['an evidence failure', evidence(['| AC1 | fail | export shows 2 rows, expected 3 · commit x |']), [nit], 'fix-cycle'],
    ['an open blocker', evidence(['| AC1 | evidence | `<run>/evidence-0/AC1.txt` |']), [open], 'fix-cycle'],
    ['gaps alone', evidence(['| AC1 | gap | browser unavailable |']), [nit], 'open-pr'],
    ['a complete accepted run', evidence(['| AC1 | evidence | `<run>/evidence-0/AC1.txt` |']), [nit], 'open-pr'],
  ];
  for (const [what, rows, findings, action] of cases) {
    test(`serial and reconciled ledgers route alike for ${what}`, (t) => {
      const report = checksReport({ evidence: rows });
      const serial = routeWith(t, report, renderLedger(findings));
      // The overlapped schedule: preliminary at the pin, then the reconcile re-renders it as final.
      const preliminary = renderLedger(findings, { preliminary: sha });
      const reconciled = renderLedger(parseLedger(preliminary));
      const overlapped = routeWith(t, report, reconciled);
      assert.equal(serial.status, 0, serial.stderr);
      assert.equal(serial.json.action, action);
      assert.deepEqual(overlapped.json, serial.json);
      if (action === 'open-pr') assert.equal(serial.json.draft, what === 'gaps alone' ? 'yes' : 'no');
    });
  }
});
