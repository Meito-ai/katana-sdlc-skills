import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { addressLedger, checkRevisions } from '../../src/skills/sdlc/atomic/address-findings/scripts/address.mjs';
import { parseLedger, renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';

// address-findings across repos (MEI-303 AC3): one run addresses the open findings one repo owns, in
// that repo's checkout, which must hold the revision each finding was confirmed at. Runs chained over
// the owning repos fill the whole ledger, and the result is still a ledger review-change reads.

const CLI = fileURLToPath(new URL('../../src/skills/sdlc/atomic/address-findings/scripts/address.mjs', import.meta.url));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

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

const WEB = 'a'.repeat(40);
const API = 'b'.repeat(40);
const LEDGER = renderLedger([finding('F1', 'shop-web', WEB), finding('F2', 'orders-api', API)]);

describe('addressing one repo of a ledger across repos', () => {
  test('a run for one repo needs outcomes only for that repo, and leaves the others as they were', () => {
    const web = addressLedger(LEDGER, [{ id: 'F1', status: 'fixed', reason: '1234567 reads amount' }], [], 'shop-web');
    const [f1, f2] = parseLedger(web);
    assert.equal(f1.status, 'fixed');
    assert.deepEqual(f2, finding('F2', 'orders-api', API));
  });

  test('chained runs over the owning repos address every open finding', () => {
    const web = addressLedger(LEDGER, [{ id: 'F1', status: 'fixed', reason: '1234567 reads amount' }], [], 'shop-web');
    const both = addressLedger(web, [{ id: 'F2', status: 'answered', reason: 'amount is the documented field' }], [], 'orders-api');
    assert.deepEqual(parseLedger(both).map((f) => f.status), ['fixed', 'answered']);
  });

  test("a run for one repo refuses an outcome for another repo's finding", () => {
    assert.throws(
      () => addressLedger(LEDGER, [{ id: 'F2', status: 'answered', reason: 'not ours' }], [], 'shop-web'),
      /F2: belongs to orders-api, not shop-web/,
    );
  });

  test('a ledger across repos needs the repo a run addresses', () => {
    assert.throws(() => addressLedger(LEDGER, []), /ledger spans repos: name the repo to address/);
  });

  test('a ledger naming a repo on some findings only is malformed', () => {
    const mixed = LEDGER.replace('- Repo: orders-api\n', '').replace(`- Revision: ${API}\n`, '');
    assert.throws(() => addressLedger(mixed, []), /F2: Repo must be named on every finding/);
  });

  test("a run for one repo refuses a settled ID another repo owns", () => {
    const decided = renderLedger([finding('F1', 'shop-web', WEB), finding('F2', 'orders-api', API, { decisionNeeded: true })]);
    assert.throws(
      () => addressLedger(decided, [{ id: 'F1', status: 'answered', reason: 'handled' }], ['F2'], 'shop-web'),
      /F2: settled for orders-api, not shop-web/,
    );
  });

  test('naming a repo on a single-repo ledger is refused', () => {
    const single = renderLedger([{ ...finding('F1') }].map(({ repo, revision, ...rest }) => rest));
    assert.throws(() => addressLedger(single, [], [], 'shop-web'), /the ledger names no repo/);
  });

  test('a single-repo ledger is addressed as before, with no repo', () => {
    const single = renderLedger([{ ...finding('F1'), repo: undefined, revision: undefined }].map(({ repo, revision, ...rest }) => rest));
    assert.equal(parseLedger(addressLedger(single, [{ id: 'F1', status: 'answered', reason: 'handled in src/a.js:4' }]))[0].status, 'answered');
  });
});

describe('the checkout holds the reviewed revision', () => {
  const repo = mkdtempSync(join(tmpdir(), 'katana-address-'));
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.email', 't@example.com');
  git(repo, 'config', 'user.name', 't');
  writeFileSync(join(repo, 'a.txt'), '1\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'one');
  const reviewed = git(repo, 'rev-parse', 'HEAD');
  writeFileSync(join(repo, 'a.txt'), '2\n');
  git(repo, 'commit', '-q', '-am', 'two');
  const later = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'switch', '-q', '--detach', reviewed);
  const ledgerAt = (revision) => renderLedger([finding('F1', 'shop-web', revision), finding('F2', 'orders-api', API)]);

  test('passes when the checkout HEAD contains the revision of every finding the repo owns', () => {
    assert.deepEqual(checkRevisions(ledgerAt(reviewed), 'shop-web', repo), { ok: true, problems: [] });
  });

  test('fails naming the finding whose revision the checkout does not contain', () => {
    const result = checkRevisions(ledgerAt(later), 'shop-web', repo);
    assert.equal(result.ok, false);
    assert.match(result.problems[0], new RegExp(`F1: ${repo.replace(/[/\\]/g, '.')} is not at or after ${later}`));
  });

  test('the CLI validate exits non-zero for a checkout behind the reviewed revision', () => {
    const file = join(repo, '..', `${repo.split('/').pop()}-ledger.md`);
    writeFileSync(file, ledgerAt(later));
    const res = spawnSync(process.execPath, [CLI, 'validate', '--ledger', file, '--repo', 'shop-web', '--checkout', repo], { encoding: 'utf8' });
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /F1: .* is not at or after/);
    writeFileSync(file, ledgerAt(reviewed));
    const ok = spawnSync(process.execPath, [CLI, 'validate', '--ledger', file, '--repo', 'shop-web', '--checkout', repo], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    rmSync(file);
  });

  after(() => rmSync(repo, { recursive: true, force: true }));
});

test('interrupted fixes recover a shared commit for its open IDs in the owning repo and current cycle', (t) => {
  const repo = mkdtempSync(join(tmpdir(), 'katana-address-progress-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.email', 't@example.com');
  git(repo, 'config', 'user.name', 'Test');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'A previous cycle', '-m', 'Finding: F4');
  const start = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'Correct both web variants', '-m', 'Finding: F1\nFinding: F3\nFinding: F9');
  const commit = git(repo, 'rev-parse', 'HEAD');
  const input = renderLedger([
    finding('F1', 'shop-web', start), finding('F2', 'orders-api', API),
    finding('F3', 'shop-web', start), finding('F4', 'shop-web', start),
    finding('F9', 'shop-web', start, { verdict: 'closed' }),
  ]);
  const ledger = join(repo, 'ledger.md');
  writeFileSync(ledger, input);
  const interruptedEdit = join(repo, 'partial.mjs');
  writeFileSync(interruptedEdit, '// An unfinished edit\n');
  const before = git(repo, 'status', '--porcelain');
  const progress = spawnSync(process.execPath, [CLI, 'progress', '--ledger', ledger, '--start', start,
    '--repo', 'shop-web', '--checkout', repo], { encoding: 'utf8' });
  assert.equal(progress.status, 0, progress.stderr);
  assert.deepEqual(JSON.parse(progress.stdout), { F1: commit, F3: commit });
  const output = addressLedger(input, [
    { id: 'F1', status: 'fixed', reason: `${commit} uses the stable ID for a renamed item` },
    { id: 'F3', status: 'fixed', reason: `${commit} uses the stable ID for a grouped item` },
    { id: 'F4', status: 'escalated', reason: 'Targeted check still fails for the missing item' },
  ], [], 'shop-web');
  assert.deepEqual(parseLedger(output).map(({ status, verdict }) => [status, verdict]), [
    ['fixed', 'open'], ['none', 'open'], ['fixed', 'open'], ['escalated', 'open'], ['none', 'closed'],
  ]);
  assert.equal(git(repo, 'rev-parse', 'HEAD'), commit);
  assert.equal(git(repo, 'status', '--porcelain'), before);
  assert.equal(readFileSync(interruptedEdit, 'utf8'), '// An unfinished edit\n');
});

