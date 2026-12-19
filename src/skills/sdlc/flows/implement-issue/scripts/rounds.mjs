#!/usr/bin/env node

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';

const limit = 3;
const fullSha = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const USAGE = `usage:
  rounds.mjs status <run>
  rounds.mjs begin <run> <round> <commit> | <repo>=<commit>...
  rounds.mjs complete <run> <round> <commit> | <repo>=<commit>... --verification <report> [--ledger <ledger>] [--prior-ledger <ledger>] [--coverage <report>] [--history <attempts>]
  rounds.mjs reassess <run> <cycle> <commit> | <repo>=<commit>... [--verification <report>] [--ledger <ledger>] [--history <attempts>]
  rounds.mjs route <run> --verification <report> [--ledger <ledger>] [--coverage <report>]
  rounds.mjs ready <checks-report> --commit <sha>`;
const OPTIONS = ['verification', 'ledger', 'prior-ledger', 'coverage', 'commit', 'history'];
const SCHEDULES = ['serial', 'overlapped', 'skipped'];
const LATER_ORIGINS = ['introduced-by-fix', 'regression-of-closed-finding', 'previously-missed', 'new-evidence'];
const VALID_OUTCOMES = ['open-pr', 'fix-cycle', 'stop-before-publish', 'failed-before-review', 'incomplete', 'accepted', 'revision needed', 'decision needed'];
const STAGES = ['Verification', 'Review', 'Validation', 'Fixes'];
const DISPATCHES_LINE = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?[*_]*Validator dispatches[*_]*:[*_]*[ \t]*[*_]*(\d+)[*_]*[ \t.]*$/i;
const PRELIM_DISPATCHES_LINE = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?[*_]*Preliminary validator dispatches[*_]*:[*_]*[ \t]*[*_]*(\d+)[*_]*[ \t.]*$/i;

/**
 * What a round pins: one commit for a single repo, or the head of every changed repo of a work item
 * across repos as `<repo>=<commit>`. Returns `{ commit }` or `{ commits: { repo: commit } }`.
 */
function parsePins(values, what) {
  const named = values.map((value) => /^([A-Za-z0-9._-]+)=(.*)$/.exec(value));
  if (named.every(Boolean) && named.length > 0) {
    const commits = {};
    for (const [, repo, commit] of named) {
      if (!fullSha.test(commit)) throw new Error(`${what}: ${repo} needs a full commit SHA`);
      if (Object.hasOwn(commits, repo)) throw new Error(`${what}: ${repo} named twice`);
      commits[repo] = commit;
    }
    return { commits };
  }
  if (named.some(Boolean) || values.length !== 1) throw new Error(`${what}: a round pins named repo heads or one commit, not both`);
  if (!fullSha.test(values[0])) throw new Error(`${what}: expected a full commit SHA`);
  return { commit: values[0] };
}

function pinsEqual(a, b) {
  if (Boolean(a.commits) !== Boolean(b.commits)) return false;
  if (a.commit) return a.commit.toLowerCase() === b.commit.toLowerCase();
  const keysA = Object.keys(a.commits).sort();
  const keysB = Object.keys(b.commits).sort();
  if (keysA.length !== keysB.length || keysA.some((k, i) => k !== keysB[i])) return false;
  return keysA.every((k) => a.commits[k].toLowerCase() === b.commits[k].toLowerCase());
}

function parsePinList(raw, what) {
  const parts = raw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  if (parts.length === 0) throw new Error(`${what}: missing commit pin`);
  return parsePins(parts, what);
}

