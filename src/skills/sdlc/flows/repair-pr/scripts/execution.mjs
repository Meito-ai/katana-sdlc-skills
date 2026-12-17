#!/usr/bin/env node

// Shared execution tracker-state policy and versioned record (`<run>/execution.json`) used by
// `implement-issue` and `repair-pr`. Evaluates whether an item should move to `in-progress` or
// `in-review` from the current `States:` mappings, trusted execution record, freshly read live
// tracker state and PR readiness observations. Reads no external tracker and writes nothing
// outside `<run>/execution.json`.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { readLatestRun } from './monitor.mjs';

export const FORMAT = 'katana-execution-state/1';
const MILESTONES = new Set(['in-progress', 'in-review']);
const CONFIRM_OUTCOMES = new Set(['confirmed', 'failed', 'conflict']);

const USAGE = `usage:
  execution.mjs capture <run> --item <id> --state <state> [--now <ISO>]
  execution.mjs decide <run> --milestone <in-progress|in-review> [--item <id>] [--states <line>] [--live-state <state>] [--from-monitor] [--complete] [--now <ISO>]
  execution.mjs begin <run> --item <id> --milestone <in-progress|in-review> --from <state> --to <state> [--now <ISO>]
  execution.mjs confirm <run> --item <id> --milestone <in-progress|in-review> --outcome <confirmed|failed|conflict> [--state <state>] [--reason <text>] [--now <ISO>]`;

const cleanStr = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);

/** Normalizes boolean or `"yes"`/`"no"` draft flags (from `monitor.mjs` or `rounds.mjs`) to boolean or null. */
function parseDraft(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase();
    if (lower === 'yes') return true;
    if (lower === 'no') return false;
  }
  return null;
}

/** Parses a `States:` line value into `{ [katanaState]: trackerState }`, or null when disabled. */
export function parseStates(raw) {
  if (raw == null) return null;
  const stripped = String(raw).trim().replace(/^States:\s*/i, '').trim();
  if (!stripped || stripped.toLowerCase() === 'none') return null;
  const out = {};
  for (const part of stripped.split(',')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key && val) out[key] = val;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Checks whether `record` is a valid, version-matched execution record for `expectedItem`. */
export function validateExecutionRecord(record, expectedItem = null) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { valid: false, reason: 'execution record is missing or not an object' };
  }
  if (record.format !== FORMAT) {
    return { valid: false, reason: `unsupported execution record format ${String(record.format)}` };
  }
  const item = cleanStr(record.item);
  if (!item) return { valid: false, reason: 'execution record names no issue identity' };
  if (expectedItem && item !== expectedItem) {
    return { valid: false, reason: `execution record belongs to ${item}, not ${expectedItem}` };
  }
  if (record.pickupState != null && !cleanStr(record.pickupState)) {
    return { valid: false, reason: 'execution record pickupState is malformed' };
  }
  if (record.lastConfirmed != null) {
    const c = record.lastConfirmed;
    if (!c || typeof c !== 'object' || !MILESTONES.has(c.katanaState) || !cleanStr(c.state)) {
      return { valid: false, reason: 'execution record lastConfirmed is malformed' };
    }
  }
  if (record.pending != null) {
    const p = record.pending;
    if (!p || typeof p !== 'object' || !MILESTONES.has(p.katanaState) || !cleanStr(p.from) || !cleanStr(p.to)) {
      return { valid: false, reason: 'execution record pending write is malformed' };
    }
  }
  return { valid: true, reason: null };
}

/** Reconciles any pending write on `working` against a freshly read `live` state (mutates `working`). */
function reconcilePending(working, live, now) {
  if (!working?.pending || !live) return null;
  const pending = working.pending;
  working.pending = null;
  if (live === pending.to) {
    working.lastConfirmed = { katanaState: pending.katanaState, state: pending.to, at: now };
    return { outcome: 'confirmed', pending, liveState: live, reason: `pending move to ${pending.to} confirmed on board` };
  }
  if (live === pending.from) {
    return { outcome: 'not-landed', pending, liveState: live, reason: `pending move to ${pending.to} did not land; board is still ${pending.from}` };
  }
  return { outcome: 'conflict', pending, liveState: live, reason: `pending move from ${pending.from} to ${pending.to} conflicted with live state ${live}` };
}

