#!/usr/bin/env node

// The deterministic part of one PR assessment: validate a `katana-pr-snapshot/1` snapshot and sort its
// lifecycle, checks, mergeability and feedback against the head the caller expects. Reads one file,
// writes stdout only, and never talks to a code host. Judging what feedback means is left to the skill.

import { readFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const USAGE = `usage:
  signals.mjs --snapshot <path> --expected-head <sha>`;

export const FORMAT = 'katana-pr-snapshot/1';

const STATES = ['open', 'merged', 'closed'];
const CHECK_STATUSES = ['reported', 'awaiting', 'none-configured', 'unavailable'];
const CHECK_STATES = ['pending', 'pass', 'fail', 'cancelled', 'skipped', 'neutral'];
const MERGE_STATES = ['computing', 'mergeable', 'conflict', 'update-required', 'blocked', 'unknown'];
const AUTHOR_TYPES = ['bot', 'human'];
const REVISION = /^[0-9a-f]{7,64}$/i;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isRevision = (value) => typeof value === 'string' && REVISION.test(value);

/** Every way `snapshot` departs from the `katana-pr-snapshot/1` format, as short phrases. */
export function validateSnapshot(snapshot) {
  const problems = [];
  const need = (ok, problem) => {
    if (!ok) problems.push(problem);
  };
  if (!isObject(snapshot)) return ['not a JSON object'];
  need(snapshot.format === FORMAT, `format is not ${FORMAT}`);
  need(['github', 'gitlab'].includes(snapshot.host), 'host is neither github nor gitlab');
  const { pr, head, base, checks, merge, feedback, gaps } = snapshot;
  need(isObject(pr) && typeof pr.url === 'string' && pr.url.length > 0, 'pr.url is missing');
  need(isObject(pr) && STATES.includes(pr.state), `pr.state is not one of ${STATES.join(', ')}`);
  need(isObject(head) && (head.sha === null || isRevision(head.sha)), 'head.sha is neither a revision nor null');
  need(isObject(base) && typeof base.ref === 'string', 'base.ref is missing');
  need(isObject(checks) && CHECK_STATUSES.includes(checks.status), `checks.status is not one of ${CHECK_STATUSES.join(', ')}`);
  need(isObject(checks) && Array.isArray(checks.items), 'checks.items is not a list');
  for (const [i, item] of (Array.isArray(checks?.items) ? checks.items : []).entries()) {
    need(isObject(item) && typeof item.name === 'string', `checks.items[${i}].name is missing`);
    need(isObject(item) && CHECK_STATES.includes(item.state), `checks.items[${i}].state is not one of ${CHECK_STATES.join(', ')}`);
    need(isObject(item) && (item.revision === null || isRevision(item.revision)), `checks.items[${i}].revision is neither a revision nor null`);
  }
  need(isObject(merge) && MERGE_STATES.includes(merge.state), `merge.state is not one of ${MERGE_STATES.join(', ')}`);
  need(Array.isArray(feedback), 'feedback is not a list');
  for (const [i, item] of (Array.isArray(feedback) ? feedback : []).entries()) {
    need(isObject(item) && item.id !== undefined && item.id !== null && String(item.id).length > 0, `feedback[${i}].id is missing`);
    need(isObject(item?.author) && AUTHOR_TYPES.includes(item.author.type), `feedback[${i}].author.type is neither bot nor human`);
    need(isObject(item) && (item.revision === null || item.revision === undefined || isRevision(item.revision)), `feedback[${i}].revision is not a revision`);
  }
  need(Array.isArray(gaps), 'gaps is not a list');
  return problems;
}

/** True when two revisions name the same commit: equal, or one a prefix of the other of at least 7 characters. */
export function sameRevision(a, b) {
  if (!isRevision(a) || !isRevision(b)) return false;
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x.startsWith(y) || y.startsWith(x);
}

/** A comparable form of feedback text: no markup, case or spacing differences. */
function fingerprint({ body = '', path = '', line = '' }) {
  const text = String(body)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/[`*_>#~[\]()!-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return `${path ?? ''}:${line ?? ''}:${text}`;
}

function sortChecks(items, head) {
  const current = { fail: [], pending: [], pass: [] };
  const stale = [];
  for (const item of items) {
    const entry = { name: item.name, state: item.state, revision: item.revision, required: item.required ?? null, url: item.url ?? null };
    if (!sameRevision(item.revision, head)) {
      stale.push(entry);
    } else if (item.state === 'fail' || item.state === 'cancelled') {
      current.fail.push(entry);
    } else if (item.state === 'pending') {
      current.pending.push(entry);
    } else {
      current.pass.push(entry);
    }
  }
  return { current, stale };
}

function sortFeedback(items, head, headCommittedAt) {
  const current = [];
  const stale = [];
  const duplicates = [];
  const seen = new Map();
  // Hosts give timestamps with differing UTC offsets: compare instants, never strings.
  const at = (value) => {
    const time = Date.parse(value ?? '');
    return Number.isNaN(time) ? null : time;
  };
  const headTime = at(headCommittedAt);
  const ordered = [...items].sort((a, b) => (at(a.createdAt) ?? 0) - (at(b.createdAt) ?? 0));
  for (const item of ordered) {
    const id = String(item.id);
    let why = null;
    if (item.resolved === true) why = 'resolved';
    else if (item.outdated === true) why = 'outdated';
    else if (item.revision && !sameRevision(item.revision, head)) why = `raised on ${item.revision}`;
    else if (!item.revision && headTime !== null && at(item.createdAt) !== null && at(item.createdAt) < headTime) {
      why = `raised before ${head} was committed`;
    }
    if (why) {
      stale.push({ id, why });
      continue;
    }
    const key = `${item.author.type}:${fingerprint(item)}`;
    if (seen.has(key)) {
      duplicates.push({ id, of: seen.get(key) });
      continue;
    }
    seen.set(key, id);
    current.push({ id, author: item.author.login ?? null, type: item.author.type, kind: item.kind ?? null, url: item.url ?? null });
  }
  return {
    bot: current.filter(({ type }) => type === 'bot'),
    human: current.filter(({ type }) => type === 'human'),
    duplicates,
    stale,
  };
}

function classifyMerge(merge) {
  const approvalOutstanding = merge.approval?.outstanding === true;
  const detail = merge.detail ?? null;
  if (merge.state === 'computing') return { class: 'computing', approvalOutstanding, detail };
  if (merge.state === 'conflict') return { class: 'conflict', approvalOutstanding, detail };
  if (merge.state === 'update-required') return { class: 'update-required', approvalOutstanding, detail };
  if (merge.state === 'unknown') return { class: 'unknown', approvalOutstanding, detail };
  return { class: merge.behindBase === true ? 'optional-update' : 'current', approvalOutstanding, detail };
}

/**
 * The signals of `snapshot` for the head `expectedHead`: why it stops, what keeps it from being assessed,
 * which checks and feedback belong to that head, and how it stands to merge.
 */
export function signals(snapshot, expectedHead) {
  const problems = validateSnapshot(snapshot);
  if (problems.length > 0) throw new Error(`snapshot is malformed: ${problems.join('; ')}`);
  if (!isRevision(expectedHead)) throw new Error('expected-head is not a revision');

  const observedHead = snapshot.head.sha;
  let stop = null;
  if (snapshot.pr.state === 'merged') stop = 'merged';
  else if (snapshot.pr.state === 'closed') stop = 'closed without merging';
  else if (observedHead && !sameRevision(observedHead, expectedHead)) {
    stop = `head moved: expected ${expectedHead}, observed ${observedHead}`;
  }

  const incomplete = [];
  if (!observedHead) incomplete.push('the head revision could not be read');
  if (snapshot.checks.status === 'unavailable') {
    incomplete.push(`checks unavailable: ${snapshot.checks.reason ?? 'no reason given'}`);
  }
  if (snapshot.merge.state === 'unknown') {
    incomplete.push(`mergeability unknown: ${snapshot.merge.detail ?? 'no reason given'}`);
  }
  const limits = [];
  for (const gap of snapshot.gaps) {
    const line = `${gap.what}: ${gap.reason}`;
    // A missing log, policy or detail limits the evidence; any other gap leaves the verdict unsafe.
    if (/^(?:log|policy|detail)\b/.test(String(gap.what))) limits.push(line);
    else incomplete.push(line);
  }

  const head = observedHead ?? expectedHead;
  const checks = sortChecks(snapshot.checks.items, head);
  const pending = [];
  if (checks.current.pending.length > 0) {
    pending.push(`checks still running: ${checks.current.pending.map(({ name }) => name).join(', ')}`);
  }
  const noneReported = checks.current.fail.length + checks.current.pending.length + checks.current.pass.length === 0;
  if (snapshot.checks.status === 'awaiting' || (snapshot.checks.status === 'reported' && noneReported)) {
    pending.push(`no check has reported for ${head} yet`);
  }
  const merge = classifyMerge(snapshot.merge);
  if (merge.class === 'computing') pending.push('the host is still computing mergeability');

  return {
    expectedHead,
    observedHead,
    stop,
    incomplete,
    limits,
    pending,
    checks: {
      status: snapshot.checks.status,
      noneConfigured: snapshot.checks.status === 'none-configured',
      failing: checks.current.fail,
      pending: checks.current.pending,
      passing: checks.current.pass,
      disregarded: checks.stale,
    },
    merge,
    feedback: sortFeedback(snapshot.feedback, head, snapshot.head.committedAt ?? null),
  };
}

function main() {
  const { values: options } = parseArgs({
    options: { snapshot: { type: 'string' }, 'expected-head': { type: 'string' } },
  });
  if (!options.snapshot || !options['expected-head']) throw new Error(USAGE);
  let snapshot;
  try {
    snapshot = JSON.parse(readFileSync(options.snapshot, 'utf8'));
  } catch (error) {
    throw new Error(`snapshot is malformed: ${error.message}`);
  }
  console.log(JSON.stringify(signals(snapshot, options['expected-head']), null, 2));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
