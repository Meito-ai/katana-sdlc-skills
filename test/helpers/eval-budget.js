import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reconcileMonthlyLedger } from '../../eval/policy.js';

/** Explicitly establish an unused month for an isolated fake provider. */
export function unusedLedger(t) {
  const dir = mkdtempSync(join(tmpdir(), 'katana-offline-spend-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'monthly.json');
  reconcileMonthlyLedger(path, []);
  return path;
}