/** Checks PR set completeness and open/non-draft readiness for `in-review`; returns null when ready, else skip extras. */
function checkPrReadiness(prs, prSetComplete) {
  if (prSetComplete !== true || !Array.isArray(prs) || prs.length === 0) {
    return { report: true, reason: 'complete PR set cannot be established for review' };
  }
  const unpublished = prs.filter((pr) => !cleanStr(pr?.url) || pr?.status === 'unpublished');
  if (unpublished.length > 0) {
    return { withheld: true, reason: `withheld: expected PR(s) not yet published (${unpublished.map((pr) => pr?.repo ?? 'unknown PR').join(', ')})` };
  }
  const normalized = prs.map((pr) => ({ ...pr, draftFlag: parseDraft(pr?.draft) }));
  const unknown = normalized.filter((pr) => pr?.state == null || pr.draftFlag === null);
  if (unknown.length > 0) {
    return { report: true, reason: `PR open/draft status is unknown (${unknown.map((pr) => pr?.url ?? pr?.repo ?? 'unknown PR').join(', ')})` };
  }
  const drafts = normalized.filter((pr) => pr.draftFlag === true);
  if (drafts.length > 0) {
    return { withheld: true, reason: `withheld: PR(s) still draft (${drafts.map((pr) => pr.url ?? pr.repo).join(', ')})` };
  }
  const notOpen = normalized.filter((pr) => pr.state !== 'open');
  if (notOpen.length > 0) {
    return { reason: `skipped: PR(s) not open (${notOpen.map((pr) => `${pr.url ?? pr.repo} (${pr.state})`).join(', ')})` };
  }
  return null;
}

/** Evaluates allowed forward source states for `milestone` once redundant/backward/confirmed-drift checks have passed. */
function checkAllowedSource({ milestone, mappings, working, recordTrusted, recordReason, live, target }) {
  const allowed = new Set();
  if (milestone === 'in-progress') {
    if (mappings.ready) {
      allowed.add(mappings.ready);
    } else {
      const pickup = cleanStr(working?.pickupState);
      if (!recordTrusted || !pickup) {
        return { action: 'skip', report: true, reason: `cannot verify source state: ready is unmapped and no trusted pickup state exists (${recordReason})` };
      }
      allowed.add(pickup);
    }
  } else if (recordTrusted && working.lastConfirmed?.katanaState === 'in-progress') {
    allowed.add(working.lastConfirmed.state);
    if (mappings['in-progress']) allowed.add(mappings['in-progress']);
  } else if (recordTrusted) {
    if (mappings.ready) allowed.add(mappings.ready);
    else if (cleanStr(working.pickupState)) allowed.add(cleanStr(working.pickupState));
    if (mappings['in-progress']) allowed.add(mappings['in-progress']);
    if (allowed.size === 0) {
      return { action: 'skip', report: true, reason: 'cannot verify source state: no pickup state and neither ready nor in-progress is mapped' };
    }
  } else {
    // AC10: without a trusted pickup record, permit review only from explicitly mapped Ready or In Progress.
    if (mappings.ready) allowed.add(mappings.ready);
    if (mappings['in-progress']) allowed.add(mappings['in-progress']);
    if (allowed.size === 0) {
      return { action: 'skip', report: true, reason: `no trusted pickup record (${recordReason}) and neither ready nor in-progress is mapped` };
    }
  }

  if (allowed.has(live)) {
    return { action: 'move', reason: `forward move from ${live} to ${target}` };
  }
  return {
    action: 'skip',
    report: true,
    unexpected: true,
    reason: `unexpected live state ${live} (expected ${[...allowed].join(' or ')})`,
  };
}