test('MEI-334 AC8: multi-repo runs share one per-class attempt budget across owning repos and replacement IDs', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'katana-address-m334-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ledgerPath = join(dir, 'ledger.md');
  const historyPath = join(dir, 'attempts.md');
  writeFileSync(ledgerPath, renderLedger([
    finding('F3', 'orders-api', API, {
      summary: 'orders-api still returns total instead of amount.',
      evidence: 'Order contract amount field violated by orders-api serializer.',
    }),
  ]));
  writeFileSync(historyPath, [
    '# Review attempts', '',
    '## Attempts', '',
    '### Cycle 2 · Attempt 1 · Order contract amount field',
    '- IDs: F1', '- Owners: shop-web', '- Approach: read amount in web', '- Result: failed', '- Check: npm test (fail)', '- Commit: none', '- Evidence: api sent total', '',
    '### Cycle 2 · Attempt 2 · Order contract amount field',
    '- IDs: F1, F2', '- Owners: orders-api', '- Approach: alias total and amount', '- Result: failed', '- Check: sh test.sh (fail)', '- Commit: none', '- Evidence: contract rejects total', '',
    '## Reassessment cycle 2',
    `- Pins: shop-web=${WEB}, orders-api=${API}`,
    '- Status: recurrence',
    '- Checked: cycle 1', '',
    '### Recurrence · Order contract amount field',
    '- Prior: F1, F2',
    '- Current: F3',
    '- Owners: shop-web, orders-api',
    `- Pins: shop-web=${WEB}, orders-api=${API}`,
    '- Root cause: Serializer field mismatch.',
    '- Why prior fix failed: Alias broke strict schema.',
    '- Alternatives: Rename serializer field.',
    '- Selected correction: Emit amount only.',
    '- Regression cases: Contract schema check.', '',
  ].join('\n'));

  const res = spawnSync(process.execPath, [CLI, 'attempts', '--ledger', ledgerPath, '--history', historyPath, '--cycle', '2', '--repo', 'orders-api'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  const data = JSON.parse(res.stdout);
  assert.equal(data.findings.F3.used, 2, 'attempts across shop-web and orders-api share the same class budget');
  assert.equal(data.findings.F3.remaining, 1);
  assert.equal(data.findings.F3.exhausted, false);
});
