#!/usr/bin/env node

// The bookkeeping half of the review-change skill: renders the findings ledger as markdown, parses
// it back (failing on a malformed block and naming the finding), checks that the verification
// report was stamped with the commit under review, and checks that a ledger changed between two
// rounds only in the columns its author owns. The findings themselves are judged by the
// reviewers and validators the skill starts; nothing here reviews anything.

import { readFile, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';

export const LEDGER_MARKER = '<!-- katana:review-ledger:v1 -->';

export const AXES = ['Spec', 'Standards', 'Correctness', 'Security'];
export const SEVERITIES = ['Important', 'Nit', 'Pre-existing'];
export const STATUSES = ['none', 'fixed', 'answered', 'escalated'];
export const VERDICTS = ['open', 'closed'];
export const OUTCOMES = ['accepted', 'revision needed', 'decision needed'];

// One field per line, in this order. `key` is the property on a finding.
const FIELDS = [
  { key: 'axis', label: 'Axis' },
  { key: 'severity', label: 'Severity' },
  { key: 'decisionNeeded', label: 'Decision needed' },
  { key: 'repo', label: 'Repo', qualifier: true },
  { key: 'revision', label: 'Revision', qualifier: true },
  { key: 'location', label: 'Location' },
  { key: 'summary', label: 'Summary' },
  { key: 'evidence', label: 'Evidence' },
  { key: 'status', label: 'Status' },
  { key: 'reason', label: 'Reason', optional: true },
  { key: 'verdict', label: 'Verdict' },
  { key: 'round', label: 'Round' },
];

const LOCATION = /^\S+:\d+(?:-\d+)?$/;
const REPO = /^[A-Za-z0-9._-]+$/;
const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const oneLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

function check(id, label, ok, expectation) {
  if (!ok) throw new Error(`${id}: ${label} must be ${expectation}`);
}

/** Throws, naming the finding, unless every field of `finding` is in its fixed shape. */
export function assertFinding(finding) {
  const id = finding.id || 'a finding';
  check(id, 'ID', /^F\d+$/.test(finding.id ?? ''), 'F followed by a number');
  check(id, 'Axis', AXES.includes(finding.axis), `one of ${AXES.join(', ')}`);
  check(id, 'Severity', SEVERITIES.includes(finding.severity), `one of ${SEVERITIES.join(', ')}`);
  check(id, 'Decision needed', typeof finding.decisionNeeded === 'boolean', 'yes or no');
  if (finding.repo !== undefined || finding.revision !== undefined) {
    check(id, 'Repo', REPO.test(finding.repo ?? ''), 'a repository name without spaces');
    check(id, 'Revision', FULL_SHA.test(finding.revision ?? ''), 'a full commit SHA');
  }
  check(id, 'Location', LOCATION.test(finding.location ?? ''), 'path:line or path:start-end');
  check(id, 'Summary', oneLine(finding.summary) !== '', 'not empty');
  check(id, 'Evidence', oneLine(finding.evidence) !== '', 'not empty');
  check(id, 'Status', STATUSES.includes(finding.status), `one of ${STATUSES.join(', ')}`);
  check(id, 'Verdict', VERDICTS.includes(finding.verdict), `one of ${VERDICTS.join(', ')}`);
  check(id, 'Round', Number.isInteger(finding.round) && finding.round >= 1, 'a whole number from 1');
}

function renderValue(key, value) {
  if (key === 'decisionNeeded') return value ? 'yes' : 'no';
  return oneLine(value);
}

/**
 * A ledger across repos names the owning repo and revision on every finding; a single-repo ledger on
 * none. Throws naming the first finding that breaks the rule.
 */
function assertQualified(findings) {
  if (!findings.some((finding) => finding.repo !== undefined)) return;
  const bare = findings.find((finding) => finding.repo === undefined);
  if (bare) throw new Error(`${bare.id}: Repo must be named on every finding of a ledger across repos`);
}

/**
 * The line a stage routes on: `decision needed` when an open finding needs a decision, otherwise
 * `revision needed` when an open Important finding remains, otherwise `accepted`.
 */
export function computeOutcome(findings) {
  const open = findings.filter((finding) => finding.verdict === 'open');
  if (open.some((finding) => finding.decisionNeeded)) return 'decision needed';
  if (open.some((finding) => finding.severity === 'Important')) return 'revision needed';
  return 'accepted';
}

/**
 * The ledger as markdown: the marker, the outcome line, then one fixed block per finding. With
 * `preliminary`, the commit reviewed before the runtime evidence was final goes under the outcome line.
 */
export function renderLedger(findings, { preliminary } = {}) {
  findings.forEach(assertFinding);
  assertQualified(findings);
  if (preliminary !== undefined && !FULL_SHA.test(preliminary)) throw new Error('Preliminary must be a full commit SHA');
  const blocks = findings.map((finding) =>
    [
      `## ${finding.id}`,
      ...FIELDS.filter(({ key, qualifier }) => !qualifier || finding[key] !== undefined).map(
        ({ key, label }) => `- ${label}: ${renderValue(key, finding[key])}`.trimEnd(),
      ),
    ].join('\n'),
  );
  const stamp = preliminary === undefined ? [] : [`Preliminary: ${preliminary}`];
  return [`# Review ledger`, LEDGER_MARKER, `Outcome: ${computeOutcome(findings)}`, ...stamp, ...blocks].join('\n\n') + '\n';
}

/**
 * The commit a preliminary ledger reviewed, or null for a final ledger. A preliminary ledger was written
 * while the runtime evidence was pending: no route or publication may read it, only a reconcile at that commit.
 */
export function readPreliminary(markdown) {
  const lines = markdown.split(/\r?\n/);
  const firstBlock = lines.findIndex((line) => /^## /.test(line));
  const preamble = firstBlock === -1 ? lines : lines.slice(0, firstBlock);
  const found = preamble.filter((line) => /^Preliminary:/.test(line)).map((line) => line.slice('Preliminary:'.length).trim());
  if (found.length > 1) throw new Error('Preliminary appears twice');
  if (found.length === 0) return null;
  if (!FULL_SHA.test(found[0])) throw new Error('Preliminary must be a full commit SHA');
  return found[0];
}

/** The findings of a ledger a caller may read: a final one, or a preliminary one reconciled at its own commit. */
function readableFindings(markdown, reconcileAt) {
  const preliminary = readPreliminary(markdown);
  if (reconcileAt === undefined && preliminary !== null) {
    throw new Error(`ledger is preliminary at ${preliminary}: reconcile the final evidence first`);
  }
  if (reconcileAt !== undefined && preliminary === null) throw new Error('not a preliminary ledger: nothing to reconcile');
  if (reconcileAt !== undefined && preliminary !== reconcileAt.trim().toLowerCase()) {
    throw new Error(`preliminary ledger reviewed ${preliminary}, not ${reconcileAt.trim()}: review again at the current commit`);
  }
  return parseLedger(markdown);
}

function parseValue(key, text) {
  if (key === 'decisionNeeded') return text === 'yes' ? true : text === 'no' ? false : text;
  if (key === 'round') return /^\d+$/.test(text) ? Number(text) : text;
  return text;
}

/**
 * The outcome line written above the first block, or null for a ledger written before the line existed.
 * Throws on a value off the list or a second line.
 */
function readOutcome(lines) {
  const firstBlock = lines.findIndex((line) => /^## /.test(line));
  const preamble = firstBlock === -1 ? lines : lines.slice(0, firstBlock);
  const found = preamble.filter((line) => /^Outcome:/.test(line)).map((line) => line.slice('Outcome:'.length).trim());
  if (found.length > 1) throw new Error('Outcome appears twice');
  if (found.length === 0) return null;
  if (!OUTCOMES.includes(found[0])) throw new Error(`Outcome must be one of ${OUTCOMES.join(', ')}`);
  return found[0];
}

/**
 * The findings in a ledger. Throws on a missing marker, a malformed block (naming the finding) or an
 * outcome line that disagrees with the findings. A ledger with no outcome line is accepted.
 */
export function parseLedger(markdown) {
  const lines = markdown.split(/\r?\n/);
  if (!lines.some((line) => line.trim() === LEDGER_MARKER)) throw new Error('not a review ledger: marker missing');

  const blocks = [];
  for (const line of lines) {
    if (/^## /.test(line)) blocks.push({ id: line.slice(3).trim(), lines: [] });
    else if (blocks.length > 0 && line.trim() !== '') blocks[blocks.length - 1].lines.push(line);
  }

  const outcome = readOutcome(lines);

  const seen = new Set();
  const findings = blocks.map((block, index) => {
    if (block.id === '') throw new Error(`block ${index + 1}: no ID`);
    if (seen.has(block.id)) throw new Error(`${block.id}: appears twice`);
    seen.add(block.id);

    const values = new Map();
    for (const line of block.lines) {
      const field = /^- ([^:]+):(.*)$/.exec(line);
      if (!field) throw new Error(`${block.id}: "${line.trim()}" is not a field`);
      values.set(field[1].trim(), field[2].trim());
    }

    const unknown = [...values.keys()].find((label) => !FIELDS.some((field) => field.label === label));
    if (unknown !== undefined) throw new Error(`${block.id}: unknown field ${unknown}`);

    const finding = { id: block.id };
    for (const { key, label, optional, qualifier } of FIELDS) {
      if (qualifier && !values.has(label)) continue;
      if (!values.has(label) && !optional) throw new Error(`${block.id}: missing ${label}`);
      finding[key] = parseValue(key, values.get(label) ?? '');
    }
    assertFinding(finding);
    return finding;
  });
  assertQualified(findings);

  const computed = computeOutcome(findings);
  if (outcome !== null && outcome !== computed) {
    throw new Error(`Outcome: ${outcome} does not match the findings, which give ${computed}`);
  }
  return findings;
}

const tableCells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((cell) => cell.trim());

/** The data rows of the first table under `## <heading>`, as arrays of cells. */
function sectionRows(markdown, heading) {
  const section = markdown.replaceAll('\r\n', '\n').split(/^## /m).find((part) => part.startsWith(`${heading}\n`));
  if (section === undefined) return null;
  return section.split('\n').filter((line) => line.trim().startsWith('|')).slice(2).map(tableCells);
}

/**
 * Whether an integrated verification report tested every changed repo of a build handoff at the head
 * the handoff names: the report's `## Participants` revision against the handoff's `## Changed repos`
 * head, repo by repo. `commit` is the report's own stamp, which the coverage report repeats.
 */
export function checkHandoffStamp(report, handoff) {
  const commit = /^Commit:[ \t]*(\S+)/m.exec(report)?.[1];
  if (commit === undefined) return { ok: false, message: 'verification report has no Commit line: stale' };
  const participants = sectionRows(report, 'Participants');
  if (participants === null) return { ok: false, message: 'verification report has no Participants table: not an integrated run' };
  const changed = sectionRows(handoff, 'Changed repos');
  if (changed === null || changed.length === 0) return { ok: false, message: 'handoff has no changed repos' };
  const problems = [];
  for (const [repo, , head] of changed) {
    const row = participants.find(([name]) => name.replaceAll('`', '') === repo);
    if (!row) problems.push(`${repo}: not in the report's participants`);
    else if (row[3]?.toLowerCase() !== head.toLowerCase()) problems.push(`${repo}: report tested ${row[3]}, handoff head ${head}`);
  }
  if (problems.length > 0) return { ok: false, message: `verification is stale: ${problems.join('; ')}` };
  return { ok: true, commit };
}

/** Whether the report's `Commit:` line names `commit`. A report with no such line is stale too. */
export function checkStamp(report, commit) {
  const reported = /^Commit:[ \t]*(\S+)/m.exec(report)?.[1];
  if (reported === undefined) return { ok: false, message: 'verification report has no Commit line: stale' };
  if (reported.toLowerCase() !== commit.trim().toLowerCase()) {
    return { ok: false, reported, message: `verification is stale: report ran on ${reported}, current commit is ${commit.trim()}` };
  }
  return { ok: true, reported };
}

// Who may change which field between two versions of a ledger. The implementer owns the status and
// the reason; the review owns the verdict and the round, and may add findings. Everything else is
// fixed once written, and no finding is ever removed: a closed one stays, with its verdict.
const OWNED = {
  implementer: ['status', 'reason'],
  review: ['verdict', 'round'],
};

/** Compares two versions of a ledger. `by` is `review` or `implementer`; returns every problem found. */
export function checkLedgerChange(before, after, by) {
  if (!Object.hasOwn(OWNED, by)) throw new Error('--by must be review or implementer');
  const problems = [];
  const later = new Map(after.map((finding) => [finding.id, finding]));

  for (const old of before) {
    const next = later.get(old.id);
    if (!next) {
      problems.push(`${old.id}: missing from the newer ledger`);
      continue;
    }
    for (const { key, label } of FIELDS) {
      if (!OWNED[by].includes(key) && old[key] !== next[key]) {
        problems.push(`${old.id}: ${label} changed from "${old[key]}" to "${next[key]}", which ${by} may not do`);
      }
    }
  }
  if (by === 'review') {
    for (const old of before) {
      const next = later.get(old.id);
      if (!next) continue;
      if (old.verdict === 'closed' && next.verdict === 'open') problems.push(`${old.id}: reopened, which review may not do`);
      if (old.verdict === 'open' && next.verdict === 'closed' && !['fixed', 'answered'].includes(old.status)) {
        problems.push(`${old.id}: closed with status ${old.status}, which review may not do`);
      }
      if (old.verdict === next.verdict && old.round !== next.round) {
        problems.push(`${old.id}: Round changed with no verdict change, which review may not do`);
      }
    }
  }
  if (by === 'implementer') {
    const known = new Set(before.map((finding) => finding.id));
    for (const finding of after) if (!known.has(finding.id)) problems.push(`${finding.id}: added, which implementer may not do`);
  }
  return { ok: problems.length === 0, problems };
}

function parseOptions(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!args[i].startsWith('--') || args[i + 1] === undefined) throw new Error(USAGE);
    options[args[i].slice(2)] = args[i + 1];
  }
  return options;
}

const USAGE = `Usage:
  ledger.mjs render --output <ledger.md> [--before <ledger.md>] [--preliminary <sha>] < findings.json
                                                 read the findings as JSON on stdin; write the ledger only when every one is valid
                                                 and, with --before, only when it changed no more than a review owns;
                                                 --preliminary stamps a ledger written while the runtime evidence is pending
  ledger.mjs parse  --input <ledger.md> [--preliminary <sha>]
                                                 write the findings as JSON; fail on a malformed block, or on a preliminary
                                                 ledger unless --preliminary names the commit it reviewed
  ledger.mjs outstanding --input <ledger.md> [--preliminary <sha>]
                                                 write only open findings as JSON; preliminary as for parse
  ledger.mjs stamp  --report <report.md> --commit <sha>   fail unless the report ran on that commit
  ledger.mjs stamp  --report <report.md> --handoff <handoff.md>
                                                 fail, naming the repo, unless the integrated report tested
                                                 every changed repo at its handed-off head
  ledger.mjs check  --before <ledger.md> --after <ledger.md> --by review|implementer
                                                 fail, naming each finding, when a field changed that --by does not own`;

export async function main(argv) {
  const [command, ...rest] = argv;
  const options = parseOptions(rest);

  if (command === 'render') {
    if (!options.output) throw new Error('render needs --output <ledger.md>, with the findings on stdin');
    // A terminal on stdin means nothing was piped in: reading it would wait for typing.
    const input = process.stdin.isTTY ? '' : await text(process.stdin);
    if (input.trim() === '') throw new Error('render needs the findings as JSON on stdin');
    const ledger = renderLedger(JSON.parse(input), { preliminary: options.preliminary });
    if (options.before) {
      const result = checkLedgerChange(parseLedger(await readFile(options.before, 'utf8')), parseLedger(ledger), 'review');
      if (!result.ok) throw new Error(result.problems.join('\n'));
    }
    await writeFile(options.output, ledger);
    return `ok: ${options.output}`;
  }
  if (command === 'parse') {
    if (!options.input) throw new Error('parse needs --input <ledger.md>');
    return JSON.stringify(readableFindings(await readFile(options.input, 'utf8'), options.preliminary), null, 2);
  }
  if (command === 'outstanding') {
    if (!options.input) throw new Error('outstanding needs --input <ledger.md>');
    const findings = readableFindings(await readFile(options.input, 'utf8'), options.preliminary);
    return JSON.stringify(findings.filter((finding) => finding.verdict === 'open'), null, 2);
  }
  if (command === 'stamp' && options.handoff) {
    if (!options.report) throw new Error('stamp needs --report <report.md> --handoff <handoff.md>');
    const result = checkHandoffStamp(await readFile(options.report, 'utf8'), await readFile(options.handoff, 'utf8'));
    if (!result.ok) throw new Error(result.message);
    return `ok: report ran on ${result.commit}`;
  }
  if (command === 'stamp') {
    if (!options.report || !options.commit) throw new Error('stamp needs --report <report.md> --commit <sha>');
    const result = checkStamp(await readFile(options.report, 'utf8'), options.commit);
    if (!result.ok) throw new Error(result.message);
    return `ok: report ran on ${result.reported}`;
  }
  if (command === 'check') {
    if (!options.before || !options.after || !options.by) {
      throw new Error('check needs --before <ledger.md> --after <ledger.md> --by review|implementer');
    }
    const before = parseLedger(await readFile(options.before, 'utf8'));
    const after = parseLedger(await readFile(options.after, 'utf8'));
    const result = checkLedgerChange(before, after, options.by);
    if (!result.ok) throw new Error(result.problems.join('\n'));
    return `ok: only ${OWNED[options.by].join(' and ')} changed`;
  }
  throw new Error(USAGE);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (output) => console.log(output),
    (error) => {
      console.error(error.message);
      process.exit(1);
    },
  );
}