/**
 * Pure transition policy for `in-progress` and `in-review` milestones.
 * Returns `{ action: 'move' | 'unchanged' | 'skip', ... }` with a reason.
 */
export function evaluateTransition({
  milestone,
  item,
  states,
  record = null,
  liveState = null,
  prs = null,
  prSetComplete = false,
  now = new Date().toISOString(),
}) {
  if (!MILESTONES.has(milestone)) {
    throw new Error(`unknown milestone ${String(milestone)}: expected in-progress or in-review`);
  }
  const issueId = cleanStr(item);
  const mappings = parseStates(states);
  const check = record ? validateExecutionRecord(record, issueId) : { valid: false, reason: 'no execution record' };
  const recordTrusted = check.valid;
  const working = recordTrusted ? structuredClone(record) : null;
  const live = cleanStr(liveState);
  let reconciled = null;

  const reply = (action, extra) => ({
    action,
    katanaState: milestone,
    target: mappings?.[milestone] ?? null,
    from: live,
    reason: '',
    silent: false,
    report: false,
    withheld: false,
    unexpected: false,
    backward: false,
    reconciled,
    recordTrusted,
    nextRecord: working,
    ...extra,
  });

  // AC2: absent, removed, or `States: none` skips silently.
  if (!mappings || !mappings[milestone]) {
    return reply('skip', { silent: true, reason: `mapping for ${milestone} is absent or disabled` });
  }
  const target = mappings[milestone];

  // AC9: established issue identity required.
  if (!issueId) {
    return reply('skip', { report: true, reason: 'issue identity is not established' });
  }

  // AC12: reconcile any pending write against live state before evaluating transitions.
  reconciled = reconcilePending(working, live, now);

  // AC5, AC6, AC9: PR set completeness and open/non-draft readiness for `in-review`.
  if (milestone === 'in-review') {
    const prSkip = checkPrReadiness(prs, prSetComplete);
    if (prSkip) return reply('skip', prSkip);
  }

  // AC8, AC12: need a fresh live tracker state before deciding a move.
  if (!live) {
    return reply('skip', { report: true, reason: 'live tracker state is unavailable' });
  }

  // AC8: redundant move -> unchanged.
  if (live === target) {
    if (working) {
      const alreadyFurther = milestone === 'in-progress' && working.lastConfirmed?.katanaState === 'in-review';
      if (!alreadyFurther && working.lastConfirmed?.katanaState !== milestone) {
        working.lastConfirmed = { katanaState: milestone, state: target, at: now };
      }
    }
    return reply('unchanged', {
      reason: reconciled?.outcome === 'confirmed' ? reconciled.reason : `already in ${target}`,
    });
  }

  // AC8: backward move skipped only when live state is actually in review.
  const liveIsReview = (mappings['in-review'] && live === mappings['in-review'])
    || (working?.lastConfirmed?.katanaState === 'in-review' && live === working.lastConfirmed.state);
  if (milestone === 'in-progress' && liveIsReview) {
    return reply('skip', { backward: true, reason: `backward move skipped: item is already in review (${live})` });
  }

  // AC8: unexpected live change after a confirmed transition wins over retrying/moving.
  if (working?.lastConfirmed?.katanaState === 'in-review') {
    return reply('skip', {
      report: true,
      unexpected: true,
      reason: `unexpected live state ${live} after confirmed in-review (${working.lastConfirmed.state})`,
    });
  }
  if (milestone === 'in-progress' && working?.lastConfirmed?.katanaState === 'in-progress') {
    return reply('skip', {
      report: true,
      unexpected: true,
      reason: `unexpected live state ${live} after confirmed in-progress (${working.lastConfirmed.state})`,
    });
  }

  const verdict = checkAllowedSource({
    milestone,
    mappings,
    working,
    recordTrusted,
    recordReason: check.reason,
    live,
    target,
  });
  return reply(verdict.action, verdict);
}

