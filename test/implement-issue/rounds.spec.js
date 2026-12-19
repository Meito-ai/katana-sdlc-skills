import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import test, { describe } from 'node:test';

import { parseLedger, renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { allowCycle } from '../helpers/decisions.js';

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

/** Writes a valid minimal single-repo round record into `<run>/attempts.md` and returns its verification and ledger paths. */
function seedRoundArtifacts(run, round, {
  commit = sha,
  schedule = 'serial',
  workers = 1,
  outcome = null,
  tokens = 'unavailable (harness does not report token usage)',
  duration = 'measured 120000ms',
  closed = 'none',
  remaining = 'none',
  origins = 'none',
  attempts = 0,
  recurrences = 0,
  verification = '#1 dispatch=2026-12-17T10:00:00Z return=2026-12-17T10:01:00Z',
  review = '#1 dispatch=2026-12-17T10:01:05Z return=2026-12-17T10:02:00Z',
  validation = '#1 dispatch=2026-12-17T10:02:05Z return=2026-12-17T10:02:30Z count=0',
  fixes = round === 0 ? 'skipped (initial round)' : '#1 dispatch=2026-12-17T09:50:00Z return=2026-12-17T09:59:00Z',
  findings = [],
  verificationBody = null,
  coverageBody = null,
} = {}) {
  const effectiveOutcome = outcome ?? (findings.some((f) => f.verdict === 'open' && (f.severity === 'Important' || f.decisionNeeded)) ? 'fix-cycle' : 'open-pr');
  const attemptsPath = join(run, 'attempts.md');
  const existing = existsSync(attemptsPath) ? readFileSync(attemptsPath, 'utf8') : '# Review attempts\n';
  const formatStage = (label, value) => (Array.isArray(value)
    ? [`- ${label}:`, ...value.map((line) => `  - ${line}`)].join('\n')
    : `- ${label}: ${value}`);
  const formatOrigins = (value) => (Array.isArray(value)
    ? ['- New finding origins:', ...value.map((line) => `  - ${line}`)].join('\n')
    : `- New finding origins: ${value}`);
  const section = [
    '',
    `## Round ${round}`,
    `- Schedule: ${schedule}`,
    `- Worker limit: ${workers}`,
    `- Reviewed commits: ${commit}`,
    formatStage('Verification', verification),
    formatStage('Review', review),
    formatStage('Validation', validation),
    formatStage('Fixes', fixes),
    `- Closed IDs: ${closed}`,
    `- Remaining IDs: ${remaining}`,
    formatOrigins(origins),
    `- Attempts: ${attempts}`,
    `- Recurrences: ${recurrences}`,
    `- Duration: ${duration}`,
    `- Tokens: ${tokens}`,
    `- Outcome: ${effectiveOutcome}`,
    '',
  ].join('\n');
  writeFileSync(attemptsPath, existing + section, 'utf8');

  const verificationPath = join(run, `verification-${round}.md`);
  writeFileSync(
    verificationPath,
    verificationBody ?? [
      '# Verification report', '', `Commit: ${commit}`, '',
      '## Checks', '| Command | Exit | Result |', '|---|---|---|', '| `npm test` | 0 | pass |',
      'Checks left changes: none', '',
      '## Evidence', 'Evidence: off', '',
    ].join('\n'),
    'utf8',
  );
  const ledgerPath = join(run, `review-change-${round}.md`);
  writeFileSync(ledgerPath, renderLedger(findings), 'utf8');
  const coveragePath = join(run, `coverage-${round}.md`);
  if (coverageBody !== null) writeFileSync(coveragePath, coverageBody, 'utf8');
  return { attemptsPath, verificationPath, ledgerPath, coveragePath };
}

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
  const completeRound = (n) => {
    const { verificationPath, ledgerPath } = seedRoundArtifacts(run, n);
    const priorArgs = n > 0 ? ['--prior-ledger', join(run, `review-change-${n - 1}.md`)] : [];
    return read('complete', String(n), sha, '--verification', verificationPath, '--ledger', ledgerPath, ...priorArgs);
  };

  assert.deepEqual(read('status'), { completed: null, active: null, remaining: 3, pending: [] });
  assert.deepEqual(read('begin', '0', sha), {
    completed: null, active: { round: 0, commit: sha }, remaining: 3, pending: [],
  });
  completeRound(0);
  allowCycle(run, 1, sha);
  read('begin', '1', sha);
  assert.deepEqual(read('status'), {
    completed: { round: 0, commit: sha }, active: { round: 1, commit: sha }, remaining: 2, pending: [],
  });
  assert.match(call('begin', '2', sha).stderr, /resume the active round/);
  completeRound(1);
  allowCycle(run, 2, sha);
  read('begin', '2', sha);
  completeRound(2);
  allowCycle(run, 3, sha);
  read('begin', '3', sha);
  assert.deepEqual(completeRound(3), {
    completed: { round: 3, commit: sha }, active: null, remaining: 0, pending: [],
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
  seedRoundArtifacts(run, 0, { outcome: 'fix-cycle' });
  read('complete', '0', sha, '--verification', failingReport, '--ledger', acceptedLedger);
  const r0 = read('route', '--verification', failingReport, '--ledger', acceptedLedger);
  assert.equal(r0.action, 'fix-cycle');
  assert.equal(r0.nextRound, 1);
  assert.ok(r0.failures.some((f) => /Feature: cli-summary\/summary-counts/.test(f)));

  // Exhaust all 3 fix cycles with mapped fail still unresolved -> stop before publication
  for (const n of ['1', '2', '3']) {
    allowCycle(run, n, sha);
    read('begin', n, sha);
    seedRoundArtifacts(run, Number(n), { outcome: n === '3' ? 'stop-before-publish' : 'fix-cycle' });
    read('complete', n, sha, '--verification', failingReport, '--ledger', acceptedLedger, '--prior-ledger', acceptedLedger);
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
  const { verificationPath, ledgerPath } = seedRoundArtifacts(run, 0);
  read('complete', '0', sha, '--verification', verificationPath, '--ledger', ledgerPath);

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
    if (round !== '0') allowCycle(run, round, sha);
    call('begin', round, sha);
    const { verificationPath, ledgerPath } = seedRoundArtifacts(run, Number(round));
    const priorArgs = Number(round) > 0 ? ['--prior-ledger', join(run, `review-change-${Number(round) - 1}.md`)] : [];
    call('complete', round, sha, '--verification', verificationPath, '--ledger', ledgerPath, ...priorArgs);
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

// MEI-334 AC1-AC6, AC9-AC10: round measurement reconciliation, withholding completion markers on
// missing or inconsistent records, failure-before-review acceptance, justified unavailable
// observations, and cycle 2/3 recurrence reassessment validation.
describe('MEI-334 AC1-AC3: round measurement reconciliation before completion', () => {
  const sha1 = '1'.repeat(40);
  const finding = (id, extra = {}) => ({
    id, axis: 'Correctness', severity: 'Important', decisionNeeded: false, location: 'src/a.mjs:4',
    summary: 'Positional lookup.', evidence: 'Uses index instead of stable ID (AC2).',
    status: 'none', reason: '', verdict: 'open', round: 1, ...extra,
  });

  const makeRun = (t) => {
    const run = mkdtempSync(join(tmpdir(), 'katana-m334-complete-'));
    t.after(() => rmSync(run, { recursive: true, force: true }));
    const call = (command, ...args) => spawnSync(process.execPath, [script, command, run, ...args], { encoding: 'utf8' });
    return { run, call };
  };

  test('AC3: withholds round-0.complete when attempts.md is missing, then succeeds on retry once restored', (t) => {
    const { run, call } = makeRun(t);
    assert.equal(call('begin', '0', sha).status, 0);
    const verification = join(run, 'verification-0.md');
    const ledger = join(run, 'review-change-0.md');
    writeFileSync(verification, checksReport({ commit: sha }), 'utf8');
    writeFileSync(ledger, renderLedger([]), 'utf8');

    const missing = call('complete', '0', sha, '--verification', verification, '--ledger', ledger);
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /attempts\.md|history/i);
    assert.equal(existsSync(join(run, 'round-0.complete')), false, 'must withhold completion marker');

    // Restore valid round 0 record and retry completion -> succeeds
    seedRoundArtifacts(run, 0);
    const retry = call('complete', '0', sha, '--verification', verification, '--ledger', ledger);
    assert.equal(retry.status, 0, retry.stderr);
    assert.equal(existsSync(join(run, 'round-0.complete')), true);
  });

  test('AC1, AC2: reconciles round 0 initial findings, coverage validator counts, retries counted once, and justified unavailable observations', (t) => {
    const { run, call } = makeRun(t);
    assert.equal(call('begin', '0', sha).status, 0);
    const f1 = finding('F1');
    const f2 = finding('F2', { location: 'src/b.mjs:8' });
    const coverage = `Commit: ${sha}\n\nValidator dispatches: 4\n`;
    const { verificationPath, ledgerPath, coveragePath } = seedRoundArtifacts(run, 0, {
      schedule: 'overlapped',
      workers: 2,
      findings: [f1, f2],
      remaining: 'F1, F2',
      origins: ['F1: initial (review-change-0.md)', 'F2: initial (review-change-0.md)'],
      verification: [
        '#1 dispatch=2026-12-17T10:00:00Z return=2026-12-17T10:00:40Z label=initial',
        '#2 dispatch=2026-12-17T10:00:50Z return=2026-12-17T10:01:30Z label=retry',
      ],
      review: [
        '#1 dispatch=2026-12-17T10:00:00Z return=2026-12-17T10:01:00Z label=preliminary',
        '#2 dispatch=2026-12-17T10:01:35Z return=2026-12-17T10:02:00Z label=reconcile',
      ],
      validation: [
        '#1 dispatch=2026-12-17T10:00:20Z return=2026-12-17T10:00:55Z count=3 label=preliminary',
        '#2 dispatch=2026-12-17T10:01:40Z return=2026-12-17T10:01:55Z count=1 label=reconcile',
      ],
      tokens: 'unavailable (CLI does not emit token counts)',
      coverageBody: `Commit: ${sha}\n\nPreliminary validator dispatches: 3\nValidator dispatches: 1\n`,
    });
    const res = call('complete', '0', sha, '--verification', verificationPath, '--ledger', ledgerPath, '--coverage', coveragePath);
    assert.equal(res.status, 0, res.stderr);
    assert.equal(existsSync(join(run, 'round-0.complete')), true);
  });

  test('AC1, AC3: distinguishes initial findings from later discoveries and validates regression closed-ID references', (t) => {
    const { run, call } = makeRun(t);
    const f1 = finding('F1');
    const f2 = finding('F2', { location: 'src/b.mjs:8' });
    assert.equal(call('begin', '0', sha).status, 0);
    const r0 = seedRoundArtifacts(run, 0, {
      findings: [f1, f2],
      remaining: 'F1, F2',
      origins: ['F1: initial (review-change-0.md)', 'F2: initial (review-change-0.md)'],
    });
    assert.equal(call('complete', '0', sha, '--verification', r0.verificationPath, '--ledger', r0.ledgerPath).status, 0);

    // Cycle 1 closes F1, keeps F2 open, introduces F3 (introduced-by-fix) and F4 (regression-of-closed-finding citing F1)
    allowCycle(run, 1, sha);
    assert.equal(call('begin', '1', sha).status, 0);
    const cycle1Findings = [
      { ...f1, status: 'fixed', reason: `${sha1} fixed`, verdict: 'closed', round: 2 },
      f2,
      finding('F3', { location: 'src/c.mjs:2', round: 2 }),
      finding('F4', { location: 'src/d.mjs:5', round: 2 }),
    ];

    // Wrong origin (`initial` in cycle 1) must be rejected and withhold round-1.complete
    const bad = seedRoundArtifacts(run, 1, {
      commit: sha1,
      findings: cycle1Findings,
      closed: 'F1',
      remaining: 'F2, F3, F4',
      origins: ['F3: initial (bad)', 'F4: regression-of-closed-finding (F99, missing)'],
      attempts: 1,
    });
    const rej = call('complete', '1', sha1, '--verification', bad.verificationPath, '--ledger', bad.ledgerPath, '--prior-ledger', r0.ledgerPath);
    assert.notEqual(rej.status, 0);
    assert.match(rej.stderr, /F3.*initial|origin/i);
    assert.match(rej.stderr, /F4.*F99|closed/i);
    assert.equal(existsSync(join(run, 'round-1.complete')), false);

    // Replace Round 1 section with valid later-discovery origins + matching attempt record -> accepted
    const text = readFileSync(join(run, 'attempts.md'), 'utf8').split('## Round 1')[0];
    writeFileSync(join(run, 'attempts.md'), text + [
      '## Attempts', '',
      '### Cycle 1 · Attempt 1 · AC2 stable ID lookup',
      '- IDs: F1', '- Owners: single', '- Approach: key by id', '- Result: passed', '- Check: npm test (pass)', `- Commit: ${sha1}`, '- Evidence: passed', '',
    ].join('\n'), 'utf8');
    const good = seedRoundArtifacts(run, 1, {
      commit: sha1,
      findings: cycle1Findings,
      closed: 'F1',
      remaining: 'F2, F3, F4',
      origins: [
        `F3: introduced-by-fix (${sha1})`,
        `F4: regression-of-closed-finding (F1, ${sha1})`,
      ],
      attempts: 1,
    });
    const ok = call('complete', '1', sha1, '--verification', good.verificationPath, '--ledger', good.ledgerPath, '--prior-ledger', r0.ledgerPath);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(existsSync(join(run, 'round-1.complete')), true);
  });

  test('AC1-AC3: rejects mismatched pins, closed/remaining IDs, duplicate retries, missing reasons, preliminary ledger, and validator count drift', (t) => {
    const cases = [
      ['mismatched reviewed commit pin', { commit: 'f'.repeat(40) }, {}, /commit|pin/i],
      ['overlapped schedule with worker limit 1', { schedule: 'overlapped', workers: 1 }, {}, /worker limit/i],
      ['duplicate dispatch ID (retry double-counted)', {
        verification: [
          '#1 dispatch=2026-12-17T10:00:00Z return=2026-12-17T10:01:00Z',
          '#1 dispatch=2026-12-17T10:02:00Z return=2026-12-17T10:03:00Z',
        ],
      }, {}, /duplicate/i],
      ['return timestamp before dispatch timestamp', {
        verification: '#1 dispatch=2026-12-17T10:05:00Z return=2026-12-17T10:01:00Z',
      }, {}, /return.*before|timestamp/i],
      ['bare unavailable without reason', { tokens: 'unavailable' }, {}, /reason/i],
      ['bare skipped stage without reason', { fixes: 'skipped' }, {}, /reason/i],
      ['remaining IDs disagree with ledger', { remaining: 'F1' }, {}, /Remaining IDs/i],
      ['validator dispatch count disagrees with coverage', {
        validation: '#1 dispatch=2026-12-17T10:02:05Z return=2026-12-17T10:02:30Z count=2',
        coverageBody: `Commit: ${sha}\n\nValidator dispatches: 5\n`,
      }, { useCoverage: true }, /validator dispatches/i],
    ];

    for (const [label, overrides, opts, pattern] of cases) {
      const { run, call } = makeRun(t);
      assert.equal(call('begin', '0', sha).status, 0);
      const art = seedRoundArtifacts(run, 0, overrides);
      // Keep verification report pinned to `sha` so commit mismatch in attempts.md triggers!
      if (overrides.commit) {
        writeFileSync(art.verificationPath, checksReport({ commit: sha }), 'utf8');
      }
      const args = ['complete', '0', sha, '--verification', art.verificationPath, '--ledger', art.ledgerPath];
      if (opts.useCoverage) args.push('--coverage', art.coveragePath);
      const res = call(...args);
      assert.notEqual(res.status, 0, `expected failure for ${label}`);
      assert.match(res.stderr, pattern, `expected ${pattern} for ${label}, got: ${res.stderr}`);
      assert.equal(existsSync(join(run, 'round-0.complete')), false, `must withhold marker for ${label}`);
    }

    // Preliminary ledger also rejected by complete (AC10)
    const { run, call } = makeRun(t);
    assert.equal(call('begin', '0', sha).status, 0);
    const art = seedRoundArtifacts(run, 0);
    writeFileSync(art.ledgerPath, renderLedger([], { preliminary: sha }), 'utf8');
    const pre = call('complete', '0', sha, '--verification', art.verificationPath, '--ledger', art.ledgerPath);
    assert.notEqual(pre.status, 0);
    assert.match(pre.stderr, /preliminary/i);
    assert.equal(existsSync(join(run, 'round-0.complete')), false);
  });

  test('AC3: accepts valid failure-before-review record without a ledger, and rejects skipped review when verification passed', (t) => {
    const { run, call } = makeRun(t);
    assert.equal(call('begin', '0', sha).status, 0);
    const failedChecks = checksReport({ commit: sha, checks: [['npm test', 1, 'fail']] });
    const art = seedRoundArtifacts(run, 0, {
      schedule: 'skipped',
      workers: 1,
      review: 'skipped (checks failed before review)',
      validation: 'skipped (review skipped)',
      outcome: 'failed-before-review',
      verificationBody: failedChecks,
    });
    const ok = call('complete', '0', sha, '--verification', art.verificationPath);
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(existsSync(join(run, 'round-0.complete')), true);

    // Passing verification with skipped review must be rejected
    const { run: run2, call: call2 } = makeRun(t);
    assert.equal(call2('begin', '0', sha).status, 0);
    const art2 = seedRoundArtifacts(run2, 0, {
      schedule: 'skipped',
      workers: 1,
      review: 'skipped (no reason to skip passing checks)',
      validation: 'skipped (review skipped)',
      outcome: 'failed-before-review',
    });
    const bad = call2('complete', '0', sha, '--verification', art2.verificationPath);
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /passing|failure|review/i);
    assert.equal(existsSync(join(run2, 'round-0.complete')), false);
  });

  test('AC3, AC10: a justified unavailable observation alone does not block publication', (t) => {
    const { run, call } = makeRun(t);
    assert.equal(call('begin', '0', sha).status, 0);
    const art = seedRoundArtifacts(run, 0, {
      tokens: 'unavailable (harness does not expose token count)',
      duration: 'unavailable (resumed across restart without monotonic clock)',
      outcome: 'open-pr',
    });
    const done = call('complete', '0', sha, '--verification', art.verificationPath, '--ledger', art.ledgerPath);
    assert.equal(done.status, 0, done.stderr);

    const routed = call('route', '--verification', art.verificationPath, '--ledger', art.ledgerPath);
    assert.equal(routed.status, 0, routed.stderr);
    const json = JSON.parse(routed.stdout);
    assert.equal(json.action, 'open-pr');
    assert.equal(json.draft, 'no');
  });
});

describe('MEI-336 AC7: a correction that breaks a third path is repaired in the same outer cycle', () => {
  const sha1 = '1'.repeat(40);
  const finding = (id, location) => ({
    id, axis: 'Correctness', severity: 'Important', decisionNeeded: false, location,
    summary: 'A later problem hides behind an earlier one.',
    evidence: 'S1: every unresolved problem on an order stays visible (AC2).',
    status: 'none', reason: '', verdict: 'open', round: 1,
  });

  test('a failed first attempt and a passing second attempt complete cycle 1 and route to publication', (t) => {
    const run = mkdtempSync(join(tmpdir(), 'katana-m336-third-path-'));
    t.after(() => rmSync(run, { recursive: true, force: true }));
    const call = (command, ...args) => spawnSync(process.execPath, [script, command, run, ...args], { encoding: 'utf8' });
    const f1 = finding('F1', 'src/orders.js:12');
    const f2 = finding('F2', 'src/orders.js:20');

    assert.equal(call('begin', '0', sha).status, 0);
    const r0 = seedRoundArtifacts(run, 0, {
      findings: [f1, f2], remaining: 'F1, F2',
      origins: ['F1: initial (review-change-0.md)', 'F2: initial (review-change-0.md)'],
    });
    assert.equal(call('complete', '0', sha, '--verification', r0.verificationPath, '--ledger', r0.ledgerPath).status, 0);

    allowCycle(run, 1, sha);
    assert.equal(call('begin', '1', sha).status, 0);
    writeFileSync(join(run, 'attempts.md'), readFileSync(join(run, 'attempts.md'), 'utf8') + [
      '', '## Attempts', '',
      '### Cycle 1 · Attempt 1 · S1 every unresolved problem stays visible',
      '- IDs: F1, F2', '- Owners: single', '- Approach: keep problems in memory only', '- Result: failed',
      '- Check: node --test test/orders.test.js (fail: S1 pay → failPayment → restart shows one problem)',
      '- Commit: none', '- Evidence: replay pay → failPayment → restart, seed none', '',
      '### Cycle 1 · Attempt 2 · S1 every unresolved problem stays visible',
      '- IDs: F1, F2', '- Owners: single', '- Approach: store every problem and rebuild them on restore', '- Result: passed',
      '- Check: node --test test/orders.test.js (pass)', `- Commit: ${sha1}`, '- Evidence: all S1 sequences pass', '',
    ].join('\n'), 'utf8');
    const closed = [f1, f2].map((f) => ({ ...f, status: 'fixed', reason: `${sha1} S1 \`test/orders.test.js\` fails before, passes after`, verdict: 'closed', round: 2 }));
    const r1 = seedRoundArtifacts(run, 1, { commit: sha1, findings: closed, closed: 'F1, F2', remaining: 'none', attempts: 2 });
    const done = call('complete', '1', sha1, '--verification', r1.verificationPath, '--ledger', r1.ledgerPath, '--prior-ledger', r0.ledgerPath);
    assert.equal(done.status, 0, done.stderr);

    const status = JSON.parse(call('status').stdout);
    assert.equal(status.completed.round, 1, 'the repair stayed inside outer cycle 1');
    assert.equal(status.active, null);
    const routed = JSON.parse(call('route', '--verification', r1.verificationPath, '--ledger', r1.ledgerPath).stdout);
    assert.equal(routed.action, 'open-pr');
  });
});

describe('MEI-334 AC4-AC6, AC9: cycle 2 and 3 recurrence reassessment gate', () => {
  const sha1 = '1'.repeat(40);
  const sha2 = '2'.repeat(40);

  const makeRun = (t) => {
    const run = mkdtempSync(join(tmpdir(), 'katana-m334-reassess-'));
    t.after(() => rmSync(run, { recursive: true, force: true }));
    const call = (command, ...args) => spawnSync(process.execPath, [script, command, run, ...args], { encoding: 'utf8' });
    return { run, call };
  };

  test('AC6: stops before edits when required evidence (attempts.md or ledger/verification) is missing', (t) => {
    const { run, call } = makeRun(t);
    const missing = call('reassess', '2', sha1);
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /attempts\.md|evidence/i);

    writeFileSync(join(run, 'attempts.md'), '# Review attempts\n', 'utf8');
    const noSource = call('reassess', '2', sha1);
    assert.equal(noSource.status, 1);
    assert.match(noSource.stderr, /--ledger|--verification|evidence/i);
  });

  test('AC4, AC5, AC6: validates required recurrence fields, design retention, materially different approach after exhaustion, and reuses valid assessment on resume', (t) => {
    const { run, call } = makeRun(t);
    const verification = join(run, 'verification-1.md');
    const ledger = join(run, 'review-change-1.md');
    writeFileSync(verification, checksReport({ commit: sha1 }), 'utf8');
    writeFileSync(ledger, renderLedger([]), 'utf8');

    // Absent reassessment returns status missing (exit 3)
    writeFileSync(join(run, 'attempts.md'), [
      '# Review attempts', '',
      '## Attempts', '',
      '### Cycle 1 · Attempt 1 · CODING_STANDARDS.md: JSDoc on exported functions',
      '- IDs: F4', '- Owners: single', '- Approach: inline comment', '- Result: failed', '- Check: npm test (fail)', '- Commit: none', '- Evidence: failed', '',
      '### Cycle 1 · Attempt 2 · CODING_STANDARDS.md: JSDoc on exported functions',
      '- IDs: F4', '- Owners: single', '- Approach: wrapper', '- Result: failed', '- Check: npm test (fail)', '- Commit: none', '- Evidence: failed', '',
      '### Cycle 1 · Attempt 3 · CODING_STANDARDS.md: JSDoc on exported functions',
      '- IDs: F4', '- Owners: single', '- Approach: re-export', '- Result: escalated', '- Check: npm test (fail)', '- Commit: none', '- Evidence: exhausted', '',
    ].join('\n'), 'utf8');

    const absent = call('reassess', '2', sha1, '--verification', verification, '--ledger', ledger);
    assert.equal(absent.status, 3);
    assert.equal(JSON.parse(absent.stdout).status, 'missing');

    // Incomplete recurrence (missing Design retention and Materially different after exhaustion) -> invalid (exit 3)
    const baseAttempts = readFileSync(join(run, 'attempts.md'), 'utf8');
    writeFileSync(join(run, 'attempts.md'), baseAttempts + [
      '## Reassessment cycle 2',
      `- Pins: ${sha1}`,
      '- Status: recurrence',
      '- Checked: round 0 and cycle 1',
      '- Blockers: 1 -> 1',
      '- Growth: none; the same JSDoc rule recurs on a new export',
      '- Simpler design: a per-export doc comment is already the simplest fix',
      '',
      '### Recurrence · CODING_STANDARDS.md: JSDoc on exported functions',
      '- Prior: F4 (closed)',
      '- Current: F5',
      '- Owners: single',
      `- Pins: ${sha1}`,
      '- Root cause: New exports omit JSDoc.',
      '- Why prior fix failed: Only patched one file.',
      '- Alternatives: Add JSDoc per file vs lint script.',
      '- Selected correction: Document every new export in diff.',
      '- Design: retained',
      '- Regression cases: Check JSDoc on all exported functions.',
      '',
    ].join('\n'), 'utf8');

    const incomplete = call('reassess', '2', sha1, '--verification', verification, '--ledger', ledger);
    assert.equal(incomplete.status, 3);
    const incJson = JSON.parse(incomplete.stdout);
    assert.equal(incJson.status, 'invalid');
    assert.match(incJson.reasons.join('\n'), /Design retention/i);
    assert.match(incJson.reasons.join('\n'), /Materially different/i);

    // Complete recurrence with Design retention + Materially different -> valid and reusable on resume
    writeFileSync(join(run, 'attempts.md'), baseAttempts + [
      '## Reassessment cycle 2',
      `- Pins: ${sha1}`,
      '- Status: recurrence',
      '- Checked: round 0 and cycle 1',
      '- Blockers: 1 -> 1',
      '- Growth: none; the same JSDoc rule recurs on a new export',
      '- Simpler design: a per-export doc comment is already the simplest fix',
      '',
      '### Recurrence · CODING_STANDARDS.md: JSDoc on exported functions',
      '- Prior: F4 (closed)',
      '- Current: F5',
      '- Owners: single',
      `- Pins: ${sha1}`,
      '- Root cause: New exports omit JSDoc.',
      '- Why prior fix failed: Only patched one file.',
      '- Alternatives: Add JSDoc per file vs lint script.',
      '- Selected correction: Document every new export in diff.',
      '- Design: retained',
      '- Design retention: Local doc comments satisfy CODING_STANDARDS.md without changing module boundaries.',
      '- Materially different: Audits all diff exports together instead of patching one file at a time.',
      '- Regression cases: Check JSDoc on all exported functions.',
      '',
    ].join('\n'), 'utf8');

    const valid = call('reassess', '2', sha1, '--verification', verification, '--ledger', ledger);
    assert.equal(valid.status, 0, valid.stderr + valid.stdout);
    const validJson = JSON.parse(valid.stdout);
    assert.equal(validJson.valid, true);
    assert.equal(validJson.reuse, true);
    assert.equal(validJson.status, 'recurrence');

    // Pin drift on resume -> stale (exit 3)
    const stale = call('reassess', '2', sha2, '--verification', verification, '--ledger', ledger);
    assert.equal(stale.status, 3);
    assert.equal(JSON.parse(stale.stdout).status, 'stale');
  });

  test('AC6, AC9: accepts no-recurrence without new review (verification failures only) and terminal scope-conflict', (t) => {
    const { run, call } = makeRun(t);
    const verification = join(run, 'verification-1.md');
    writeFileSync(verification, checksReport({ commit: sha1, checks: [['npm test', 1, 'fail']] }), 'utf8');
    writeFileSync(join(run, 'attempts.md'), [
      '# Review attempts', '',
      '## Reassessment cycle 2',
      `- Pins: ${sha1}`,
      '- Status: no-recurrence',
      '- Checked: round 0 ledger and cycle 1 failed checks',
      '- Blockers: 0 -> 0',
      '- Result: none recur',
      '',
      '## Reassessment cycle 3',
      `- Pins: ${sha1}`,
      '- Status: scope-conflict',
      '- Checked: round 0, cycle 1, cycle 2',
      '- Blockers: 2 -> 1 -> 1',
      '- Class: AC2 stable IDs vs approved API freeze',
      '- Prior: F2',
      '- Current: F6',
      '- Conflict: Fixing F6 requires breaking the approved public signature frozen by ADR-002.',
      '- Evidence: Exhausted 3 in-scope attempts without satisfying both AC2 and ADR-002.',
      '',
    ].join('\n'), 'utf8');

    const noRec = call('reassess', '2', sha1, '--verification', verification);
    assert.equal(noRec.status, 0, noRec.stderr + noRec.stdout);
    assert.equal(JSON.parse(noRec.stdout).status, 'no-recurrence');

    const conflict = call('reassess', '3', sha1, '--verification', verification);
    assert.equal(conflict.status, 0, conflict.stderr + conflict.stdout);
    const confJson = JSON.parse(conflict.stdout);
    assert.equal(confJson.status, 'scope-conflict');
    assert.equal(confJson.stop, true);

    // AC9: scope-conflict is terminal — route stops before publication even with cycles remaining, and begin refuses a new cycle.
    assert.equal(call('begin', '0', sha1).status, 1);
    writeFileSync(join(run, 'round-0.start'), `${sha1}\n`);
    writeFileSync(join(run, 'round-0.complete'), `${sha1}\n`);
    const stopRoute = call('route', '--verification', verification);
    assert.equal(stopRoute.status, 0, stopRoute.stderr);
    const stopJson = JSON.parse(stopRoute.stdout);
    assert.equal(stopJson.action, 'stop-before-publish');
    assert.equal(stopJson.scopeConflict, true);
  });

  test('review fixes: rejects absent Closed/Remaining IDs, Outcome mismatch, skipped Verification, and stale verification in reassess', (t) => {
    const { run, call } = makeRun(t);
    assert.equal(call('begin', '0', sha).status, 0);
    const art = seedRoundArtifacts(run, 0);

    // Drop Closed IDs and Remaining IDs -> rejected even when 0 findings closed/open
    const stripped = readFileSync(art.attemptsPath, 'utf8')
      .replace(/^- Closed IDs:.*\n/m, '')
      .replace(/^- Remaining IDs:.*\n/m, '');
    writeFileSync(art.attemptsPath, stripped, 'utf8');
    const noIds = call('complete', '0', sha, '--verification', art.verificationPath, '--ledger', art.ledgerPath);
    assert.notEqual(noIds.status, 0);
    assert.match(noIds.stderr, /missing Closed IDs/);
    assert.match(noIds.stderr, /missing Remaining IDs/);

    // Outcome mismatch ("fix-cycle" on passing accepted round) & Verification skipped -> rejected
    writeFileSync(art.attemptsPath, '# Review attempts\n', 'utf8');
    seedRoundArtifacts(run, 0, { outcome: 'fix-cycle', verification: 'skipped (not needed)' });
    const badSummary = call('complete', '0', sha, '--verification', art.verificationPath, '--ledger', art.ledgerPath);
    assert.notEqual(badSummary.status, 0);
    assert.match(badSummary.stderr, /Verification stage cannot be skipped/);
    assert.match(badSummary.stderr, /Outcome "fix-cycle" disagrees/);

    // Stale verification commit in reassess -> returns stale (exit 3)
    writeFileSync(art.attemptsPath, `# Review attempts\n\n## Reassessment cycle 2\n- Pins: ${sha1}\n- Status: no-recurrence\n- Checked: cycle 1\n- Result: none recur\n`, 'utf8');
    const staleReassess = call('reassess', '2', sha1, '--verification', art.verificationPath, '--ledger', art.ledgerPath);
    assert.equal(staleReassess.status, 3);
    assert.equal(JSON.parse(staleReassess.stdout).status, 'stale');
  });
});
