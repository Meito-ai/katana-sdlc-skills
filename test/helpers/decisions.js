import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Records what `rounds.mjs begin` needs before a fix cycle reserves its number: the run's verification
 * boundary (once) and a `continue` decision for `cycle` at `pins` (`<sha>` or `<repo>=<sha>` values).
 */
export function allowCycle(run, cycle, ...pins) {
  const path = join(run, 'attempts.md');
  const history = existsSync(path) ? readFileSync(path, 'utf8') : '# Review attempts\n';
  const boundary = /^## Verification boundary$/m.test(history) ? [] : [
    '', '## Verification boundary',
    '- Requirements: the approved issue body',
    '- Obligations: every acceptance criterion as written; existing checks stay green',
    '- Cases: the criteria examples pass; the reported failure fails before the fix',
    '- Limits: the supplied examples only',
  ];
  appendFileSync(path, [
    ...(existsSync(path) ? [] : ['# Review attempts']),
    ...boundary,
    '', `## Decision cycle ${cycle}`,
    `- Pins: ${pins.join(' ')}`,
    '- Status: continue',
    '- IDs: none',
    '- Obligations: the failures of the previous round, against the approved criteria',
    '- Evidence: the previous round reports',
    '- Correction: fix the reported failures in place',
    '',
  ].join('\n'), 'utf8');
}