// ---------------------------------------------------------------------------------------------------------
// Record storage and monitor integration
// ---------------------------------------------------------------------------------------------------------

const recordPath = (run) => join(run, 'execution.json');

/** Reads `<run>/execution.json` if present, classifying missing, untrusted, or valid. */
export function readExecutionRecord(run, expectedItem = null) {
  const path = recordPath(run);
  if (!existsSync(path)) return { status: 'missing', record: null, reason: 'execution record does not exist', path };
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return { status: 'untrusted', record: null, reason: `execution record cannot be parsed: ${error.message}`, path };
  }
  const check = validateExecutionRecord(parsed, expectedItem);
  if (!check.valid) return { status: 'untrusted', record: null, reason: check.reason, path };
  return { status: 'valid', record: parsed, reason: null, path };
}

function writeExecutionRecord(run, record) {
  mkdirSync(run, { recursive: true });
  const path = recordPath(run);
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(temp, path);
}

/** Loads a writable copy of `<run>/execution.json` or returns an untrusted guard response. */
function loadWritableRecord(run, issueId) {
  const existing = readExecutionRecord(run, issueId);
  if (existing.status === 'untrusted') {
    return { untrusted: { status: 'untrusted', reason: existing.reason, path: existing.path, record: null } };
  }
  const record = existing.status === 'valid'
    ? structuredClone(existing.record)
    : { format: FORMAT, item: issueId, pickupState: null, capturedAt: null, lastConfirmed: null, pending: null };
  return { existingStatus: existing.status, record };
}

/** Extracts issue id and PR readiness observations from a `repair-pr` monitor run record. */
export function observationsFromMonitor(monitorRecord) {
  if (!monitorRecord || !Array.isArray(monitorRecord.members)) {
    return { item: null, prs: [], origin: null };
  }
  const prs = monitorRecord.members.map((member) => ({
    repo: member.repo ?? null,
    url: member.url ?? null,
    status: member.status ?? null,
    state: member.observedState ?? (member.status === 'merged' ? 'merged' : member.status === 'closed' ? 'closed' : null),
    draft: member.draft ?? null,
  }));
  return {
    item: cleanStr(monitorRecord.item),
    origin: monitorRecord.origin ?? null,
    prs,
  };
}

function capture(run, { item, state, now }) {
  const issueId = cleanStr(item);
  const pickup = cleanStr(state);
  if (!issueId || !pickup) throw new Error('capture needs --item and --state');
  const loaded = loadWritableRecord(run, issueId);
  if (loaded.untrusted) return loaded.untrusted;
  if (loaded.existingStatus === 'valid' && cleanStr(loaded.record.pickupState)) {
    return { status: 'kept', record: loaded.record };
  }
  loaded.record.pickupState = pickup;
  loaded.record.capturedAt = now;
  writeExecutionRecord(run, loaded.record);
  return { status: 'captured', record: loaded.record };
}

function begin(run, { item, milestone, from, to, now }) {
  const issueId = cleanStr(item);
  const fromState = cleanStr(from);
  const toState = cleanStr(to);
  if (!issueId || !MILESTONES.has(milestone) || !fromState || !toState) {
    throw new Error('begin needs --item, --milestone, --from and --to');
  }
  const loaded = loadWritableRecord(run, issueId);
  if (loaded.untrusted) return loaded.untrusted;
  loaded.record.pending = { katanaState: milestone, from: fromState, to: toState, at: now };
  writeExecutionRecord(run, loaded.record);
  return { status: 'pending', record: loaded.record };
}