function readMarker(run, round, state) {
  let value;
  try {
    value = readFileSync(join(run, `round-${round}.${state}`), 'utf8').trim();
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  try {
    return { round, ...parsePins(value.split('\n').map((line) => line.trim()).filter(Boolean), `round ${round}`) };
  } catch {
    throw new Error(`invalid ${state} commit for round ${round}`);
  }
}

function status(run) {
  let completed = null;
  let active = null;
  for (let round = 0; round <= limit; round++) {
    const begun = readMarker(run, round, 'start');
    const finished = readMarker(run, round, 'complete');
    if (!begun && !finished) continue;
    if (!begun || active || round !== (completed?.round ?? -1) + 1) {
      throw new Error(`inconsistent state for verification round ${round}`);
    }
    if (finished) completed = finished;
    else active = begun;
  }
  const invalid = invalidDecisions(run);
  return {
    completed, active, remaining: limit - (active?.round ?? completed?.round ?? 0), pending: pendingDecisions(run),
    ...(invalid.length > 0 ? { invalid } : {}),
  };
}

/** The failures one repo owns: failed checks to rerun, and open findings to address. */
const ownerOf = (owners, repo) => (owners[repo] ??= { checks: [], findings: [] });

function parseVerificationReport(markdown) {
  const text = markdown.replaceAll('\r\n', '\n');
  const sections = text.split(/^## /m);
  const failures = [];
  const gaps = [];
  const owners = {};
  const unattributed = [];
  const participants = {};
  const commit = /^Commit:[ \t]*(\S+)/m.exec(text)?.[1] ?? null;
  const handoff = /^Handoff:[ \t]*(\S+)/m.exec(text)?.[1] ?? null;

  const checksSection = sections.find((s) => s.startsWith('Checks\n'));
  if (checksSection) {
    const body = checksSection.split(/^### /m, 1)[0];
    for (const row of body.matchAll(/^\| `(.+)` \| (\d+) \| (pass|fail) \|$/gm)) {
      if (row[3] === 'fail') failures.push(`check failed: ${row[1].replaceAll('\\|', '|')} (exit ${row[2]})`);
    }
    // An integrated run copies the handoff's checks with the repo that ran each one.
    for (const row of body.matchAll(/^\| `?([A-Za-z0-9._-]+)`? \| `(.+)` \| (\d+) \| (pass|fail) \|$/gm)) {
      if (row[4] !== 'fail') continue;
      const failure = `check failed: ${row[2].replaceAll('\\|', '|')} (exit ${row[3]})`;
      failures.push(failure);
      ownerOf(owners, row[1]).checks.push(failure);
    }
    const handoffChecks = /^Handoff checks:[ \t]*(.+?)[ \t]*$/m.exec(body)?.[1];
    if (handoffChecks && handoffChecks !== 'pass') {
      failures.push(`handoff checks: ${handoffChecks}`);
      unattributed.push(`handoff checks: ${handoffChecks}`);
    }
    const dirty = /^Checks left changes:[ \t]*(.+)$/m.exec(body);
    if (dirty && dirty[1].trim() !== 'none') {
      failures.push(`checks left changes: ${dirty[1].trim()}`);
      unattributed.push(`checks left changes: ${dirty[1].trim()}`);
    }
  }

  const participantsSection = sections.find((s) => s.startsWith('Participants\n'));
  if (participantsSection) {
    for (const rawLine of participantsSection.split('\n').slice(1)) {
      const line = rawLine.trim();
      if (!line.startsWith('|') || !line.endsWith('|')) continue;
      const cells = line.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim());
      if (cells.length < 4 || cells[0] === 'Repository' || cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
      const [repo, role, , revision] = cells;
      if (repo && revision) participants[repo] = { role, revision };
    }
  }

  const mutationSection = sections.find((s) => s.startsWith('Mutation\n'));
  if (mutationSection && /^Mutation run:[ \t]*failed[ \t]*$/m.test(mutationSection)) {
    failures.push('mutation run failed');
    unattributed.push('mutation run failed');
  }

  const evidenceSection = sections.find((s) => s.startsWith('Evidence\n'));
  if (evidenceSection) {
    for (const rawLine of evidenceSection.split('\n').slice(1)) {
      const line = rawLine.trim();
      if (!line.startsWith('|') || !line.endsWith('|')) continue;
      const cells = line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((c) => c.trim().replaceAll('\\|', '|'));
      if (cells.length !== 3) continue;
      const [name, result, where] = cells;
      if (cells.join('|') === 'Criterion|Result|Where' || cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
      if (result === 'fail') {
        failures.push(`${name}: ${where}`);
        unattributed.push(`${name}: ${where}`);
      } else if (result === 'gap') gaps.push(`${name}: ${where}`);
    }
  }

  return { commit, handoff, participants, failures, gaps, owners, unattributed };
}

/** Parses every finding block of a review ledger, refusing preliminary ledgers. */
function parseLedgerFindings(text) {
  const normalized = text.replaceAll('\r\n', '\n');
  if (!normalized.includes('<!-- katana:review-ledger:v1 -->')) {
    throw new Error('ledger marker missing');
  }
  const outcome = ledgerOutcomeFrom(normalized);
  const findings = [];
  for (const block of normalized.split(/^## /m).slice(1)) {
    const field = (label) => new RegExp(`^- ${label}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(block)?.[1] ?? '';
    const repo = field('Repo');
    const revision = field('Revision');
    const roundRaw = field('Round');
    findings.push({
      id: block.split('\n', 1)[0].trim(),
      axis: field('Axis'),
      severity: field('Severity'),
      decisionNeeded: field('Decision needed') === 'yes',
      ...(repo ? { repo } : {}),
      ...(revision ? { revision } : {}),
      summary: field('Summary'),
      evidence: field('Evidence'),
      status: field('Status'),
      reason: field('Reason'),
      verdict: field('Verdict'),
      round: /^\d+$/.test(roundRaw) ? Number(roundRaw) : null,
    });
  }
  return { outcome, findings };
}

/** Open Important and decision-needed claims, including the implementer's latest reason. */
function blockingFindings(text) {
  const findings = [];
  for (const block of text.split(/^## /m).slice(1)) {
    const field = (label) => new RegExp(`^- ${label}:[ \\t]*(.*?)[ \\t]*$`, 'm').exec(block)?.[1] ?? '';
    const blocking = field('Severity') === 'Important' || field('Decision needed') === 'yes';
    if (field('Verdict') !== 'open' || !blocking) continue;
    const repo = field('Repo');
    findings.push({
      id: block.split('\n', 1)[0].trim(),
      ...(repo ? { repo } : {}),
      summary: field('Summary'),
      status: field('Status'),
      reason: field('Reason'),
    });
  }
  return findings;
}

function ledgerOutcomeFrom(text) {
  const firstBlock = text.search(/^## /m);
  const preamble = firstBlock === -1 ? text : text.slice(0, firstBlock);
  // A review that overlapped runtime verification is preliminary until it reconciles the final evidence.
  // Any Preliminary line refuses, even an empty one, as ledger.mjs readPreliminary and open-pr do.
  const preliminary = /^Preliminary:[ \t]*(.*?)[ \t]*$/m.exec(preamble);
  if (preliminary) throw new Error(`ledger is preliminary at ${preliminary[1] || 'no commit'}: reconcile the final evidence first`);
  const match = /^Outcome:[ \t]*(accepted|revision needed|decision needed)[ \t]*$/m.exec(preamble);
  if (!match) throw new Error('ledger has no valid Outcome line');
  return match[1];
}

function parseCoverageReport(coveragePath) {
  if (!coveragePath) return { commit: null, failures: [], gaps: [], validatorDispatches: null, preliminaryValidatorDispatches: null };
  const text = readFileSync(coveragePath, 'utf8').replaceAll('\r\n', '\n');
  const commit = /^Commit:[ \t]*(\S+)/m.exec(text)?.[1] ?? null;
  let validatorDispatches = null;
  let preliminaryValidatorDispatches = null;
  for (const line of text.split('\n')) {
    const m = DISPATCHES_LINE.exec(line);
    if (m) validatorDispatches = Number(m[1]);
    const p = PRELIM_DISPATCHES_LINE.exec(line);
    if (p) preliminaryValidatorDispatches = Number(p[1]);
  }
  const section = text.split(/^## /m).find((s) => s.startsWith('Cross-repo\n'));
  const failures = [];
  const gaps = [];
  if (!section) return { commit, failures, gaps, validatorDispatches, preliminaryValidatorDispatches };
  for (const rawLine of section.split('\n').slice(1)) {
    const line = rawLine.trim();
    if (!line.startsWith('|') || !line.endsWith('|')) continue;
    const cells = line
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map((c) => c.trim().replaceAll('\\|', '|'));
    if (cells.length !== 3) continue;
    const [name, result, where] = cells;
    if (cells.join('|') === 'Contract|Result|Where' || cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
    if (result === 'fail') failures.push(`contract failed: ${name}: ${where}`);
    else if (result === 'gap') gaps.push(`${name}: ${where}`);
  }
  return { commit, failures, gaps, validatorDispatches, preliminaryValidatorDispatches };
}

/** Splits Markdown into top-level `## <heading>` sections preserving order. */
function splitH2Sections(markdown) {
  const lines = markdown.replaceAll('\r\n', '\n').split('\n');
  const sections = [];
  let current = null;
  for (const line of lines) {
    if (line.startsWith('## ')) {
      current = { heading: line.slice(3).trim(), lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return sections;
}

/** Parses `- Key: value` (with optional indented `  - item` sub-bullets) from a section's lines up to the first `### `. */
function parseStructuredFields(lines) {
  const fields = new Map();
  let activeKey = null;
  for (const line of lines) {
    if (line.startsWith('### ')) break;
    const top = /^- ([^:]+):(.*)$/.exec(line);
    if (top) {
      activeKey = top[1].trim();
      const val = top[2].trim();
      fields.set(activeKey, { value: val, items: [] });
    } else if (activeKey && /^[ \t]+- /.test(line)) {
      fields.get(activeKey).items.push(line.replace(/^[ \t]+- /, '').trim());
    }
  }
  return fields;
}

// Kept identical to address.mjs normalizeClass so both tools agree on class identity.
const normalizeClass = (value) => String(value ?? '').toLowerCase().replace(/[^a-z0-9._-]+/g, ' ').trim();

/** Extracts recorded attempt entries from `## Attempts` in attempts.md. */
function parseAttemptsHistory(markdown) {
  const attempts = [];
  for (const sec of splitH2Sections(markdown)) {
    if (sec.heading !== 'Attempts') continue;
    let current = null;
    for (const line of sec.lines) {
      if (line.startsWith('### ')) {
        const h3 = /^### Cycle (\d+)\s*[·|-]\s*Attempt (\d+)\s*[·|-]\s*(.+)$/.exec(line.trim());
        if (h3) {
          current = { cycle: Number(h3[1]), attempt: Number(h3[2]), className: h3[3].trim(), fields: new Map() };
          attempts.push(current);
        } else {
          current = null;
        }
      } else if (current) {
        const field = /^- ([^:]+):(.*)$/.exec(line);
        if (field) current.fields.set(field[1].trim(), field[2].trim());
      }
    }
  }
  return attempts;
}

/** Returns any terminal `scope-conflict` recorded in `<run>/attempts.md` (either reassessment or attempt). */
function activeScopeConflicts(run) {
  const historyPath = join(run, 'attempts.md');
  if (!existsSync(historyPath)) return [];
  const markdown = readFileSync(historyPath, 'utf8');
  const conflicts = [];
  for (const sec of splitH2Sections(markdown)) {
    if (/^Reassessment cycle \d+$/.test(sec.heading)) {
      const fields = parseStructuredFields(sec.lines);
      if ((fields.get('Status')?.value ?? '').toLowerCase() === 'scope-conflict') {
        const cls = fields.get('Class')?.value ?? sec.heading;
        const detail = fields.get('Conflict')?.value ?? 'no viable correction fits approved scope';
        conflicts.push(`scope-conflict (${cls}): ${detail}`);
      }
    }
  }
  for (const a of parseAttemptsHistory(markdown)) {
    if ((a.fields.get('Result') ?? '').toLowerCase() === 'scope-conflict') {
      const detail = a.fields.get('Evidence') || 'no viable correction fits approved scope';
      conflicts.push(`scope-conflict (${a.className}): ${detail}`);
    }
  }
  return conflicts;
}

const BOUNDARY_FIELDS = ['Requirements', 'Obligations', 'Cases', 'Limits'];
const DECISION_FIELDS = ['Pins', 'Status', 'IDs', 'Obligations', 'Evidence'];
const CONTINUE_FIELDS = ['Correction'];
const PAUSE_FIELDS = ['Kind', 'Attempts', 'Budget', 'Recommendation', 'Question'];
const CLARIFY_FIELDS = ['Pins', 'Status', 'Clarify', 'Evidence'];
const PAUSE_KINDS = ['scope', 'expansion', 'no-credible-fix'];
const LEDGER_MARKER = '<!-- katana:review-ledger:v1 -->';

const historyOf = (run) => {
  const path = join(run, 'attempts.md');
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
};

/** A field's inline value, or its indented sub-bullets joined when the value is written below the key. */
const fieldText = (fields, key) => {
  const field = fields.get(key);
  if (!field) return '';
  return field.value || field.items.join('; ');
};

const missingFields = (fields, required) => required.filter((key) => !fieldText(fields, key));

const findingIds = (text) => [...new Set([...String(text ?? '').matchAll(/\bF\d+\b/g)].map((m) => m[0]))];

/** Why a resolution cannot release `pause`: scope and expansion need the engineer's answer; a missing fix also yields to a revised plan. */
function resolutionGaps(pause, fields) {
  const by = fieldText(fields, 'By').toLowerCase();
  const answer = { engineer: 'Answer', implementer: 'Plan' }[by];
  const gaps = missingFields(fields, answer ? ['Evidence', answer] : ['Evidence']).map((key) => `resolution missing ${key}`);
  if (!answer) gaps.push(`resolution By must be engineer or implementer (got "${by}")`);
  if (by === 'implementer' && pause.kind !== 'no-credible-fix') gaps.push(`only the engineer resolves a ${pause.kind || 'scope'} pause`);
  return gaps;
}

/**
 * Replays `## Decision cycle <n>` and `## Resolution cycle <n>` records in history order.
 *
 * - A `pause` stays pending until a valid resolution follows it; nothing else releases it.
 * - Only a `continue` recorded after every pause of its cycle is resolved may start that cycle.
 * - A `clarify` returns unsupported blockers to review once each and starts nothing.
 * - Any other Status is a malformed record: it blocks its cycle until a later, well-formed decision
 *   replaces it, and never opens a pause, so correcting a typo needs no engineer answer.
 *
 * Returns `{ pending, continues, invalid, clarified, answered }`; `continues` maps each cycle to `{ fields, index }`,
 * and `answered` lists each pause a valid resolution released, as `{ cycle, ids, by }`.
 */
function decisionState(historyText) {
  const open = new Map();
  const continues = new Map();
  const invalid = new Map();
  const clarified = new Map();
  const answered = [];
  splitH2Sections(historyText).forEach((sec, index) => {
    const heading = /^(Decision|Resolution) cycle (\d+)$/.exec(sec.heading);
    if (!heading) return;
    const cycle = Number(heading[2]);
    const fields = parseStructuredFields(sec.lines);
    const pause = open.get(cycle);
    if (heading[1] === 'Resolution') {
      if (!pause) return;
      const gaps = resolutionGaps(pause, fields);
      if (gaps.length === 0) {
        open.delete(cycle);
        answered.push({ cycle, ids: pause.ids, by: fieldText(fields, 'By').toLowerCase() });
      } else pause.reasons.push(...gaps);
      return;
    }
    if (pause) return;
    const status = fieldText(fields, 'Status').toLowerCase();
    continues.delete(cycle);
    invalid.delete(cycle);
    if (status === 'continue') {
      continues.set(cycle, { fields, index });
    } else if (status === 'clarify') {
      const ids = findingIds(fieldText(fields, 'Clarify'));
      const reasons = missingFields(fields, CLARIFY_FIELDS).map((key) => `Decision cycle ${cycle} missing ${key}`);
      for (const id of ids.filter((each) => clarified.has(each))) {
        reasons.push(`Decision cycle ${cycle}: ${id} already went back to review in cycle ${clarified.get(id)}; decide it (fix or pause) instead`);
      }
      if (reasons.length > 0) invalid.set(cycle, reasons);
      for (const id of ids) if (!clarified.has(id)) clarified.set(id, cycle);
      if (reasons.length === 0) invalid.set(cycle, [`Decision cycle ${cycle} returned ${ids.join(', ')} to review: after the clarifying re-review, append a new decision`]);
    } else if (status === 'pause') {
      const kind = fieldText(fields, 'Kind').toLowerCase();
      // Before the first review there are no findings to name: a build pause needs no IDs or Obligations.
      const required = [...DECISION_FIELDS, ...PAUSE_FIELDS].filter((key) => cycle > 0 || !['IDs', 'Obligations'].includes(key));
      const reasons = missingFields(fields, required).map((key) => `Decision cycle ${cycle} missing ${key}`);
      if (kind && !PAUSE_KINDS.includes(kind)) reasons.push(`Decision cycle ${cycle} Kind must be one of ${PAUSE_KINDS.join(', ')}`);
      open.set(cycle, { cycle, kind, question: fieldText(fields, 'Question'), reasons, ids: parseIdList(fieldText(fields, 'IDs')) });
    } else {
      invalid.set(cycle, [`Decision cycle ${cycle} Status must be continue, pause or clarify (got "${status}"): append a corrected decision`]);
    }
  });
  const pending = [...open.values()].map(({ reasons, ids, ...rest }) => (reasons.length > 0 ? { ...rest, reasons } : rest));
  return { pending, continues, invalid, clarified, answered };
}

const describePause = (p) => `paused at cycle ${p.cycle} (${p.kind || 'unknown'}): ${p.question || 'no question recorded'}`
  + (p.reasons ? ` [${p.reasons.join('; ')}]` : '');

/** The pauses still open in `<run>/attempts.md`. */
const pendingDecisions = (run) => decisionState(historyOf(run)).pending;

/** The decisions that block their cycle until a later record replaces them (malformed, or awaiting review). */
const invalidDecisions = (run) => [...decisionState(historyOf(run)).invalid].map(([cycle, reasons]) => ({ cycle, reasons }));

/** The latest `## Round <n>` record's fields, or null. */
const roundRecord = (historyText, round) => {
  const section = splitH2Sections(historyText).filter((s) => s.heading === `Round ${round}`).at(-1);
  return section ? parseStructuredFields(section.lines) : null;
};

/**
 * A decided finding must still be open after the previous round, when that round's record exists,
 * and the decision must name the obligation it violates. After a clarifying re-review, the evidence
 * check holds the decided IDs to that re-review's ledger instead.
 */
function decidedIdGaps(historyText, cycle, fields, clarified) {
  const ids = parseIdList(fieldText(fields, 'IDs'));
  const obligations = fieldText(fields, 'Obligations');
  const gaps = ids
    .filter((id) => !findingIds(obligations).includes(id))
    .map((id) => `Decision cycle ${cycle}: ${id} is not tied to an obligation`);
  const previous = roundRecord(historyText, cycle - 1);
  if (previous && clarified.length === 0) {
    const open = new Set(parseIdList(fieldText(previous, 'Remaining IDs')));
    for (const id of ids.filter((each) => !open.has(each))) {
      gaps.push(`Decision cycle ${cycle}: ${id} is not an open finding of round ${cycle - 1}`);
    }
  }
  return gaps;
}

/** Report paths a decision's `Evidence` cites, resolved against the run folder. */
const citedPaths = (run, evidence) => [...new Set([...evidence.matchAll(/(?:^|[\s;,(`])([^\s;,()`]+\.md)\b/g)].map((m) => m[1]))]
  .filter((path) => !/(^|\/)attempts\.md$/.test(path))
  .map((path) => ({ cited: path, full: isAbsolute(path) ? path : join(run, path) }));

/**
 * The evidence a continue decision rests on must still hold at its pins: every cited report exists, a
 * verification report is stamped at the pins, and after a reviewed round the cited ledger is the current
 * one and every open blocker in it is decided. After a clarify, the current ledger is the re-review's:
 * it carries each clarified finding as `answered` (closed, or kept open), keeps every other remaining
 * finding open, and may add new ones.
 */
function evidenceGaps(run, historyText, cycle, fields, pinned, clarified, preClarify = new Set()) {
  const label = `Decision cycle ${cycle}`;
  const cited = citedPaths(run, fieldText(fields, 'Evidence'));
  if (cited.length === 0) return [`${label} Evidence must cite the reports it rests on (paths in the run folder)`];
  const gaps = [];
  const previous = roundRecord(historyText, cycle - 1);
  const reviewSkipped = /^skipped\b/i.test(fieldText(previous ?? new Map(), 'Review'));
  const ledgers = [];
  let stamped = 0;
  for (const { cited: path, full } of cited) {
    if (!existsSync(full)) {
      gaps.push(`${label} cites ${path}, which is missing: reverify, then decide again`);
      continue;
    }
    const text = readFileSync(full, 'utf8').replaceAll('\r\n', '\n');
    if (text.includes(LEDGER_MARKER)) {
      ledgers.push({ path, full, text });
      continue;
    }
    const report = parseVerificationReport(text);
    if (!report.commit && Object.keys(report.participants).length === 0) continue;
    const pinErrors = [];
    reconcileVerificationPins(report, pinned, reviewSkipped, pinErrors);
    if (pinErrors.length > 0) gaps.push(`${label} cites ${path}, not current at the decision pins: ${pinErrors.join('; ')}`);
    else stamped += 1;
  }
  if (gaps.length === 0 && stamped === 0) gaps.push(`${label} Evidence must cite a verification report stamped at the decision pins`);
  const reviewed = previous && !reviewSkipped && fieldText(previous, 'Remaining IDs');
  if (reviewed && ledgers.length === 0) gaps.push(`${label} Evidence must cite the review ledger of round ${cycle - 1}`);
  const ledger = ledgers.at(-1);
  if (!ledger) return gaps;
  let findings;
  try {
    findings = parseLedgerFindings(ledger.text).findings;
  } catch (err) {
    return [...gaps, `${label} cites ${ledger.path}, which does not parse: ${err.message}`];
  }
  const openIds = findings.filter((f) => f.verdict === 'open').map((f) => f.id).sort();
  const decided = new Set(parseIdList(fieldText(fields, 'IDs')));
  if (reviewed && clarified.length > 0) {
    const status = new Map(findings.map((f) => [f.id, (f.status ?? '').toLowerCase()]));
    const stale = [
      ...clarified.filter((id) => status.get(id) !== 'answered').map((id) => `${id} not answered`),
      ...parseIdList(fieldText(previous, 'Remaining IDs')).filter((id) => !clarified.includes(id) && !openIds.includes(id))
        .map((id) => `${id} no longer open`),
    ];
    if (preClarify.has(ledger.full)) stale.unshift('the ledger the clarify rested on');
    if (stale.length > 0) gaps.push(`${label} cites ${ledger.path}, not the clarifying re-review (${stale.join(', ')}): cite the ledger that re-review wrote to a new path`);
    for (const id of [...decided].filter((each) => !openIds.includes(each))) gaps.push(`${label}: ${id} is not open in ${ledger.path}`);
  } else if (reviewed) {
    const remaining = parseIdList(fieldText(previous, 'Remaining IDs')).sort();
    if (openIds.join(',') !== remaining.join(',')) {
      gaps.push(`${label} cites ${ledger.path}, whose open findings (${openIds.join(', ') || 'none'}) are not round ${cycle - 1}'s (${remaining.join(', ') || 'none'}): cite the current ledger`);
    }
  }
  const omitted = blockingFindings(ledger.text).map((f) => f.id).filter((id) => !decided.has(id));
  if (omitted.length > 0) {
    gaps.push(`${label} omits open blockers ${omitted.join(', ')}: decide each in IDs, or return an unsupported one to review with Status: clarify`);
  }
  return gaps;
}

/**
 * IDs a fix worker found to need a capability beyond approved scope, with no engineer answer since. An
 * expansion from cycle `<a>` is answered only by a valid engineer resolution of a later cycle's pause that
 * names its ID (a pause the gate held, not one recorded while another was open), wherever in
 * `attempts.md` the attempt was written.
 */
function expansionGaps(historyText, cycle, fields, answered) {
  const byEngineer = answered.filter((answer) => answer.by === 'engineer');
  const pending = new Set(parseAttemptsHistory(historyText)
    .filter((attempt) => (attempt.fields.get('Result') ?? '').toLowerCase() === 'expansion')
    .flatMap((attempt) => parseIdList(attempt.fields.get('IDs'))
      .filter((id) => !byEngineer.some((answer) => answer.ids.includes(id) && answer.cycle > attempt.cycle))));
  return parseIdList(fieldText(fields, 'IDs'))
    .filter((id) => pending.has(id))
    .map((id) => `Decision cycle ${cycle}: ${id} needs work beyond approved scope (a fix attempt returned expansion); pause for the engineer first`);
}

/**
 * Why cycle `<round>` (1-3) may not reserve its number at `pinned`. The latest verification boundary
 * precedes the cycle's latest decision, which continues at these pins on current evidence; cycles 2 and 3
 * also need their reassessment, recorded before that decision.
 */
function decisionGate(run, historyText, round, pinned) {
  const { pending, continues, invalid, answered } = decisionState(historyText);
  if (pending.length > 0) return pending.map(describePause);
  if (invalid.has(round)) return invalid.get(round);
  const sections = splitH2Sections(historyText);
  const boundaryAt = sections.findLastIndex((s) => s.heading === 'Verification boundary');
  if (boundaryAt < 0) return ['missing "## Verification boundary": record what the checks must demonstrate before any fix'];
  const boundaryGaps = missingFields(parseStructuredFields(sections[boundaryAt].lines), BOUNDARY_FIELDS);
  if (boundaryGaps.length > 0) return [`Verification boundary missing ${boundaryGaps.join(', ')}`];

  const decision = continues.get(round);
  if (!decision) return [`missing "## Decision cycle ${round}" with Status: continue, recorded after any pause of that cycle is resolved`];
  if (boundaryAt > decision.index) {
    return [`the verification boundary changed after "## Decision cycle ${round}": re-read the requirements and decide again`];
  }
  const { fields } = decision;
  const reasons = missingFields(fields, [...DECISION_FIELDS, ...CONTINUE_FIELDS]).map((key) => `Decision cycle ${round} missing ${key}`);
  const clarifies = sections.filter((s, index) => index < decision.index && s.heading === `Decision cycle ${round}`)
    .map((s) => parseStructuredFields(s.lines))
    .filter((f) => fieldText(f, 'Status').toLowerCase() === 'clarify');
  const clarified = clarifies.flatMap((f) => findingIds(fieldText(f, 'Clarify')));
  // The ledgers a clarify rested on, counting only one that sent a finding back (a repeat is refused).
  const sentBack = new Set(splitH2Sections(historyText).slice(0, sections.findIndex((s) => s.heading === `Decision cycle ${round}`))
    .filter((s) => /^Decision cycle \d+$/.test(s.heading)).map((s) => parseStructuredFields(s.lines))
    .filter((f) => fieldText(f, 'Status').toLowerCase() === 'clarify').flatMap((f) => findingIds(fieldText(f, 'Clarify'))));
  const preClarify = new Set(clarifies.flatMap((f) => {
    const fresh = findingIds(fieldText(f, 'Clarify')).filter((id) => !sentBack.has(id));
    fresh.forEach((id) => sentBack.add(id));
    return fresh.length > 0 ? citedPaths(run, fieldText(f, 'Evidence')).map(({ full }) => full) : [];
  }));
  reasons.push(...decidedIdGaps(historyText, round, fields, clarified));
  const pinsRaw = fieldText(fields, 'Pins');
  if (pinsRaw) {
    try {
      if (!pinsEqual(parsePinList(pinsRaw, `Decision cycle ${round} Pins`), pinned)) {
        reasons.push(`Decision cycle ${round} pins (${pinsRaw}) are stale: reassess at the current commits`);
      }
    } catch (err) {
      reasons.push(err.message);
    }
  }
  if (round >= 2) {
    const reassessment = reassessmentRecord(historyText, round, pinned);
    const reassessedAt = sections.findLastIndex((s) => s.heading === `Reassessment cycle ${round}`);
    if (!reassessment.valid) reasons.push(...reassessment.reasons.map((reason) => `reassessment: ${reason}`));
    else if (reassessedAt > decision.index) reasons.push(`"## Reassessment cycle ${round}" must precede its decision: decide again`);
  }
  if (fieldText(fields, 'Evidence')) reasons.push(...evidenceGaps(run, historyText, round, fields, pinned, clarified, preClarify));
  reasons.push(...expansionGaps(historyText, round, fields, answered));
  return reasons;
}

function parseIdList(raw) {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'none') return [];
  return trimmed.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
}

function parseStageEntry(stage, field, errors) {
  if (!field) {
    errors.push(`missing stage record for ${stage}`);
    return null;
  }
  const entries = field.items.length > 0 ? field.items : (field.value ? [field.value] : []);
  if (entries.length === 0) {
    errors.push(`${stage}: stage record is empty`);
    return null;
  }
  if (entries.length === 1) {
    const skipped = /^skipped(?:\s*\((.*)\)|\s*:\s*(.*))?$/i.exec(entries[0]);
    if (skipped) {
      const reason = (skipped[1] ?? skipped[2] ?? '').trim();
      if (!reason) {
        errors.push(`${stage}: skipped stage requires a reason`);
        return null;
      }
      return { kind: 'skipped', reason, dispatches: [], count: 0 };
    }
    const unavail = /^unavailable(?:\s*\((.*)\)|\s*:\s*(.*))?$/i.exec(entries[0]);
    if (unavail) {
      const reason = (unavail[1] ?? unavail[2] ?? '').trim();
      if (!reason) {
        errors.push(`${stage}: unavailable observation requires a reason`);
        return null;
      }
      return { kind: 'unavailable', reason, dispatches: [], count: null };
    }
  }
  const seenIds = new Set();
  const seenPairs = new Set();
  const dispatches = [];
  let count = 0;
  for (const entry of entries) {
    const idMatch = /^#(\d+)\b/.exec(entry);
    const dispatchMatch = /\bdispatch=(\S+)/.exec(entry);
    const returnMatch = /\breturn=(\S+)/.exec(entry);
    const countMatch = /\bcount=(\d+)\b/.exec(entry);
    if (!idMatch || !dispatchMatch || !returnMatch) {
      errors.push(`${stage}: malformed dispatch entry "${entry}" (expected "#<n> dispatch=<ISO> return=<ISO>")`);
      continue;
    }
    const id = idMatch[1];
    if (seenIds.has(id)) {
      errors.push(`${stage}: duplicate dispatch #${id} (count each retry once)`);
      continue;
    }
    seenIds.add(id);
    const dTs = dispatchMatch[1];
    const rTs = returnMatch[1];
    if (!isoTimestamp.test(dTs) || Number.isNaN(Date.parse(dTs))) {
      errors.push(`${stage} #${id}: invalid dispatch timestamp "${dTs}"`);
      continue;
    }
    if (!isoTimestamp.test(rTs) || Number.isNaN(Date.parse(rTs))) {
      errors.push(`${stage} #${id}: invalid return timestamp "${rTs}"`);
      continue;
    }
    if (Date.parse(rTs) < Date.parse(dTs)) {
      errors.push(`${stage} #${id}: return timestamp ${rTs} is before dispatch ${dTs}`);
      continue;
    }
    const pairKey = `${dTs}|${rTs}`;
    if (seenPairs.has(pairKey)) {
      errors.push(`${stage} #${id}: duplicate dispatch/return timestamps (count each retry once)`);
      continue;
    }
    seenPairs.add(pairKey);
    const entryCount = countMatch ? Number(countMatch[1]) : 1;
    count += entryCount;
    dispatches.push({ id: Number(id), dispatch: dTs, return: rTs, count: entryCount });
  }
  return { kind: 'dispatched', dispatches, count };
}

function parseOriginsField(field, errors) {
  if (!field) {
    errors.push('missing New finding origins');
    return new Map();
  }
  const entries = field.items.length > 0 ? field.items : (field.value && field.value.toLowerCase() !== 'none' ? [field.value] : []);
  const origins = new Map();
  for (const entry of entries) {
    const m = /^(F\d+)\s*:\s*([a-z-]+)\s*\((.+)\)$/.exec(entry);
    if (!m) {
      errors.push(`New finding origins: malformed entry "${entry}" (expected "F<n>: <origin> (<evidence>)")`);
      continue;
    }
    const [, id, origin, evidence] = m;
    if (origins.has(id)) {
      errors.push(`New finding origins: ${id} listed twice`);
      continue;
    }
    if (!evidence.trim()) {
      errors.push(`New finding origins: ${id} missing supporting evidence`);
      continue;
    }
    origins.set(id, { origin, evidence: evidence.trim() });
  }
  return origins;
}

/** Verifies that `verification` matches `pinned` commits (single-repo `Commit:` or multi-repo `## Participants`). */
function reconcileVerificationPins(verification, pinned, reviewSkipped, errors) {
  if (pinned.commit) {
    if (!verification.commit || verification.commit.toLowerCase() !== pinned.commit.toLowerCase()) {
      errors.push(`verification report commit (${verification.commit ?? 'none'}) does not match pinned commit ${pinned.commit}`);
    }
    return;
  }
  const partKeys = Object.keys(verification.participants);
  if (partKeys.length === 0) {
    // Allow a single-repo checks report only on failure-before-review when its Commit matches one pinned repo head.
    const matchesOneRepo = reviewSkipped && verification.commit
      && Object.values(pinned.commits).some((sha) => sha.toLowerCase() === verification.commit.toLowerCase());
    if (!matchesOneRepo) {
      errors.push('multi-repo verification report missing ## Participants pins');
    }
    return;
  }
  for (const [repo, sha] of Object.entries(pinned.commits)) {
    const part = verification.participants[repo];
    if (!part) {
      errors.push(`verification report missing participant pin for ${repo}`);
    } else if (part.revision.toLowerCase() !== sha.toLowerCase()) {
      errors.push(`verification report ${repo} revision (${part.revision}) does not match pinned head ${sha}`);
    }
  }
}

/** Reconciles ledger IDs, closure transitions and new finding origins against the round record. */
function reconcileLedger(round, pinned, fields, stages, verification, options, errors) {
  const reviewSkipped = stages.Review?.kind === 'skipped';
  const closedField = fields.get('Closed IDs');
  const remainingField = fields.get('Remaining IDs');
  if (!closedField || !closedField.value) errors.push('missing Closed IDs');
  if (!remainingField || !remainingField.value) errors.push('missing Remaining IDs');
  const closedRecorded = parseIdList(closedField?.value);
  const remainingRecorded = parseIdList(remainingField?.value);
  const origins = parseOriginsField(fields.get('New finding origins'), errors);

  if (!options.ledger) {
    if (!reviewSkipped) {
      errors.push('missing --ledger when review stage is not skipped');
    } else {
      if (stages.Validation && stages.Validation.kind !== 'skipped') {
        errors.push('Validation must be skipped when Review is skipped before review');
      }
      if (verification && verification.failures.length === 0) {
        errors.push('cannot skip review on passing verification without a failure before review');
      }
      if (closedRecorded.length > 0) {
        errors.push(`Closed IDs must be none when review was skipped (got ${closedRecorded.join(', ')})`);
      }
      if (origins.size > 0) {
        errors.push('New finding origins must be none when review was skipped');
      }
    }
    return null;
  }

  if (reviewSkipped) {
    errors.push('Review stage is marked skipped even though --ledger was provided');
  }
  if (!existsSync(options.ledger)) {
    errors.push(`ledger not found: ${options.ledger}`);
    return null;
  }

  let current = null;
  try {
    current = parseLedgerFindings(readFileSync(options.ledger, 'utf8'));
  } catch (err) {
    errors.push(`ledger error: ${err.message}`);
    return null;
  }

  let prior = null;
  if (options['prior-ledger']) {
    if (!existsSync(options['prior-ledger'])) {
      errors.push(`prior ledger not found: ${options['prior-ledger']}`);
    } else {
      try {
        prior = parseLedgerFindings(readFileSync(options['prior-ledger'], 'utf8'));
      } catch (err) {
        errors.push(`prior ledger error: ${err.message}`);
      }
    }
  }

  if (round > 0 && !prior && current.findings.some((f) => f.verdict === 'closed' || (f.round ?? 1) > 1)) {
    errors.push(`missing --prior-ledger for re-review round ${round}`);
  }

  const expectedClosed = prior
    ? (() => {
        const priorOpen = new Set(prior.findings.filter((f) => f.verdict === 'open').map((f) => f.id));
        return current.findings.filter((f) => f.verdict === 'closed' && priorOpen.has(f.id)).map((f) => f.id).sort();
      })()
    : current.findings.filter((f) => f.verdict === 'closed').map((f) => f.id).sort();

  const actualClosed = [...closedRecorded].sort();
  if (closedField?.value && actualClosed.join(',') !== expectedClosed.join(',')) {
    errors.push(`Closed IDs (${actualClosed.join(', ') || 'none'}) do not match ledger (${expectedClosed.join(', ') || 'none'})`);
  }

  const expectedRemaining = current.findings.filter((f) => f.verdict === 'open').map((f) => f.id).sort();
  const actualRemaining = [...remainingRecorded].sort();
  if (remainingField?.value && actualRemaining.join(',') !== expectedRemaining.join(',')) {
    errors.push(`Remaining IDs (${actualRemaining.join(', ') || 'none'}) do not match open findings (${expectedRemaining.join(', ') || 'none'})`);
  }

  const priorIds = new Set((prior?.findings ?? []).map((f) => f.id));
  const closedPool = new Set([
    ...(prior?.findings ?? []).filter((f) => f.verdict === 'closed').map((f) => f.id),
    ...current.findings.filter((f) => f.verdict === 'closed').map((f) => f.id),
  ]);
  const newIds = current.findings.filter((f) => !priorIds.has(f.id)).map((f) => f.id).sort();
  const originIds = [...origins.keys()].sort();
  if (originIds.join(',') !== newIds.join(',')) {
    errors.push(`New finding origins (${originIds.join(', ') || 'none'}) do not match new findings (${newIds.join(', ') || 'none'})`);
  }

  const isInitialDiscovery = round === 0 || !prior;
  for (const [id, { origin, evidence }] of origins.entries()) {
    const finding = current.findings.find((f) => f.id === id);
    if (pinned.commits && finding?.repo && finding.revision) {
      const expectedRev = pinned.commits[finding.repo];
      if (expectedRev && finding.revision.toLowerCase() !== expectedRev.toLowerCase()) {
        errors.push(`New finding ${id} revision (${finding.revision}) does not match pinned ${finding.repo} head ${expectedRev}`);
      }
    }
    if (isInitialDiscovery) {
      if (origin !== 'initial') {
        errors.push(`New finding ${id} in initial review must have origin "initial" (got "${origin}")`);
      }
    } else if (origin === 'initial') {
      errors.push(`New finding ${id} in cycle ${round} cannot use origin "initial"; use ${LATER_ORIGINS.join(', ')}`);
    } else if (!LATER_ORIGINS.includes(origin)) {
      errors.push(`New finding ${id} has invalid origin "${origin}" (expected ${LATER_ORIGINS.join(', ')})`);
    } else if (origin === 'regression-of-closed-finding') {
      const cited = [...evidence.matchAll(/\b(F\d+)\b/g)].map((m) => m[1]);
      if (cited.length === 0 || !cited.some((cid) => closedPool.has(cid))) {
        errors.push(`New finding ${id} (regression-of-closed-finding) must cite a closed finding ID in evidence (got "${evidence}")`);
      }
    }
  }

  return current;
}

/** Reconciles coverage commit pin and validator dispatch count. */
function reconcileCoverage(pinned, schedule, stages, options, errors) {
  if (!options.coverage) return null;
  if (!existsSync(options.coverage)) {
    errors.push(`coverage report not found: ${options.coverage}`);
    return null;
  }
  const cov = parseCoverageReport(options.coverage);
  if (pinned.commit && cov.commit && cov.commit.toLowerCase() !== pinned.commit.toLowerCase()) {
    errors.push(`coverage report commit (${cov.commit}) does not match pinned commit ${pinned.commit}`);
  }
  if (cov.validatorDispatches !== null && stages.Validation && stages.Validation.kind !== 'unavailable') {
    const expected = schedule === 'overlapped' && cov.preliminaryValidatorDispatches !== null
      ? cov.validatorDispatches + cov.preliminaryValidatorDispatches
      : cov.validatorDispatches;
    if (stages.Validation.count !== expected) {
      errors.push(`Validation validator dispatches (${stages.Validation.count}) do not match coverage report (${expected})`);
    }
  }
  return cov;
}

/** Reconciles Attempts, Recurrences, Duration, Tokens and Outcome against recorded evidence. */
function reconcileSummary(round, fields, historyText, stages, verification, currentLedger, coverage, errors) {
  const attemptsRaw = fields.get('Attempts')?.value ?? '';
  if (!/^\d+$/.test(attemptsRaw)) {
    errors.push(`Attempts must be a non-negative integer (got "${attemptsRaw}")`);
  } else {
    const hasAttemptsSection = splitH2Sections(historyText).some((s) => s.heading === 'Attempts');
    const recordedAttempts = parseAttemptsHistory(historyText).filter((a) => a.cycle === round);
    const recordedCount = Number(attemptsRaw);
    if ((hasAttemptsSection || recordedCount > 0) && recordedCount !== recordedAttempts.length) {
      errors.push(`Attempts (${attemptsRaw}) disagrees with ${recordedAttempts.length} recorded attempt(s) for cycle ${round}`);
    }
  }

  const recurrencesRaw = fields.get('Recurrences')?.value ?? '';
  const recMatch = /^(?:(none)|(\d+)(?:\s*\(.+\))?)$/i.exec(recurrencesRaw);
  if (!recMatch) {
    errors.push(`Recurrences must be "none" or a non-negative integer (got "${recurrencesRaw}")`);
  } else {
    const recCount = recMatch[1] ? 0 : Number(recMatch[2]);
    const reassessSec = splitH2Sections(historyText).find((s) => s.heading === `Reassessment cycle ${round}`);
    if (reassessSec) {
      const rFields = parseStructuredFields(reassessSec.lines);
      const rStatus = (rFields.get('Status')?.value ?? '').toLowerCase();
      const expectedRec = rStatus === 'no-recurrence'
        ? 0
        : rStatus === 'scope-conflict'
          ? 1
          : reassessSec.lines.filter((l) => /^### Recurrence\s*[·|-]\s*/.test(l.trim())).length;
      if (recCount !== expectedRec) {
        errors.push(`Recurrences (${recCount}) disagrees with Reassessment cycle ${round} (${expectedRec})`);
      }
    }
  }

  const durationRaw = fields.get('Duration')?.value ?? '';
  if (!/^(?:measured\s+\S.+|estimated\s+\S.+\(.+\)|unavailable\s*\(.+\))$/i.test(durationRaw)) {
    errors.push(`Duration must be "measured <value>", "estimated <value> (<reason>)", or "unavailable (<reason>)" (got "${durationRaw}")`);
  }

  const tokensRaw = fields.get('Tokens')?.value ?? '';
  const tokensValid = /^(?:\d[\d,_]*|(?:(?:input|output|total)=\d+\s*)+|unavailable\s*\(.+\))$/i.test(tokensRaw);
  if (!tokensValid) {
    errors.push(`Tokens must be a count/breakdown or "unavailable (<reason>)" with a reason (got "${tokensRaw}")`);
  }

  const outcomeRaw = fields.get('Outcome')?.value ?? '';
  if (!VALID_OUTCOMES.includes(outcomeRaw)) {
    errors.push(`Outcome must be one of ${VALID_OUTCOMES.join(', ')} (got "${outcomeRaw}")`);
    return;
  }

  const reviewSkipped = stages.Review?.kind === 'skipped';
  if (reviewSkipped) {
    if (!['failed-before-review', 'incomplete', 'stop-before-publish'].includes(outcomeRaw)) {
      errors.push(`Outcome "${outcomeRaw}" is inconsistent with skipped review before failure`);
    }
    return;
  }

  if (verification && currentLedger) {
    const hasFailure = verification.failures.length > 0
      || (coverage?.failures.length ?? 0) > 0
      || currentLedger.outcome !== 'accepted';
    if (hasFailure && ['open-pr', 'accepted'].includes(outcomeRaw)) {
      errors.push(`Outcome "${outcomeRaw}" disagrees with failing verification or non-accepted ledger (${currentLedger.outcome})`);
    } else if (!hasFailure && !['open-pr', 'accepted'].includes(outcomeRaw)) {
      errors.push(`Outcome "${outcomeRaw}" disagrees with passing verification and accepted ledger`);
    }
  }
}

/** Validates round `<round>` record in `attempts.md` against pins, verification, ledger and coverage before writing the completion marker. */
function validateRoundCompletion(run, round, pinned, options) {
  const historyPath = options.history ?? join(run, 'attempts.md');
  if (!existsSync(historyPath)) {
    throw new Error(`cannot complete round ${round}: missing attempt history at ${historyPath}`);
  }
  const historyText = readFileSync(historyPath, 'utf8');
  const roundSections = splitH2Sections(historyText).filter((s) => s.heading === `Round ${round}`);
  if (roundSections.length === 0) {
    throw new Error(`cannot complete round ${round}: missing "## Round ${round}" record in ${historyPath}`);
  }
  if (roundSections.length > 1) {
    throw new Error(`cannot complete round ${round}: duplicate "## Round ${round}" record in ${historyPath}`);
  }

  const fields = parseStructuredFields(roundSections[0].lines);
  const errors = [];

  const schedule = fields.get('Schedule')?.value ?? '';
  if (!SCHEDULES.includes(schedule)) {
    errors.push(`Schedule must be one of ${SCHEDULES.join(', ')} (got "${schedule}")`);
  }
  const workerLimitRaw = fields.get('Worker limit')?.value ?? '';
  const workerLimit = /^\d+$/.test(workerLimitRaw) ? Number(workerLimitRaw) : NaN;
  if (!Number.isInteger(workerLimit) || workerLimit < 1) {
    errors.push(`Worker limit must be a positive integer (got "${workerLimitRaw}")`);
  } else if (schedule === 'overlapped' && workerLimit < 2) {
    errors.push(`overlapped schedule requires worker limit >= 2 (got ${workerLimit})`);
  }

  const recordedPinsRaw = fields.get('Reviewed commits')?.value ?? '';
  try {
    const recordedPins = parsePinList(recordedPinsRaw, `round ${round} Reviewed commits`);
    if (!pinsEqual(recordedPins, pinned)) {
      errors.push(`Reviewed commits in attempts.md (${recordedPinsRaw}) do not match completed pin(s)`);
    }
  } catch (err) {
    errors.push(err.message);
  }

  const stages = {};
  for (const stage of STAGES) {
    stages[stage] = parseStageEntry(stage, fields.get(stage), errors);
  }
  if (stages.Verification?.kind === 'skipped') {
    errors.push('Verification stage cannot be skipped when completing a round');
  }

  if (!options.verification) {
    errors.push('missing --verification report for round completion');
  } else if (!existsSync(options.verification)) {
    errors.push(`verification report not found: ${options.verification}`);
  }
  const verification = options.verification && existsSync(options.verification)
    ? parseVerificationReport(readFileSync(options.verification, 'utf8'))
    : null;
  if (verification) {
    reconcileVerificationPins(verification, pinned, stages.Review?.kind === 'skipped', errors);
  }

  const currentLedger = reconcileLedger(round, pinned, fields, stages, verification, options, errors);
  const coverage = reconcileCoverage(pinned, schedule, stages, options, errors);
  reconcileSummary(round, fields, historyText, stages, verification, currentLedger, coverage, errors);

  if (errors.length > 0) {
    throw new Error(`round ${round} record invalid:\n- ${errors.join('\n- ')}`);
  }
}

/**
 * The open-blocker trend across reviewed rounds (`Blockers: 9 -> 12`). Rising blockers or a recurring
 * cause must say what grew and whether a simpler design meets the same obligations; the counts only
 * decide which explanation is owed, never whether the run continues.
 */
function trendGaps(fields, statusVal) {
  const raw = fields.get('Blockers')?.value ?? '';
  if (!raw) return ['missing Blockers trend ("<round 0> -> ... -> <latest>" open blockers)'];
  if (!/^\d+(?:\s*->\s*\d+)+$/.test(raw)) return [`Blockers must read "<n> -> <n>" across rounds (got "${raw}")`];
  const counts = raw.split('->').map(Number);
  // Growth is measured against the lowest earlier round, so 2 -> 9 -> 8 still grew.
  const grew = counts.at(-1) > Math.min(...counts.slice(0, -1));
  if (!grew && statusVal !== 'recurrence') return [];
  return missingFields(fields, ['Growth', 'Simpler design']).map((key) => `missing ${key} (blockers ${grew ? 'grew' : 'recur'})`);
}

/** Validates cycle 2 or 3 recurrence reassessment before edits and checks whether a saved assessment is reusable on resume. */
function checkReassessment(run, cycle, pinned, options) {
  if (cycle !== 2 && cycle !== 3) {
    throw new Error(`reassessment applies to cycles 2 and 3 (got ${cycle})`);
  }
  const historyPath = options.history ?? join(run, 'attempts.md');
  if (!existsSync(historyPath)) {
    throw new Error(`required reassessment evidence missing: ${historyPath}`);
  }
  const hasLedger = Boolean(options.ledger && existsSync(options.ledger));
  const hasVerification = Boolean(options.verification && existsSync(options.verification));
  if (!hasLedger && !hasVerification) {
    throw new Error('required reassessment evidence missing: pass readable --ledger and/or --verification');
  }
  if (options.ledger && !existsSync(options.ledger)) {
    throw new Error(`required reassessment evidence missing: ${options.ledger}`);
  }
  if (options.verification && !existsSync(options.verification)) {
    throw new Error(`required reassessment evidence missing: ${options.verification}`);
  }

  // Validate supplied evidence files rather than merely checking file existence.
  if (hasLedger) {
    parseLedgerFindings(readFileSync(options.ledger, 'utf8'));
  }
  if (hasVerification) {
    const vReport = parseVerificationReport(readFileSync(options.verification, 'utf8'));
    const pinErrors = [];
    reconcileVerificationPins(vReport, pinned, !hasLedger, pinErrors);
    if (pinErrors.length > 0) {
      return { valid: false, reuse: false, status: 'stale', cycle, reasons: pinErrors };
    }
  }

  return reassessmentRecord(readFileSync(historyPath, 'utf8'), cycle, pinned, historyPath);
}

/** Validates the `## Reassessment cycle <n>` record itself at `pinned`; `begin` and `reassess` share it. */
function reassessmentRecord(historyText, cycle, pinned, historyPath = 'attempts.md') {
  const all = splitH2Sections(historyText);
  const at = all.flatMap((s, index) => (s.heading === `Reassessment cycle ${cycle}` ? [index] : []));
  if (at.length === 0) {
    return { valid: false, reuse: false, status: 'missing', cycle, reasons: [`missing "## Reassessment cycle ${cycle}" in ${historyPath}`] };
  }
  // A fresh reassessment appended after the cycle's pause was resolved replaces the earlier one.
  const answered = (from, to) => all.slice(from, to).some((s) => s.heading === `Resolution cycle ${cycle}`);
  if (at.some((index, k) => k > 0 && !answered(at[k - 1], index))) {
    return { valid: false, reuse: false, status: 'invalid', cycle, reasons: [`duplicate "## Reassessment cycle ${cycle}" in ${historyPath}: append another only after the cycle's pause is resolved`] };
  }

  if (answered(at.at(-1), all.length)) {
    return { valid: false, reuse: false, status: 'stale', cycle, reasons: [`the cycle ${cycle} pause was answered after "## Reassessment cycle ${cycle}": append a fresh one, leaving the earlier record as it is`] };
  }

  const section = all[at.at(-1)];
  const fields = parseStructuredFields(section.lines);
  const reasons = [];

  const pinsRaw = fields.get('Pins')?.value ?? '';
  try {
    const recordedPins = parsePinList(pinsRaw, `Reassessment cycle ${cycle} Pins`);
    if (!pinsEqual(recordedPins, pinned)) {
      return {
        valid: false,
        reuse: false,
        status: 'stale',
        cycle,
        reasons: [`reassessment pins (${pinsRaw}) do not match current reviewed pin(s)`],
      };
    }
  } catch (err) {
    reasons.push(err.message);
  }

  const statusVal = (fields.get('Status')?.value ?? '').toLowerCase();
  if (!['recurrence', 'no-recurrence', 'scope-conflict'].includes(statusVal)) {
    reasons.push(`Status must be recurrence, no-recurrence, or scope-conflict (got "${statusVal}")`);
    return { valid: false, reuse: false, status: 'invalid', cycle, reasons };
  }
  if (!(fields.get('Checked')?.value ?? '')) reasons.push('missing Checked summary');
  reasons.push(...trendGaps(fields, statusVal));

  if (statusVal === 'no-recurrence') {
    if (!(fields.get('Result')?.value ?? '')) reasons.push('missing Result for no-recurrence');
    if (reasons.length > 0) return { valid: false, reuse: false, status: 'invalid', cycle, reasons };
    return { valid: true, reuse: true, status: 'no-recurrence', cycle };
  }

  if (statusVal === 'scope-conflict') {
    for (const key of ['Class', 'Conflict', 'Evidence']) {
      if (!(fields.get(key)?.value ?? '')) reasons.push(`scope-conflict missing ${key}`);
    }
    if (reasons.length > 0) return { valid: false, reuse: false, status: 'invalid', cycle, reasons };
    return { valid: true, reuse: true, status: 'scope-conflict', stop: true, cycle };
  }

  const entries = [];
  let current = null;
  for (const line of section.lines) {
    if (line.startsWith('### ')) {
      const h3 = /^### Recurrence\s*[·|-]\s*(.+)$/.exec(line.trim());
      if (h3) {
        current = { className: h3[1].trim(), fields: new Map() };
        entries.push(current);
      } else {
        current = null;
      }
    } else if (current) {
      const m = /^- ([^:]+):(.*)$/.exec(line);
      if (m) current.fields.set(m[1].trim(), m[2].trim());
    }
  }

  if (entries.length === 0) {
    reasons.push('Status is recurrence but no "### Recurrence · <Class>" block was recorded');
  }

  // Find classes (and finding IDs) exhausted in prior cycles (< cycle)
  const priorAttempts = parseAttemptsHistory(historyText).filter((a) => a.cycle < cycle);
  const exhaustedClasses = new Set();
  const exhaustedIds = new Set();
  const countsByCycleClass = new Map();
  const idsByCycleClass = new Map();
  for (const a of priorAttempts) {
    const norm = normalizeClass(a.className);
    const key = `${a.cycle}|${norm}`;
    countsByCycleClass.set(key, (countsByCycleClass.get(key) ?? 0) + 1);
    const idSet = idsByCycleClass.get(key) ?? new Set();
    for (const id of parseIdList(a.fields.get('IDs'))) idSet.add(id);
    idsByCycleClass.set(key, idSet);
    const resLower = (a.fields.get('Result') ?? '').toLowerCase();
    if (countsByCycleClass.get(key) >= 3 || (a.attempt >= 3 && resLower === 'escalated')) {
      exhaustedClasses.add(norm);
      for (const id of idSet) exhaustedIds.add(id);
    }
  }

  const requiredEntryFields = [
    'Prior',
    'Current',
    'Owners',
    'Pins',
    'Root cause',
    'Why prior fix failed',
    'Alternatives',
    'Selected correction',
    'Regression cases',
  ];

  for (const entry of entries) {
    for (const key of requiredEntryFields) {
      if (!(entry.fields.get(key) ?? '')) {
        reasons.push(`${entry.className}: missing ${key}`);
      }
    }
    const entryPinsRaw = entry.fields.get('Pins') ?? '';
    if (entryPinsRaw) {
      try {
        if (!pinsEqual(parsePinList(entryPinsRaw, `${entry.className} Pins`), pinned)) {
          reasons.push(`${entry.className}: Pins do not match current reviewed pin(s)`);
        }
      } catch (err) {
        reasons.push(err.message);
      }
    }
    // Require Design retention unless the entry explicitly declares a revised design.
    const designVal = (entry.fields.get('Design') ?? '').toLowerCase();
    const designRevised = /\brevised\b|\bchanged\b|\bredesign/.test(designVal);
    if (!designRevised && !(entry.fields.get('Design retention') ?? '')) {
      reasons.push(`${entry.className}: missing Design retention explanation (or set Design: revised)`);
    }
    const priorMentioned = [...(entry.fields.get('Prior') ?? '').matchAll(/\b(F\d+)\b/g)].map((m) => m[1]);
    const wasExhausted = exhaustedClasses.has(normalizeClass(entry.className))
      || priorMentioned.some((id) => exhaustedIds.has(id));
    if (wasExhausted && !(entry.fields.get('Materially different') ?? '')) {
      reasons.push(`${entry.className}: prior cycle exhausted this class; missing Materially different approach explanation`);
    }
  }

  if (reasons.length > 0) {
    return { valid: false, reuse: false, status: 'invalid', cycle, reasons };
  }
  return {
    valid: true,
    reuse: true,
    status: 'recurrence',
    cycle,
    entries: entries.map((e) => ({
      class: e.className,
      prior: e.fields.get('Prior'),
      current: e.fields.get('Current'),
      owners: e.fields.get('Owners'),
    })),
  };
}

function route(run, options) {
  if (!options.verification) throw new Error(USAGE);
  const current = status(run);
  const { failures, gaps, owners, unattributed } = parseVerificationReport(readFileSync(options.verification, 'utf8'));
  const coverage = parseCoverageReport(options.coverage);
  failures.push(...coverage.failures);
  unattributed.push(...coverage.failures);
  gaps.push(...coverage.gaps);
  const ledger = options.ledger ? readFileSync(options.ledger, 'utf8').replaceAll('\r\n', '\n') : null;
  const ledgerOutcome = ledger === null ? null : ledgerOutcomeFrom(ledger);
  const blockers = ledger === null ? [] : blockingFindings(ledger);
  if (ledgerOutcome && ledgerOutcome !== 'accepted') {
    failures.push(`review ledger outcome: ${ledgerOutcome}`);
  }
  for (const { repo, id, summary } of blockers) {
    if (repo) ownerOf(owners, repo).findings.push(`${id}: ${summary}`);
  }
  const conflicts = activeScopeConflicts(run);
  if (conflicts.length > 0) {
    failures.push(...conflicts);
    unattributed.push(...conflicts);
    return {
      action: 'stop-before-publish',
      scopeConflict: true,
      remaining: current.remaining,
      nextRound: null,
      failures,
      gaps,
      ledgerOutcome,
      blockers,
      owners,
      unattributed,
    };
  }
  const routed = { owners, unattributed };
  // A pause withholds publication, but never outlasts an exhausted budget: that stop stays terminal.
  if (current.pending.length > 0 && !(failures.length > 0 && current.remaining === 0)) {
    return {
      action: 'pause',
      pending: current.pending,
      remaining: current.remaining,
      nextRound: null,
      failures,
      gaps,
      ledgerOutcome,
      blockers,
      ...routed,
    };
  }
  if (failures.length > 0) {
    if (current.remaining > 0) {
      return {
        action: 'fix-cycle',
        remaining: current.remaining,
        nextRound: (current.completed?.round ?? 0) + 1,
        failures,
        gaps,
        ledgerOutcome,
        ...routed,
      };
    }
    return {
      action: 'stop-before-publish',
      remaining: 0,
      nextRound: null,
      failures,
      gaps,
      ledgerOutcome,
      blockers,
      ...routed,
    };
  }
  // The one publication decision: ready for review only after an accepted review with no evidence gap.
  return {
    action: 'open-pr',
    draft: gaps.length > 0 || ledgerOutcome !== 'accepted' ? 'yes' : 'no',
    remaining: current.remaining,
    nextRound: null,
    failures: [],
    gaps,
    ledgerOutcome,
    ...routed,
  };
}

/**
 * Whether check-change's report may go to the independent verifier: stamped at the pinned commit,
 * every check passing, no tooling change, a configured mutation run completed and no failing
 * build-time eval. Eval gaps (a budget block, say) stay explicit and never withhold the handoff.
 */
function ready(reportPath, commit) {
  if (!fullSha.test(commit ?? '')) throw new Error('ready needs --commit <full sha>');
  const text = readFileSync(reportPath, 'utf8').replaceAll('\r\n', '\n');
  const reasons = [];
  const stamped = /^Commit:[ \t]*(\S+)/m.exec(text)?.[1];
  if (!stamped) reasons.push('report has no Commit line');
  else if (stamped.toLowerCase() !== commit.toLowerCase()) reasons.push(`report ran on ${stamped}, pinned commit is ${commit}`);
  const sections = text.split(/^## /m);
  if (!sections.some((section) => section.startsWith('Checks\n'))) reasons.push('report has no Checks section');
  const { failures, gaps } = parseVerificationReport(text);
  reasons.push(...failures);
  const mutation = sections.find((section) => section.startsWith('Mutation\n')) ?? '';
  if (/^Mutation command:/m.test(mutation) && !/^Mutation run:[ \t]*(completed|failed)[ \t]*$/m.test(mutation)) {
    reasons.push('mutation run incomplete');
  }
  return { ready: reasons.length === 0, commit, reasons, gaps };
}

try {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(OPTIONS.map((name) => [name, { type: 'string' }])),
  });
  const [command, run, roundArg, ...pins] = positionals;
  if (!run || !['status', 'begin', 'complete', 'reassess', 'route', 'ready'].includes(command)) {
    throw new Error(USAGE);
  }
  if (command === 'ready') {
    const result = ready(run, options.commit);
    console.log(JSON.stringify(result));
    if (!result.ready) process.exitCode = 3;
  } else if (command === 'status') {
    console.log(JSON.stringify(status(run)));
  } else if (command === 'route') {
    console.log(JSON.stringify(route(run, options)));
  } else if (command === 'reassess') {
    if (!/^\d$/.test(roundArg ?? '') || pins.length === 0) {
      throw new Error('expected a cycle number (2 or 3) and its pinned commits: <commit> or <repo>=<commit>...');
    }
    const cycle = Number(roundArg);
    const pinned = parsePins(pins, `reassessment cycle ${cycle}`);
    const result = checkReassessment(run, cycle, pinned, options);
    console.log(JSON.stringify(result));
    if (!result.valid) process.exitCode = 3;
  } else if (command === 'begin' || command === 'complete') {
    if (!/^\d$/.test(roundArg ?? '') || pins.length === 0) {
      throw new Error('expected a round number and its pinned commits: <commit> or <repo>=<commit>...');
    }
    const round = Number(roundArg);
    if (round > limit) throw new Error('fix cycle limit reached');
    const pinned = parsePins(pins, `round ${round}`);
    const { active, completed } = status(run);
    if (command === 'begin') {
      const conflicts = activeScopeConflicts(run);
      if (conflicts.length > 0) {
        throw new Error(`cannot begin round ${round}: terminal ${conflicts[0]}`);
      }
      if (active || round !== (completed?.round ?? -1) + 1) {
        throw new Error('resume the active round or start the next round in order');
      }
      // Round 0 needs no decision, but a pause raised during the first build still holds it, and so does
      // a build decision too malformed to read: it may be a pause, so it never counts as none.
      const held = round > 0 ? decisionGate(run, historyOf(run), round, pinned)
        : [...pendingDecisions(run).map(describePause), ...(decisionState(historyOf(run)).invalid.get(0) ?? [])];
      if (held.length > 0) throw new Error(`cannot begin round ${round}:\n- ${held.join('\n- ')}`);
    }
    if (command === 'complete' && round !== active?.round) throw new Error('round is not active');
    if (command === 'complete' && Boolean(active.commits) !== Boolean(pinned.commits)) {
      throw new Error('complete the round as it began: named repo heads or one commit');
    }
    // A repo that joins mid-cycle may be completed too; every repo the round began with must be.
    const missing = Object.keys(active?.commits ?? {}).filter((repo) => command === 'complete' && !pinned.commits?.[repo]);
    if (missing.length > 0) throw new Error(missing.map((repo) => `${repo}: no verified head`).join('; '));
    if (command === 'complete') {
      validateRoundCompletion(run, round, pinned, options);
    }
    const content = pinned.commits ? Object.entries(pinned.commits).map(([repo, sha]) => `${repo}=${sha}`).join('\n') : pinned.commit;
    writeFileSync(join(run, `round-${round}.${command === 'begin' ? 'start' : 'complete'}`), content + '\n', { flag: 'wx' });
    console.log(JSON.stringify(status(run)));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
