import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const formatter = fileURLToPath(new URL(
  '../../src/skills/sdlc/atomic/open-pr/scripts/evidence-risk.mjs', import.meta.url,
));
const sha = '0'.repeat(40);
const draftRisk = '**🟥 Risk — required verification incomplete**';

test('draft PR evidence names exact unchecked criteria and cross-repo contracts', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'katana-pr-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const verification = join(root, 'verification.md');
  const coverage = join(root, 'coverage.md');
  writeFileSync(verification, [
    'Commit: ' + sha, '## Evidence',
    '| AC1 | gap | Browser cannot reach the checkout page |',
    '| AC2 | evidence | Screenshot |',
    '| AC3 | not user-visible | |',
  ].join('\n'));
  writeFileSync(coverage, [
    'Commit: ' + sha, '## Cross-repo',
    '| Orders API · services/billing@v2 | gap | Registry access denied |',
    '| Orders API · services/shipper@v1 | checked | Compatible |',
  ].join('\n'));
  const args = [formatter, '--verification', verification, '--coverage', coverage];
  const result = execFileSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(result.trim(), [
    draftRisk,
    '',
    '- AC1 — Browser cannot reach the checkout page',
    '- Orders API · services/billing@v2 — Registry access denied',
  ].join('\n'));

  writeFileSync(verification, 'Commit: ' + sha + '\n## Evidence\n| AC1 | fail | Checkout crashes |');
  const failure = execFileSync(process.execPath, args, { encoding: 'utf8' });
  assert.doesNotMatch(failure, /AC1|Checkout crashes/);
  assert.match(failure, /services\/billing@v2/);

  writeFileSync(verification, 'Commit: ' + '1'.repeat(40) + '\n## Evidence');
  assert.match(spawnSync(process.execPath, args, { encoding: 'utf8' }).stderr, /stale coverage/);
  writeFileSync(verification, 'Commit: ' + sha + '\n## Evidence\n| AC1 | gapp | Browser unavailable |');
  assert.match(spawnSync(process.execPath, args, { encoding: 'utf8' }).stderr, /malformed evidence/);
});

test('MEI-291 AC4: draft PR warning names feature and unreadable-pack gap rows from a real verify-change report', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'katana-pr-pack-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const verification = join(root, 'verification.md');
  const baseSha = '1'.repeat(40);

  // Full verify-change report with criterion rows, Verification pack + Base SHA metadata, and Feature: gap rows
  writeFileSync(
    verification,
    [
      '# Verification report',
      '',
      `Commit: ${sha}`,
      'Branch: feat-orders-export',
      'Base:   main',
      '',
      '## Checks',
      '| Command | Exit | Result |',
      '|---|---|---|',
      '| `npm test` | 0 | pass |',
      'Checks left changes: none',
      '',
      '## Mutation',
      'Surviving mutants: not recorded',
      '',
      '## Evidence',
      `Evidence: ${join(root, 'evidence')}`,
      'Verification pack: /repo/docs/verification',
      `Base SHA: ${baseSha}`,
      '| Criterion | Result | Where |',
      '|---|---|---|',
      `| AC1 (R10) | evidence | orders-export/expired-session · HTTP 401 · \`${join(root, 'evidence/orders-export--expired-session.txt')}\` · commit ${sha} |`,
      `| Feature: orders-export/filtered-csv | gap | shared dependency src/seed.mjs changed · Missing ORDERS_API_TOKEN · commit ${sha} |`,
      `| Feature: cli-summary/summary-counts | evidence | shared dependency src/seed.mjs changed · Orders: 2 \\| Paid: 1 · \`${join(root, 'evidence/cli-summary--summary-counts.txt')}\` · commit ${sha} |`,
      '',
    ].join('\n'),
  );

  const gapOutput = execFileSync(process.execPath, [formatter, '--verification', verification], { encoding: 'utf8' });
  assert.equal(
    gapOutput.trim(),
    [
      draftRisk,
      '',
      `- Feature: orders-export/filtered-csv — shared dependency src/seed.mjs changed · Missing ORDERS_API_TOKEN · commit ${sha}`,
    ].join('\n'),
  );

  // Unreadable pack gap row also reaches the draft warning alongside passing fallback criterion evidence
  const unreadableReport = join(root, 'unreadable-verification.md');
  writeFileSync(
    unreadableReport,
    [
      '# Verification report',
      '',
      `Commit: ${sha}`,
      '',
      '## Checks',
      'Checks: skipped',
      '',
      '## Mutation',
      'Mutation: skipped',
      '',
      '## Evidence',
      `Evidence: ${join(root, 'evidence')}`,
      '| Criterion | Result | Where |',
      '|---|---|---|',
      `| Verification map | gap | Pack at docs/verification unreadable (missing pack README); regression coverage skipped; criteria exercised via fallback · commit ${sha} |`,
      `| AC1 (R10) | evidence | fallback · HTTP 401 · \`${join(root, 'evidence/AC1.txt')}\` · commit ${sha} |`,
      '',
    ].join('\n'),
  );
  const unreadableOut = execFileSync(process.execPath, [formatter, '--verification', unreadableReport], { encoding: 'utf8' });
  assert.equal(
    unreadableOut.trim(),
    [
      draftRisk,
      '',
      `- Verification map — Pack at docs/verification unreadable (missing pack README); regression coverage skipped; criteria exercised via fallback · commit ${sha}`,
    ].join('\n'),
  );

  // Mapped Feature: fail row is NOT reported as a gap (routed to fix cycles instead)
  const failReport = join(root, 'fail-verification.md');
  writeFileSync(
    failReport,
    [
      '# Verification report',
      '',
      `Commit: ${sha}`,
      '',
      '## Evidence',
      `Evidence: ${join(root, 'evidence')}`,
      `Base SHA: ${baseSha}`,
      '| Criterion | Result | Where |',
      '|---|---|---|',
      `| AC1 (R10) | evidence | orders-export/expired-session · HTTP 401 · \`${join(root, 'evidence/a.txt')}\` · commit ${sha} |`,
      `| Feature: cli-summary/summary-counts | fail | shared dependency src/seed.mjs changed · Expected Orders: 2 \\| Paid: 1, got Orders: 0 · \`${join(root, 'evidence/b.txt')}\` · commit ${sha} |`,
      '',
    ].join('\n'),
  );
  assert.equal(execFileSync(process.execPath, [formatter, '--verification', failReport], { encoding: 'utf8' }), '');
});