function confirm(run, { item, milestone, outcome, state, reason, now }) {
  const issueId = cleanStr(item);
  if (!issueId || !MILESTONES.has(milestone) || !CONFIRM_OUTCOMES.has(outcome)) {
    throw new Error('confirm needs --item, --milestone and --outcome confirmed|failed|conflict');
  }
  const loaded = loadWritableRecord(run, issueId);
  if (loaded.untrusted) return loaded.untrusted;
  const { record } = loaded;
  if (outcome === 'confirmed') {
    const confirmedState = cleanStr(state) ?? cleanStr(record.pending?.to);
    if (!confirmedState) throw new Error('confirm --outcome confirmed needs --state or a pending target');
    record.lastConfirmed = { katanaState: milestone, state: confirmedState, at: now };
    record.pending = null;
    delete record.lastError;
  } else if (outcome === 'failed') {
    // Keep pending write intact so re-entry reconciles against live state before retrying (AC12).
    record.lastError = { katanaState: milestone, at: now, reason: reason ?? 'tracker write failed' };
  } else if (outcome === 'conflict') {
    record.pending = null;
    record.lastConflict = {
      katanaState: milestone,
      observedState: cleanStr(state),
      at: now,
      reason: reason ?? 'observed conflict on tracker move',
    };
  }
  writeExecutionRecord(run, record);
  return { status: outcome, record };
}

async function decide(run, { milestone, item, states, liveState, fromMonitor, complete, now }, stdinText) {
  if (!MILESTONES.has(milestone)) throw new Error('decide needs --milestone in-progress|in-review');
  const body = stdinText.trim() ? JSON.parse(stdinText) : {};
  const monitorRecord = fromMonitor ? readLatestRun(run) : null;
  const monitorObs = monitorRecord ? observationsFromMonitor(monitorRecord) : null;
  const issueId = cleanStr(item) ?? monitorObs?.item ?? null;
  const loaded = readExecutionRecord(run, issueId);
  const prs = body.prs ?? monitorObs?.prs ?? null;
  const prSetComplete = body.prSetComplete !== undefined
    ? Boolean(body.prSetComplete)
    : Boolean(fromMonitor && monitorObs && (complete || monitorObs.origin === 'handoff'));
  const result = evaluateTransition({
    milestone,
    item: issueId,
    states,
    record: loaded.status === 'valid' ? loaded.record : null,
    liveState,
    prs,
    prSetComplete,
    now,
  });
  if (loaded.status === 'valid' && result.nextRecord && JSON.stringify(result.nextRecord) !== JSON.stringify(loaded.record)) {
    writeExecutionRecord(run, result.nextRecord);
  }
  return { ...result, recordStatus: loaded.status };
}

async function main() {
  const [command, run, ...rest] = process.argv.slice(2);
  if (!command || !run) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  try {
    const { values: options } = parseArgs({
      args: rest,
      options: {
        item: { type: 'string' },
        state: { type: 'string' },
        milestone: { type: 'string' },
        states: { type: 'string' },
        'live-state': { type: 'string' },
        'from-monitor': { type: 'boolean' },
        complete: { type: 'boolean' },
        from: { type: 'string' },
        to: { type: 'string' },
        outcome: { type: 'string' },
        reason: { type: 'string' },
        now: { type: 'string' },
      },
    });
    const now = options.now ?? new Date().toISOString();
    let result;
    if (command === 'capture') {
      result = capture(run, { item: options.item, state: options.state, now });
    } else if (command === 'decide') {
      const stdinText = process.stdin.isTTY ? '' : await text(process.stdin);
      result = await decide(run, {
        milestone: options.milestone,
        item: options.item,
        states: options.states,
        liveState: options['live-state'],
        fromMonitor: options['from-monitor'],
        complete: options.complete,
        now,
      }, stdinText);
    } else if (command === 'begin') {
      result = begin(run, {
        item: options.item,
        milestone: options.milestone,
        from: options.from,
        to: options.to,
        now,
      });
    } else if (command === 'confirm') {
      result = confirm(run, {
        item: options.item,
        milestone: options.milestone,
        outcome: options.outcome,
        state: options.state,
        reason: options.reason,
        now,
      });
    } else {
      throw new Error(USAGE);
    }
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
