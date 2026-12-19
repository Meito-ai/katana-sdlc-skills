import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';

const LEDGER_MARKER = '<!-- katana:review-ledger:v1 -->';

/** The open findings a ledger file holds, and which of them block. */
function openFindings(path) {
  const findings = parseLedger(readFileSync(path, 'utf8')).filter((f) => f.verdict === 'open');
  return {
    open: findings.map((f) => f.id).sort(),
    blockers: findings.filter((f) => f.severity === 'Important' || f.decisionNeeded).map((f) => f.id),
  };
}

/** The `Remaining IDs` of the latest `## Round <round>` record, or null when that round has no reviewed record. */
function remainingIds(history, round) {
  const records = history.split(/^(?=## )/m).filter((s) => s.startsWith(`## Round ${round}\n`));
  const record = records.at(-1);
  if (!record || /^- Review:\s*skipped\b/im.test(record)) return null;
  const raw = /^- Remaining IDs:\s*(.*)$/m.exec(record)?.[1]?.trim();
  if (!raw) return null;
  return raw.toLowerCase() === 'none' ? [] : raw.split(/[,\s]+/).filter(Boolean).sort();
}

/** The run's ledger whose open findings are the previous round's remaining IDs. */
function currentLedger(run, remaining) {
  for (const name of readdirSync(run).filter((n) => n.endsWith('.md')).sort().reverse()) {
    const path = join(run, name);
    const text = readFileSync(path, 'utf8');
    if (text.includes(LEDGER_MARKER) && openFindings(path).open.join(',') === remaining.join(',')) return path;
  }
  return null;
}

/** A verification report stamped at `pins`: one `Commit:` line, or a participant row per `<repo>=<sha>` pin. */
function stampedReport(pins) {
  const repos = pins.filter((pin) => pin.includes('='));
  const stamp = repos.length === 0
    ? [`Commit: ${pins[0]}`]
    : ['## Participants', '| Repository | Role | Base | Revision |', '|---|---|---|---|',
      ...repos.map((pin) => { const [repo, sha] = pin.split('='); return `| ${repo} | target | base | ${sha} |`; })];
  return ['# Verification report', '', ...stamp, '', '## Checks', '| Command | Exit | Result |', '|---|---|---|', '| `npm test` | 1 | fail |', ''].join('\n');
}

/**
 * Records what `rounds.mjs begin` needs before a fix cycle reserves its number: the run's verification
 * boundary (once), a reassessment for cycles 2 and 3 when none is current, and a `continue` decision for
 * `cycle` at `pins` (`<sha>` or `<repo>=<sha>` values). The decision cites a verification report stamped at
 * the pins and, after a reviewed round, the run's ledger holding that round's remaining IDs, deciding each
 * open blocker in it. Pass `{ report, ledger, ids }` last to name them instead.
 */
export function allowCycle(run, cycle, ...args) {
  const options = typeof args.at(-1) === 'object' ? args.pop() : {};
  const pins = args;
  const path = join(run, 'attempts.md');
  const history = existsSync(path) ? readFileSync(path, 'utf8') : '# Review attempts\n';

  const report = options.report ?? join(run, `decision-${cycle}-evidence.md`);
  if (!options.report) writeFileSync(report, stampedReport(pins));
  const remaining = remainingIds(history, cycle - 1);
  const ledger = options.ledger ?? (remaining ? currentLedger(run, remaining) : null);
  const ids = options.ids ?? (ledger ? openFindings(ledger).blockers : []);
  const obligations = ids.length > 0
    ? ids.map((id) => `${id} -> the criterion its finding cites`).join('; ')
    : 'the failures of the previous round, against the approved criteria';

  const boundary = /^## Verification boundary$/m.test(history) ? [] : [
    '', '## Verification boundary',
    '- Requirements: the approved issue body',
    '- Obligations: every acceptance criterion as written; existing checks stay green',
    '- Cases: the criteria examples pass; the reported failure fails before the fix',
    '- Limits: the supplied examples only',
  ];
  // A reassessment is due when the cycle has none, or its pause was answered after the latest one.
  const lastAt = (heading) => history.lastIndexOf(`\n## ${heading} cycle ${cycle}\n`);
  const reassessed = lastAt('Reassessment') >= 0 && lastAt('Reassessment') > lastAt('Resolution');
  const reassessment = cycle < 2 || reassessed ? [] : [
    '', `## Reassessment cycle ${cycle}`,
    `- Pins: ${pins.join(' ')}`,
    '- Status: no-recurrence',
    '- Checked: the previous ledgers, attempts and failures',
    '- Blockers: 1 -> 1',
    '- Result: none recur',
  ];
  appendFileSync(path, [
    ...(existsSync(path) ? [] : ['# Review attempts']),
    ...boundary,
    ...reassessment,
    '', `## Decision cycle ${cycle}`,
    `- Pins: ${pins.join(' ')}`,
    '- Status: continue',
    `- IDs: ${ids.join(', ') || 'none'}`,
    `- Obligations: ${obligations}`,
    `- Evidence: ${[ledger, report].filter(Boolean).join('; ')}`,
    '- Correction: fix the reported failures in place',
    '',
  ].join('\n'), 'utf8');
}
