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
