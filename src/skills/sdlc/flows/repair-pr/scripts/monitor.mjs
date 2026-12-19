#!/usr/bin/env node

// The monitoring helper of repair-pr: it owns the time, the identity, the repair-cycle budget and the
// writer of one bounded monitoring run, kept as a record in the branch-scoped run folder
// (`<run>/repair-pr/run-<n>.json`, one file per run so earlier runs stay apart). A run lasts 30 minutes
// from first publication (automatic handoff) or from invocation (fresh explicit run) and allows three
// repair cycles; observing and assessing consume none. A repair cycle is one coordinated attempt across
// the PRs it names: reserved before any edit, cleared before each remote write and closed with its
// outcome. Every command prints one JSON object. The flow reads the host and judges each PR; this helper
// only records what it is told, and decides what comes next from that and the clock. It reads no code
// host and writes nothing outside `<run>/repair-pr/`.
//
// Recovery: a write records the commit it leaves on the branch before it starts, so an interrupted or
// uncertain write is settled by the next observation of the host (landed, not landed, or an outside
// change) before any other write is cleared. An explicit request takes up a head that moved: it keeps
// the PR, drops the evidence of the former head, sets aside the local repair without replaying it, and
// asks for an independent verification before the PR can be verified again. A head no earlier run here
// verified, an earlier record that cannot be trusted included, is verified the same way.

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { git } from './host.mjs';
import { preservedRef } from './recover.mjs';

const USAGE = `usage:
  monitor.mjs folder --branch <head branch> [--cwd <dir>]
  monitor.mjs published <run> --url <url> [--now <ISO>]
  monitor.mjs start <run> --origin handoff|explicit [--session <id>] [--now <ISO>] < <json: {item?, input?, publishedAt?, unfinished?, verifiedTogether?, members: [{repo?, url?, checkout?, base?, branch?, verified?, evidence?, restsOn?}]}>
  monitor.mjs observe <run> --session <id> [--now <ISO>] < <json: [{url, verdict, snapshot?, head?, state?, reason?, need?, restore?, links?, findings?}]>
  monitor.mjs beat <run> --session <id> [--now <ISO>]
  monitor.mjs reserve-cycle <run> --session <id> --reason <text> --url <url>... [--now <ISO>]
  monitor.mjs check-write <run> --session <id> --url <url> --head <sha> [--now <ISO>]
  monitor.mjs record-write <run> --session <id> --url <url> --outcome pushed|refreshed|withheld|failed|uncertain [--head <sha>] [--reason <text>] [--now <ISO>]
  monitor.mjs record-verification <run> --session <id> (--url <url> --head <sha>)... --outcome pass|fail --reason <text> [--evidence <path>]... [--now <ISO>]
  monitor.mjs close-cycle <run> --session <id> --outcome pushed|kept-local|stopped --reason <text> [--evidence <path>]... [--now <ISO>]
  monitor.mjs decline <run> --session <id> --url <url> --reason <text> [--need <text>] [--restore <text>] [--unverifiable] [--now <ISO>]
  monitor.mjs status <run> [--session <id>] [--now <ISO>]
  monitor.mjs handoff <run> [--session <id>] [--now <ISO>]`;

export const FORMAT = 'katana-repair-run/1';
export const DEADLINE_MS = 30 * 60_000;
export const CYCLE_LIMIT = 3;
export const QUIET_MS = 2 * 60_000;
export const LEASE_MS = 3 * 60_000;
export const CYCLE_LEASE_MS = 15 * 60_000;
export const POLL_MS = 30_000;
export const FRESH_MS = 60_000;

const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const VERDICTS = new Set(['clean', 'pending', 'repair', 'incomplete', 'stopped', 'unavailable']);
const LIVE = new Set(['watching', 'blocked', 'repairing']);
const WRITE_OUTCOMES = new Set(['pushed', 'refreshed', 'withheld', 'failed', 'uncertain']);
const UNSETTLED = new Set(['in-flight', 'uncertain']);
const CYCLE_OUTCOMES = new Set(['pushed', 'kept-local', 'stopped']);

class Refusal extends Error {
  constructor(status, reason, extra = {}) {
    super(reason);
    this.result = { ...extra, status, reason };
  }
}

const iso = (ms) => new Date(ms).toISOString();

function parseTime(value, what) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new Refusal('malformed', `${what} is not an ISO-8601 time: ${value}`);
  return ms;
}

// ---------------------------------------------------------------------------------------------------------
// The record
// ---------------------------------------------------------------------------------------------------------

const folderOf = (run) => join(run, 'repair-pr');

/** The numbered run records of a folder, oldest first. */
function runNumbers(run) {
  const dir = folderOf(run);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((name) => /^run-(\d+)\.json$/.exec(name))
    .filter(Boolean)
    .map((match) => Number(match[1]))
    .sort((a, b) => a - b);
}

/** Throws `untrusted` unless the record is one this helper wrote and its numbers agree. */
export function validateRecord(record) {
  const fail = (why) => {
    throw new Refusal('untrusted', `the monitoring record cannot be trusted: ${why}`);
  };
  if (!record || record.format !== FORMAT) fail(`it is not a ${FORMAT} record`);
  if (!record.identity || typeof record.identity !== 'string') fail('it names no work item or PR');
  if (!['handoff', 'explicit'].includes(record.origin)) fail(`unknown origin ${record.origin}`);
  const started = Date.parse(record.startedAt);
  const deadline = Date.parse(record.deadline);
  if (!Number.isFinite(started) || !Number.isFinite(deadline)) fail('its start or deadline is not a time');
  if (deadline - started !== DEADLINE_MS) fail(`its deadline is not ${DEADLINE_MS / 60_000} minutes after its start`);
  const { used, limit, entries } = record.cycles ?? {};
  if (limit !== CYCLE_LIMIT || !Number.isInteger(used) || used < 0 || used > limit || !Array.isArray(entries) || entries.length !== used) {
    fail('its repair cycles do not add up');
  }
  if (record.cycles.active != null && record.cycles.active !== used) fail('its active repair cycle is not its latest');
  if (!Array.isArray(record.members) || record.members.length === 0) fail('it names no PR');
  for (const member of record.members) {
    for (const key of ['verified', 'expected', 'observed']) {
      if (member[key] != null && !FULL_SHA.test(member[key])) fail(`${member.url ?? member.repo}: ${key} revision ${member[key]} is not a full commit SHA`);
    }
    if (member.url && !member.verified && !member.pendingVerification) fail(`${member.url}: no verified revision`);
    for (const rest of member.dependsOn ?? []) {
      if (!rest?.url || !FULL_SHA.test(rest.revision ?? '')) fail(`${member.url}: what its result rests on names no full revision`);
    }
  }
  return record;
}

function readRecord(run, number) {
  let record;
  try {
    record = JSON.parse(readFileSync(join(folderOf(run), `run-${number}.json`), 'utf8'));
  } catch (error) {
    throw new Refusal('untrusted', `the monitoring record run-${number}.json cannot be read: ${error.message}`);
  }
  return validateRecord(record);
}

function writeRecord(run, record) {
  const path = join(folderOf(run), `run-${record.number}.json`);
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(temp, path);
}

/** Runs `body` holding the folder's lock, so two invocations never read and write the record at once. */
function locked(run, body) {
  mkdirSync(folderOf(run), { recursive: true });
  const lock = join(folderOf(run), '.lock');
  const until = Date.now() + 10_000;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        if (Date.now() - statSync(lock).mtimeMs > 30_000) rmSync(lock, { recursive: true, force: true });
      } catch {
        // gone already
      }
      if (Date.now() > until) throw new Refusal('busy', 'another invocation holds the monitoring record');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try {
    return body();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

const latest = (run) => {
  const numbers = runNumbers(run);
  return numbers.length === 0 ? null : readRecord(run, numbers.at(-1));
};

/** Reads and validates the latest monitoring run record for `run` (following any pointer), or null. */
export function readLatestRun(run) {
  try {
    return latest(resolveRun(run));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------------------------------------

const watching = (record) => record.members.filter((member) => member.status === 'watching');

/**
 * The decline that holds `member` at its current head, or null: `{head, reason, need, restore,
 * holdsVerification}`. Only `decline` and a stopped cycle write it, and only a move of the head (taking it
 * up, a push, a landed reconcile) clears it, so observation never rewrites why the PR is declined.
 */
const declinedAt = (member) => (member.declined?.head === member.expected ? member.declined : null);

/** A blocked PR whose findings this run may still repair: a repair verdict nobody declined at its head. */
const repairable = (member) => member.status === 'blocked' && member.verdict === 'repair' && !declinedAt(member);

/** The PRs the next repair cycle takes up, when the budget allows one. */
function dueRepairs(record) {
  if (record.cycles.active || record.cycles.used >= record.cycles.limit) return [];
  return record.members.filter(repairable);
}

/**
 * The watched PRs whose head no verification here speaks for yet (taken up after an outside push, or never
 * verified by an earlier run), once each is observed at that head: they are verified together.
 */
function dueVerification(record) {
  const pending = record.members.filter((member) => member.status === 'watching' && member.pendingVerification && !member.pendingVerification.failed);
  return pending.every((member) => member.observed === member.expected) ? pending : [];
}

/** The watched PRs whose push landed without its description refresh, observed at that head. */
const dueRefresh = (record) => record.members.filter((member) => member.status === 'watching' && member.refresh && !member.refresh.failed
  && member.refresh.head === member.expected && member.observed === member.expected);

/** True while a repair is under way or due, or a verification or a refresh is still owed. */
const repairWork = (record) => Boolean(record.cycles.active) || dueRepairs(record).length > 0
  || record.members.some((member) => member.status === 'watching' && ((member.pendingVerification && !member.pendingVerification.failed) || (member.refresh && !member.refresh.failed)));

/** Who holds the writer: a session whose last beat is within the lease. */
function liveWriter(record, now) {
  const { writer } = record;
  // A repair, a verification or a refresh runs long steps (a build, a verification, a review): while one
  // is under way or owed, its writer holds the run longer.
  const lease = repairWork(record) ? CYCLE_LEASE_MS : LEASE_MS;
  return writer && now - Date.parse(writer.beat) < lease ? writer : null;
}

/** What the writer does next: poll again, take the final assessment, or hand off. */
function nextStep(record, now) {
  if (record.ended) return { action: 'handoff', reason: record.ended.reason };
  const deadline = Date.parse(record.deadline);
  const left = deadline - now;
  if (record.cycles.active) {
    const urls = record.members.filter((member) => member.status === 'repairing').map((member) => member.url);
    return { action: 'repair', cycle: record.cycles.active, reserved: true, urls, waitSeconds: 0 };
  }
  const due = dueRepairs(record);
  if (due.length > 0) {
    return { action: 'repair', cycle: record.cycles.used + 1, reserved: false, urls: due.map((member) => member.url), waitSeconds: 0 };
  }
  const verify = dueVerification(record);
  if (verify.length > 0) return { action: 'verify', urls: verify.map((member) => member.url), waitSeconds: 0 };
  const refresh = dueRefresh(record);
  if (refresh.length > 0) return { action: 'refresh', urls: refresh.map((member) => member.url), waitSeconds: 0 };
  if (record.quiet?.since) {
    const due = Date.parse(record.quiet.since) + QUIET_MS;
    const wait = Math.max(0, Math.min(due - now, POLL_MS, left));
    return { action: 'final-assessment', due: iso(due), waitSeconds: Math.ceil(wait / 1000) };
  }
  return { action: 'poll', waitSeconds: Math.ceil(Math.max(0, Math.min(POLL_MS, left)) / 1000) };
}

function summary(record, now, extra = {}) {
  return {
    status: record.ended ? 'ended' : 'active',
    run: record.number,
    identity: record.identity,
    origin: record.origin,
    startedAt: record.startedAt,
    deadline: record.deadline,
    secondsLeft: Math.max(0, Math.floor((Date.parse(record.deadline) - now) / 1000)),
    cycles: { used: record.cycles.used, limit: record.cycles.limit },
    activeCycle: record.cycles.active ?? null,
    writer: liveWriter(record, now)?.session ?? null,
    quietSince: record.quiet?.since ?? null,
    members: record.members.map(({ url, repo, checkout, branch, base, status, verified, expected, observed, observedState, draft, verdict, reason, dependsOn, handledFeedback, declined, localRepair, pendingVerification, adopted, preserved, refresh }) => ({
      url, repo, checkout, branch, base, status, verified, expected, observed, observedState: observedState ?? null, draft: draft ?? null, verdict, reason, dependsOn, handledFeedback,
      declined: declined ?? null, localRepair: localRepair ?? null, pendingVerification: pendingVerification ?? null,
      adopted: adopted ?? null, preserved: preserved ?? null, refresh: refresh ?? null,
    })),
    intendedWrites: record.intendedWrites,
    prior: record.prior ?? null,
    ended: record.ended ?? null,
    ...extra,
    next: nextStep(record, now),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Start, join and resume
// ---------------------------------------------------------------------------------------------------------

function identityOf(input) {
  const first = input.members?.find((member) => member.url);
  if (!first) {
    throw new Refusal('nothing-published', 'no PR has a URL, so there is nothing to monitor: the caller reports the failed publication step and the command that resumes it');
  }
  return input.item ? String(input.item) : first.url;
}

/** The members of a run, as the input describes them, before any observation. */
function membersOf(input) {
  const members = (input.members ?? []).map((member) => {
    if (!member.url && !member.repo) throw new Refusal('malformed', 'each member needs a url or a repo');
    if (member.url && !FULL_SHA.test(member.verified ?? '')) {
      throw new Refusal('malformed', `${member.url}: verified must be the full commit SHA the PR was verified or selected at`);
    }
    return {
      repo: member.repo ?? null,
      url: member.url ?? null,
      checkout: member.checkout ?? null,
      base: member.base ?? null,
      branch: member.branch ?? null,
      verified: member.url ? member.verified : null,
      expected: member.url ? member.verified : null,
      observed: null,
      draft: null,
      status: member.url ? 'watching' : 'unpublished',
      verdict: null,
      reason: member.url ? null : (input.unfinished ? `publication stopped at ${input.unfinished.step}: ${input.unfinished.reason}` : 'not published'),
      need: null,
      restore: null,
      unavailable: null,
      evidence: [...(member.evidence ?? [])],
      links: [],
      handledFeedback: [],
      findings: [],
      restsOn: member.restsOn ?? null,
      dependsOn: [],
      observedAt: null,
      observedState: null,
      declined: null,
      localRepair: null,
      pendingVerification: null,
      adopted: null,
      preserved: null,
      refresh: null,
    };
  });
  if (members.length === 0) throw new Refusal('malformed', 'a run needs at least one member');
  linkRevisions(members, input.verifiedTogether ?? true);
  return members;
}

/**
 * What each member's verified result rests on: the revisions it names itself (`restsOn`), or, for a
 * set verified together in one run, every published sibling at the revision that run verified.
 */
function linkRevisions(members, together) {
  for (const member of members) {
    if (!member.url) continue;
    if (Array.isArray(member.restsOn)) {
      member.dependsOn = member.restsOn.map((rest) => {
        if (!rest?.url || !FULL_SHA.test(rest.revision ?? '')) {
          throw new Refusal('malformed', `${member.url}: restsOn needs {url, revision} with a full commit SHA`);
        }
        return { url: rest.url, revision: rest.revision };
      });
    } else if (together) {
      member.dependsOn = members
        .filter((other) => other.url && other.url !== member.url)
        .map((other) => ({ url: other.url, revision: other.expected ?? other.verified }));
    }
  }
}

const sharesWork = (record, identity, members) =>
  record.identity === identity || members.some((member) => member.url && record.members.some((known) => known.url === member.url));

function claim(record, session, now) {
  record.writer = { session, since: iso(now), beat: iso(now) };
}

/** First publication time recorded by `published`, if any. */
function publishedAt(run) {
  const path = join(folderOf(run), 'published.json');
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8')).publishedAt ?? null;
  } catch {
    return null;
  }
}

/**
 * The latest record, or, on an explicit request, a note that it cannot be trusted: the request then starts
 * a fresh run beside it, once no writer can still be using it. An automatic handoff never gets past it.
 */
function previousRun(run, { origin, now, members }) {
  const commands = members.filter((member) => member.url).map((member) => retry(member.url));
  try {
    return { previous: latest(run), prior: null };
  } catch (error) {
    if (!(error instanceof Refusal) || error.result.status !== 'untrusted') throw error;
    if (origin !== 'explicit') {
      error.result.commands = commands;
      error.result.remedy = 'leave the record as it is; an explicit request starts a fresh run beside it, which reports this one incomplete';
      throw error;
    }
    const number = runNumbers(run).at(-1);
    const path = join(folderOf(run), `run-${number}.json`);
    // A record that cannot be trusted may still name a writer that is alive, or may be being written now.
    let beat = NaN;
    try {
      beat = Date.parse(JSON.parse(readFileSync(path, 'utf8'))?.writer?.beat);
    } catch {
      // unreadable: only its file time can tell
    }
    const busyUntil = Number.isFinite(beat)
      ? beat + CYCLE_LEASE_MS - now
      : statSync(path).mtimeMs + CYCLE_LEASE_MS - Date.now();
    if (busyUntil > 0) {
      throw new Refusal('busy', `run ${number}'s record cannot be trusted and was written in the last ${CYCLE_LEASE_MS / 60_000} minutes, so another writer may still hold it`, {
        retryInSeconds: Math.ceil(busyUntil / 1000), commands,
      });
    }
    return {
      previous: null,
      prior: {
        run: number,
        status: 'incomplete',
        reason: error.result.reason,
        missing: [
          `a trustworthy record of run ${number} (${path}): its deadline, used cycles, writes and what it verified`,
          'an independent verification of each PR at its live head, which this run rebuilds',
        ],
      },
    };
  }
}

function start(run, { origin, session, now }, input) {
  if (!['handoff', 'explicit'].includes(origin)) throw new Refusal('malformed', '--origin must be handoff or explicit');
  const identity = identityOf(input);
  const members = membersOf(input);
  return locked(run, () => {
    const { previous, prior } = previousRun(run, { origin, now, members });
    const same = previous && sharesWork(previous, identity, members);
    if (same) expireIfDue(previous, now);
    if (same && !previous.ended) {
      const writer = liveWriter(previous, now);
      if (writer && writer.session !== session) {
        writeRecord(run, previous);
        return summary(previous, now, { role: 'observer', entry: 'joined', session });
      }
      const entry = writer ? 'joined' : 'resumed';
      if (origin === 'handoff') mergeMembers(previous, members);
      // Only an explicit request takes up a head that moved; it shares the run's remaining budget.
      const adopted = origin === 'explicit' ? adoptHeads(previous, members, now) : [];
      if (origin === 'explicit' && entry === 'resumed') {
        const listed = new Set(adopted.map((item) => item.url));
        for (const member of previous.members) {
          if (listed.has(member.url) || !['watching', 'blocked'].includes(member.status)) continue;
          if (member.adopted?.to !== member.expected || !member.pendingVerification || member.pendingVerification.failed || declinedAt(member)?.holdsVerification) continue;
          adopted.push(adoptionEntry(member, dependentsOf(previous, member)));
        }
      }
      claim(previous, session, now);
      writeRecord(run, previous);
      pointMembers(run, previous);
      return summary(previous, now, { role: 'writer', entry, session, ...(adopted.length > 0 ? { adopted } : {}) });
    }
    if (same && origin === 'handoff') {
      // An automatic handoff never grants a fresh budget: the ended run stands.
      writeRecord(run, previous);
      const notMonitored = members
        .filter((member) => member.url && !previous.members.some((known) => known.url === member.url))
        .map((member) => ({ url: member.url, command: retry(member.url) }));
      return summary(previous, now, { role: 'observer', entry: 'ended', session, notMonitored });
    }
    let startedAt = now;
    if (origin === 'handoff') {
      const times = [input.publishedAt, publishedAt(run)].filter(Boolean).map((value) => parseTime(value, 'publishedAt'));
      if (times.length === 0) throw new Refusal('malformed', 'a handoff needs publishedAt, the first publication time');
      startedAt = Math.min(...times);
    }
    const record = {
      format: FORMAT,
      number: (runNumbers(run).at(-1) ?? 0) + 1,
      identity,
      item: input.item ?? null,
      input: input.input ?? input.item ?? null,
      origin,
      startedAt: iso(startedAt),
      deadline: iso(startedAt + DEADLINE_MS),
      unfinished: input.unfinished ?? null,
      verifiedTogether: input.verifiedTogether ?? true,
      intendedWrites: [],
      cycles: { used: 0, limit: CYCLE_LIMIT, entries: [], active: null },
      members,
      quiet: null,
      writer: null,
      ended: null,
      history: [{ at: iso(now), event: 'start', origin, session }],
    };
    if (previous) record.previous = previous.number;
    if (prior) {
      record.prior = prior;
      record.previous = prior.run;
    }
    const { reconciled, adopted } = origin === 'explicit' ? carryOver(record, same ? previous : null, prior, now) : { reconciled: [], adopted: [] };
    claim(record, session, now);
    expireIfDue(record, now);
    writeRecord(run, record);
    pointMembers(run, record);
    return summary(record, now, {
      role: 'writer', entry: 'fresh', session, ...(reconciled.length > 0 ? { reconciled } : {}), ...(adopted.length > 0 ? { adopted } : {}),
    });
  });
}

/** The latest push intended to `url` whose outcome nobody has settled: cleared and in flight, or uncertain. */
const unsettledWrite = (record, url) => {
  const write = record.intendedWrites.findLast((each) => each.url === url && each.kind !== 'refresh');
  return write && UNSETTLED.has(write.state) && write.to ? write : null;
};

/**
 * The run's own repair of `member` that the host may not hold: the newer, by when each was recorded, of
 * its kept-local repair and the commit of `write`, its push whose outcome is open, so a push built on a
 * repair kept earlier names the newer commit. A not-landed reconcile, a fresh run's carry-over, a take-up
 * and the handoff all read it here.
 */
function ownRepair(member, write) {
  const local = member.localRepair ?? null;
  if (!write?.to) return local;
  const at = write.recordedAt ?? write.clearedAt ?? write.at;
  if (local && Date.parse(local.at) > Date.parse(at)) return local;
  return { head: write.to, checkout: member.checkout, cycle: write.cycle, at };
}

/** Marks a head as one no verification here speaks for yet. */
function needVerification(member, reason, now) {
  member.pendingVerification = { reason, since: iso(now), failed: null };
}

/**
 * The verification `member` owes that the gate of `cycle` cannot have covered: one owed since the cycle was
 * reserved (a sibling taken up during it, so the gate may have verified with the sibling's former head).
 * Every path keeps it: no push of that cycle is cleared and a landed one keeps it owed. Only a passing
 * `record-verification`, or the push of a cycle reserved after it (its gate verifies with the heads the
 * host holds then), settles it.
 */
function owedAfterGate(record, member, cycle) {
  const owed = member.pendingVerification;
  const reserved = Date.parse(record.cycles.entries[cycle - 1]?.at);
  return owed && !(Date.parse(owed.since) < reserved) ? owed : null;
}

/**
 * Takes up `head` as the PR's new starting point on an explicit request: the evidence of the former head no
 * longer counts, the findings are assessed again, and a repair kept local is set aside, never replayed. The
 * run's own push still `pending` an outcome is superseded by that head: its commit is set aside the same
 * way, and observation no longer reconciles it.
 */
function adopt(member, head, reason, now, pending = null) {
  member.adopted = { from: member.verified ?? member.expected, to: head, at: iso(now) };
  member.preserved = ownRepair(member, pending) ?? member.preserved ?? null;
  // A push whose outcome is unknown may be in the head taken up: only inspect and align tell.
  if (pending && member.preserved?.head === pending.to) member.preserved = { ...member.preserved, unsettled: true };
  if (pending) {
    Object.assign(pending, {
      state: 'superseded', reason: `outcome unknown: the host moved to ${head}, taken up on request; recover.mjs inspect shows whether it holds ${pending.to}`, reconciledAt: iso(now),
    });
  }
  Object.assign(member, {
    status: 'watching', expected: head, verdict: null, findings: [], reason: null, need: null, restore: null,
    unavailable: null, declined: null, localRepair: null, evidence: [], refresh: null,
  });
  needVerification(member, reason, now);
}

/** What `member` rests on that is still moved: a paused sibling whose head moved, or one at another revision. */
const movedRest = (record, member) => member.dependsOn.find((rest) => {
  const sibling = record.members.find((other) => other.url === rest.url);
  if (!sibling) return false;
  const moved = sibling.status === 'paused' && sibling.observed && sibling.observed !== sibling.expected;
  return Boolean(moved || (sibling.expected && sibling.expected !== rest.revision));
});

/**
 * The explicit request's heads, against an active run: a PR whose head moved is taken up, and every PR
 * whose verified result rests on it is verified again with it. A PR in a cycle, merged or closed, or whose
 * own uncertain push is that head (observation settles it), is left to the run.
 */
function adoptHeads(record, members, now) {
  const adopted = [];
  for (const given of members) {
    const member = given.url && record.members.find((known) => known.url === given.url);
    const head = given.verified;
    if (!member || !['watching', 'blocked', 'paused'].includes(member.status) || head === member.expected) continue;
    const pending = unsettledWrite(record, member.url);
    if (pending?.to === head) continue;
    adopt(member, head, `head moved from ${member.expected} to ${head}; taken up on request`, now, pending);
    const dependents = [];
    for (const other of record.members) {
      const rest = other !== member && other.dependsOn.find((entry) => entry.url === member.url);
      if (!rest || ['merged', 'closed', 'unpublished'].includes(other.status)) continue;
      rest.revision = head;
      if (other.status === 'paused' && other.reason?.startsWith(`rests on ${member.url} at `)) {
        // Paused for this PR alone: it goes on. Paused also for a sibling still moved: it waits for that one.
        const off = movedRest(record, other);
        if (off) other.reason = `rests on ${off.url} at ${off.revision}, which moved`;
        else Object.assign(other, { status: 'watching', reason: null });
      }
      needVerification(other, `rests on ${member.url}, taken up at ${head}`, now);
      dependents.push(other.url);
    }
    record.quiet = null;
    record.history.push({ at: iso(now), event: 'adopted', url: member.url, from: member.adopted.from, to: head, dependents });
    adopted.push(adoptionEntry(member, dependents));
  }
  return adopted;
}

/** One entry in the top-level `adopted` list returned by `start`. */
const adoptionEntry = (member, dependents) => ({
  url: member.url, from: member.adopted.from, to: member.expected, preserved: member.preserved, dependents,
});

/** Live siblings that still owe verification because they depend on `member`. */
const dependentsOf = (record, member, sourceMembers = record.members) => record.members
  .filter((other) => other !== member && LIVE.has(other.status) && other.pendingVerification
    && sourceMembers.find((known) => known.url === other.url)?.dependsOn.some((rest) => rest.url === member.url))
  .map((other) => other.url);

/**
 * A fresh explicit run against what the previous one recorded, PR by PR: a head that run verified keeps
 * its evidence; a head its own unsettled push left is that push, landed (only the description refresh is
 * owed); any other head, or one no earlier run here verified, is verified independently before success.
 */
function carryOver(record, previous, prior, now) {
  const reconciled = [];
  const taken = [];
  for (const member of record.members) {
    if (!member.url) continue;
    const head = member.expected;
    const before = previous?.members.find((known) => known.url === member.url);
    if (!before) {
      const why = prior ? `run ${prior.run}'s record cannot be trusted` : previous ? `run ${previous.number} did not monitor it` : 'no earlier run here verified this head';
      member.verified = null;
      needVerification(member, why, now);
      continue;
    }
    const write = unsettledWrite(previous, member.url);
    if (write?.to === head) {
      const cycle = previous.cycles.entries[write.cycle - 1];
      Object.assign(member, { verified: head, evidence: [...new Set([...before.evidence, ...(cycle?.evidence ?? [])])] });
      member.refresh = { head, reason: `the push of cycle ${write.cycle} in run ${previous.number} landed, but its description refresh was not confirmed`, failed: null };
      const owed = owedAfterGate(previous, before, write.cycle);
      if (owed) needVerification(member, owed.reason, now);
      reconciled.push({ url: member.url, run: previous.number, cycle: write.cycle, outcome: 'landed', head });
      continue;
    }
    if (write) reconciled.push({ url: member.url, run: previous.number, cycle: write.cycle, outcome: write.from === head ? 'not-landed' : 'unexplained', head });
    // A repair the run before kept local, or the newer commit of its push that did not land, stays on record.
    member.localRepair = (write?.from === head ? ownRepair(before, write) : before.localRepair) ?? null;
    if (before.pendingVerification && before.expected === head) {
      // Still owed from the run before: the same head, the same verification.
      Object.assign(member, { verified: before.verified ?? null, adopted: before.adopted ?? null, preserved: before.preserved ?? null });
      needVerification(member, before.pendingVerification.reason, now);
      if (before.adopted?.to === head) taken.push(member);
      continue;
    }
    if (before.verified && before.verified === head && !before.pendingVerification) {
      member.evidence = [...before.evidence];
      if (before.refresh?.head === head && !before.refresh.failed) member.refresh = { ...before.refresh };
      member.preserved = before.preserved ?? null;
      continue;
    }
    member.preserved = before.preserved ?? null;
    member.verified = before.verified ?? null;
    member.expected = before.expected ?? head;
    adopt(member, head, `head moved from ${before.verified ?? before.expected} to ${head} after run ${previous.number}`, now, write);
    taken.push(member);
  }
  // A result verified with a sibling at a revision the host no longer holds is verified again with it.
  for (const member of record.members) {
    const before = previous?.members.find((known) => known.url === member.url);
    if (!member.url || member.pendingVerification || !before) continue;
    const moved = before.dependsOn.find((rest) => {
      const sibling = record.members.find((other) => other.url === rest.url);
      return sibling?.expected && sibling.expected !== rest.revision;
    });
    if (moved) needVerification(member, `rests on ${moved.url} at ${moved.revision}, which moved to ${record.members.find((other) => other.url === moved.url).expected}`, now);
  }
  if (reconciled.length > 0) record.history.push({ at: iso(now), event: 'reconciled', writes: reconciled });
  // Listed as an active run's adoption is: the head taken up, the repair set aside, the PRs verified again with it.
  const adopted = taken.map((member) => {
    const dependents = dependentsOf(record, member, previous.members);
    record.history.push({ at: iso(now), event: 'adopted', url: member.url, from: member.adopted.from, to: member.expected, dependents });
    return adoptionEntry(member, dependents);
  });
  return { reconciled, adopted };
}

/** A repeated handoff adds the PRs published since; members already known keep their progress. */
function mergeMembers(record, members) {
  for (const member of members) {
    if (!member.url) continue;
    const known = record.members.find((existing) => existing.url === member.url);
    if (known) continue;
    const placeholder = record.members.find((existing) => existing.status === 'unpublished' && existing.repo && existing.repo === member.repo);
    if (placeholder) Object.assign(placeholder, member);
    else record.members.push(member);
  }
  linkRevisions(record.members, record.verifiedTogether);
  if (record.members.every((member) => member.status !== 'unpublished')) record.unfinished = null;
}

function expireIfDue(record, now) {
  if (!record.ended && now >= Date.parse(record.deadline)) end(record, now, 'expired', `the deadline ${record.deadline} passed`);
}

function end(record, now, status, reason) {
  record.ended = { at: iso(now), status, reason };
  record.quiet = null;
  record.history.push({ at: iso(now), event: 'end', status, reason });
}

// ---------------------------------------------------------------------------------------------------------
// The writer's commands
// ---------------------------------------------------------------------------------------------------------

/** Loads the current run for a writer command: it must exist, be in time and be held by `session`. */
function asWriter(run, session, now, body, { endedIsResult = false } = {}) {
  return locked(run, () => {
    const record = latest(run);
    if (!record) throw new Refusal('missing', 'no monitoring run has started here: start one at handoff or on an explicit request');
    expireIfDue(record, now);
    if (record.ended) {
      writeRecord(run, record);
      if (endedIsResult) return summary(record, now, { role: liveWriter(record, now)?.session === session ? 'writer' : 'observer', session });
      throw new Refusal('ended', `run ${record.number} has ended: ${record.ended.reason}`, summary(record, now));
    }
    const writer = liveWriter(record, now);
    if (!writer || writer.session !== session) {
      throw new Refusal('not-writer', writer ? `session ${writer.session} is the writer of run ${record.number}` : `run ${record.number} has no writer: start it again to resume`, summary(record, now));
    }
    record.writer.beat = iso(now);
    let extra;
    try {
      extra = body(record) ?? {};
    } catch (error) {
      // A refusal that noted something on the record (`keep`) still saves it.
      if (error instanceof Refusal && error.keep) writeRecord(run, record);
      throw error;
    }
    writeRecord(run, record);
    return summary(record, now, { role: 'writer', session, ...extra });
  });
}

/**
 * Reserves the next repair cycle for the PRs it repairs, before any edit: one cycle for the whole
 * coordinated attempt, a conflict repair included. Refuses a fourth cycle, a second active one and a PR
 * that has merged, closed, paused or been declined.
 */
function reserveCycle(run, { session, now, reason, urls }) {
  return asWriter(run, session, now, (record) => {
    if (!reason) throw new Refusal('malformed', 'a repair cycle needs --reason');
    if (!urls?.length) throw new Refusal('malformed', 'a repair cycle needs the --url of each PR it repairs');
    if (record.cycles.active) {
      throw new Refusal('cycle-active', `repair cycle ${record.cycles.active} is still active: close it first`, summary(record, now));
    }
    if (record.cycles.used >= record.cycles.limit) {
      throw new Refusal('cycle-cap', `all ${record.cycles.limit} repair cycles of run ${record.number} are used`, summary(record, now));
    }
    const members = urls.map((url) => {
      const member = record.members.find((candidate) => candidate.url === url);
      if (!member) throw new Refusal('malformed', `${url} is not a member of run ${record.number}`);
      if (!['watching', 'blocked'].includes(member.status) || declinedAt(member)) {
        const why = declinedAt(member) ? `declined: ${member.declined.reason}` : `${member.status}${member.reason ? `: ${member.reason}` : ''}`;
        throw new Refusal('not-repairable', `${url} cannot be repaired in this run (${why})`, summary(record, now));
      }
      return member;
    });
    record.cycles.used += 1;
    record.cycles.active = record.cycles.used;
    record.cycles.entries.push({ cycle: record.cycles.used, at: iso(now), reason, urls: [...urls], outcome: null });
    for (const member of members) {
      member.status = 'repairing';
      record.intendedWrites.push({ cycle: record.cycles.used, url: member.url, from: member.expected, at: iso(now), state: 'intended' });
    }
    record.quiet = null;
    record.history.push({ at: iso(now), event: 'cycle', cycle: record.cycles.used, reason, urls: [...urls] });
  });
}

/** The latest intended push of `url`, in the active cycle when one is. */
function intendedWrite(record, url) {
  const pushes = record.intendedWrites.filter((write) => write.url === url && write.kind !== 'refresh');
  return pushes.findLast((write) => !record.cycles.active || write.cycle === record.cycles.active) ?? pushes.at(-1);
}

/**
 * Clears one remote write immediately before it: a push of the active cycle to a PR it still repairs, or the
 * description refresh a landed push still owes. Either needs the session to hold the run with time left, a
 * fresh observation that confirmed the PR open at the head it is expected at, and no earlier push to it
 * whose outcome is unknown: that one is settled by observing the host first. A push also needs no
 * verification its cycle's gate did not cover (`owedAfterGate`). Records the commit the write
 * leaves on the branch, so an interruption can be reconciled, and prints the head the host must still hold
 * and the deadline, for the guard of the write itself.
 */
function checkWrite(run, { session, now, url, head }) {
  if (!url) throw new Refusal('malformed', 'check-write needs --url');
  if (!FULL_SHA.test(head ?? '')) throw new Refusal('malformed', 'check-write needs --head, the full commit SHA the write leaves on the branch');
  return asWriter(run, session, now, (record) => {
    const member = record.members.find((candidate) => candidate.url === url);
    if (!member) throw new Refusal('malformed', `${url} is not a member of run ${record.number}`);
    const withhold = (why) => {
      throw new Refusal('withheld', `write to ${url} withheld: ${why}`, summary(record, now));
    };
    const active = record.cycles.active;
    const refreshing = !active && member.status === 'watching' && member.refresh && !member.refresh.failed;
    if (refreshing) {
      if (head !== member.refresh.head) withhold(`its outstanding refresh is for ${member.refresh.head}, not ${head}`);
    } else {
      if (!active) withhold('no repair cycle is active');
      if (!record.cycles.entries[active - 1].urls.includes(url)) withhold(`it is not part of repair cycle ${active}`);
      if (member.status !== 'repairing') withhold(`it is ${member.status}${member.reason ? `: ${member.reason}` : ''}`);
    }
    const unsettled = unsettledWrite(record, url);
    if (unsettled) {
      // Noted, so a `withheld` recorded for this refusal leaves that push for the host to settle.
      unsettled.refusedAt = iso(now);
      const refusal = new Refusal('withheld', `write to ${url} withheld: the push of cycle ${unsettled.cycle} (${unsettled.from} to ${unsettled.to}) was cleared at ${unsettled.clearedAt ?? unsettled.recordedAt} and its outcome is unknown: observe the PR so the host settles it first`, summary(record, now));
      refusal.keep = true;
      throw refusal;
    }
    const owed = !refreshing && owedAfterGate(record, member, active);
    if (owed) {
      withhold(`it owes a verification (${owed.reason}) that repair cycle ${active}'s gate did not cover: record it withheld and close the cycle kept-local, so a later cycle's gate verifies it with the current heads`);
    }
    const seen = member.observedAt ? Date.parse(member.observedAt) : NaN;
    if (!Number.isFinite(seen) || now - seen > FRESH_MS) {
      withhold(`its last observation (${member.observedAt ?? 'none'}) is older than ${FRESH_MS / 1000} seconds: observe it again first`);
    }
    if (member.observedState !== 'open') withhold(`the last observation did not confirm its open state (${member.observedState ?? 'unknown'})`);
    if (member.observed !== member.expected) withhold(`the host head ${member.observed ?? 'unknown'} is not the expected ${member.expected}`);
    let write;
    if (refreshing) {
      write = { cycle: null, kind: 'refresh', url, from: head, at: iso(now), state: 'intended' };
      record.intendedWrites.push(write);
    } else {
      write = intendedWrite(record, url);
    }
    if (write) Object.assign(write, { state: 'in-flight', to: head, clearedAt: iso(now) });
    return {
      write: {
        url, kind: refreshing ? 'refresh' : 'push', head, expectedHead: member.expected, deadline: record.deadline,
        checkout: member.checkout, branch: member.branch, base: member.base,
      },
    };
  });
}

/**
 * The session that wrote last may record what its writes and cycles came to even after the deadline,
 * a merge or a lost lease: the outcome of a write in flight is a fact for the handoff.
 */
function asRecorder(run, session, now, body) {
  return locked(run, () => {
    const record = latest(run);
    if (!record) throw new Refusal('missing', 'no monitoring run has started here');
    if (!session || record.writer?.session !== session) {
      throw new Refusal('not-writer', `session ${session} is not the writer of run ${record.number}`, summary(record, now));
    }
    const live = !record.ended && now < Date.parse(record.deadline);
    if (live) record.writer.beat = iso(now);
    const extra = body(record) ?? {};
    expireIfDue(record, now);
    writeRecord(run, record);
    return summary(record, now, { role: 'writer', session, ...extra });
  });
}

/** The latest of `writes` to be cleared. */
const lastCleared = (writes) => writes.reduce((last, write) => (!last || Date.parse(write.clearedAt ?? 0) >= Date.parse(last.clearedAt ?? 0) ? write : last), null);

/**
 * The write an outcome settles, chosen by kind and state, never by URL alone: `refreshed` the description
 * refresh in flight; `pushed` the push of the active cycle; `failed` or `uncertain` the write cleared last
 * whose outcome is open (the cycle's push while one holds the PR); `withheld` the write just cleared, or the
 * push not yet cleared. A push already landed is never rewritten. `leave` marks an unsettled push that a
 * `withheld` does not settle: check-write refused because of it, so only the host settles it.
 */
function writeToSettle(record, member, outcome) {
  const url = member.url;
  const own = record.intendedWrites.filter((write) => write.url === url);
  const none = (why) => {
    throw new Refusal('malformed', `no write to ${url} ${why}`);
  };
  if (outcome === 'refreshed') {
    return { write: lastCleared(own.filter((write) => write.kind === 'refresh' && write.state === 'in-flight')) ?? none('is a description refresh in flight') };
  }
  if (outcome === 'pushed') return { write: intendedWrite(record, url) ?? none('was intended in this run') };
  const active = record.cycles.active;
  const inCycle = active && record.cycles.entries[active - 1].urls.includes(url);
  const candidates = inCycle ? own.filter((write) => write.kind !== 'refresh' && write.cycle === active) : own;
  const open = lastCleared(candidates.filter((write) => UNSETTLED.has(write.state)));
  if (outcome !== 'withheld') {
    if (open) return { write: open };
    const cycleWrite = inCycle ? candidates.find((write) => write.state !== 'pushed') : null;
    return { write: cycleWrite ?? none('was cleared whose outcome is still open') };
  }
  if (open) {
    const refused = open.refusedAt && Date.parse(open.refusedAt) >= Date.parse(open.clearedAt ?? 0);
    return open.state === 'in-flight' && !refused ? { write: open } : { write: open, leave: true };
  }
  if (inCycle) return { write: candidates.find((write) => write.state !== 'pushed') ?? none(`is left to withhold in cycle ${active}`) };
  if (member.refresh && !member.refresh.failed) return { write: null, refresh: true };
  return { write: own.findLast((write) => write.kind !== 'refresh' && !['pushed', ...UNSETTLED].includes(write.state)) ?? none('is left to withhold') };
}

/** Records the actual outcome of one write. A push makes the pushed commit the head to assess next. */
function recordWrite(run, { session, now, url, outcome, head, reason }) {
  if (!url) throw new Refusal('malformed', 'record-write needs --url');
  if (!WRITE_OUTCOMES.has(outcome)) throw new Refusal('malformed', `--outcome must be one of ${[...WRITE_OUTCOMES].join(', ')}`);
  if (head != null && !FULL_SHA.test(head)) throw new Refusal('malformed', `--head ${head} is not a full commit SHA`);
  if (outcome === 'pushed' && !head) throw new Refusal('malformed', 'a push needs --head, the commit pushed');
  return asRecorder(run, session, now, (record) => {
    const member = record.members.find((candidate) => candidate.url === url);
    if (!member) throw new Refusal('malformed', `${url} is not a member of run ${record.number}`);
    const { write, leave, refresh } = writeToSettle(record, member, outcome);
    if (refresh || write?.kind === 'refresh') {
      // A refresh withheld before it was cleared stays owed: the next observation may clear it again.
      if (write) Object.assign(write, { state: outcome, ...(reason ? { reason } : {}), recordedAt: iso(now) });
      record.history.push({ at: iso(now), event: 'refresh', url, outcome, reason: reason ?? null });
      if (write && member.refresh) {
        if (outcome === 'refreshed') member.refresh = null;
        else member.refresh.failed = reason ?? outcome;
      }
      return;
    }
    if (!leave) Object.assign(write, { state: outcome, ...(head ? { to: head } : {}), ...(reason ? { reason } : {}), recordedAt: iso(now) });
    record.history.push({ at: iso(now), event: 'write', url, outcome, head: head ?? null, reason: reason ?? null, ...(leave ? { left: 'its push is unsettled: the host settles it' } : {}) });
    if (outcome === 'pushed' && member.status === 'repairing') {
      landPush(record, member, head, write.cycle);
    } else if (outcome !== 'pushed' && head) {
      member.localRepair = { head, checkout: member.checkout, cycle: write.cycle, at: iso(now) };
    }
  });
}

/**
 * A push of a repair the gate verified landed: the pushed commit is the head to assess next, verified, and
 * what siblings rest on moves with it. A verification the gate did not cover stays owed at the new head.
 */
function landPush(record, member, head, cycle) {
  for (const other of record.members) {
    for (const rest of other.dependsOn) if (rest.url === member.url && other.url !== member.url) rest.revision = head;
  }
  const owed = owedAfterGate(record, member, cycle);
  Object.assign(member, {
    status: 'watching', verified: head, expected: head, verdict: null, findings: [], reason: null, need: null, restore: null,
    unavailable: null, declined: null, localRepair: null, pendingVerification: owed ? { ...owed, failed: null } : null, refresh: null,
  });
  record.quiet = null;
}

/**
 * Closes the active cycle with its outcome. A PR it still holds goes back to watching when the repair was
 * kept local and another cycle may try (`kept-local`), or is declined for this run (`stopped`).
 */
/**
 * Ends the active cycle. A PR it still holds goes back to watching when the repair was kept local and
 * another cycle may try (`kept-local`), or is declined for this run (`stopped`).
 */
function finishCycle(record, now, { outcome, reason, evidence = [] }) {
  const active = record.cycles.active;
  const entry = record.cycles.entries[active - 1];
  const held = record.members.filter((member) => member.status === 'repairing');
  Object.assign(entry, { outcome, result: reason, closedAt: iso(now), evidence: [...evidence] });
  for (const member of record.members) {
    if (entry.urls.includes(member.url)) member.evidence = [...new Set([...member.evidence, ...evidence])];
  }
  for (const member of held) {
    member.reason = `repair cycle ${active} ${outcome === 'stopped' ? 'stopped' : 'kept its repair local'}: ${reason}`;
    if (outcome === 'stopped') {
      member.status = 'blocked';
      member.declined = { head: member.expected, reason: member.reason, need: null, restore: null, holdsVerification: false };
    } else {
      member.status = 'watching';
    }
  }
  settlePartialPush(record, entry, active);
  record.cycles.active = null;
  record.history.push({ at: iso(now), event: 'cycle-closed', cycle: active, outcome, reason });
}

/**
 * A cycle that pushed some of its PRs and kept others local leaves the host holding a combination no
 * round verified: each pushed PR was verified with its siblings' repaired heads, and each unpushed one
 * at its old head was verified with the pushed PR's old head. Record what each really rests on, then
 * pause every PR whose sibling's head on the host is not that revision.
 */
function settlePartialPush(record, entry, active) {
  const inCycle = record.members.filter((member) => entry.urls.includes(member.url));
  const pushedWrite = (member) => record.intendedWrites.findLast((write) => write.url === member.url && write.cycle === active && write.state === 'pushed');
  const pushed = inCycle.filter(pushedWrite);
  const local = inCycle.filter((member) => !pushedWrite(member));
  if (pushed.length === 0 || local.length === 0) return;
  for (const member of pushed) {
    for (const other of local) {
      const onOther = member.dependsOn.find((rest) => rest.url === other.url);
      if (onOther && other.localRepair?.cycle === active) onOther.revision = other.localRepair.head;
      const onMember = other.dependsOn.find((rest) => rest.url === member.url);
      if (onMember) onMember.revision = pushedWrite(member).from;
    }
  }
  for (const member of inCycle) {
    if (!LIVE.has(member.status)) continue;
    const off = member.dependsOn.find((rest) => {
      const sibling = record.members.find((candidate) => candidate.url === rest.url);
      return sibling?.expected && sibling.expected !== rest.revision;
    });
    if (off) pause(record, member, `rests on ${off.url} at ${off.revision}, which the host does not hold: repair cycle ${active} pushed only part of the set`);
  }
}

const pushedIn = (record, cycle) => record.intendedWrites.some((write) => write.cycle === cycle && write.state === 'pushed');

/**
 * Closes a cycle that ended without a push: every PR it held merged, closed or paused first. It closes
 * as stopped, so the open siblings go on. A cycle that pushed is closed by the flow, with its reports.
 */
function closeIfEmpty(record, now) {
  const active = record.cycles.active;
  if (!active || pushedIn(record, active) || record.members.some((member) => member.status === 'repairing')) return;
  const urls = record.cycles.entries[active - 1].urls;
  const fates = record.members.filter((member) => urls.includes(member.url)).map((member) => `${member.url} ${member.status}`);
  finishCycle(record, now, { outcome: 'stopped', reason: `no PR left in the cycle: ${fates.join(', ')}` });
}

/** Closes the active cycle with its outcome; `pushed` needs a recorded push and no PR still held. */
function closeCycle(run, { session, now, outcome, reason, evidence }) {
  if (!CYCLE_OUTCOMES.has(outcome)) throw new Refusal('malformed', `--outcome must be one of ${[...CYCLE_OUTCOMES].join(', ')}`);
  if (!reason) throw new Refusal('malformed', 'closing a cycle needs --reason');
  return asRecorder(run, session, now, (record) => {
    const active = record.cycles.active;
    if (!active) throw new Refusal('malformed', 'no repair cycle is active');
    const held = record.members.filter((member) => member.status === 'repairing');
    if (outcome === 'pushed' && held.length > 0) {
      throw new Refusal('malformed', `cycle ${active} cannot close as pushed: ${held.map((member) => member.url).join(', ')} has no recorded push`);
    }
    if (outcome === 'pushed' && !pushedIn(record, active)) {
      throw new Refusal('malformed', `cycle ${active} cannot close as pushed: it recorded no push`);
    }
    finishCycle(record, now, { outcome, reason, evidence });
    if (!record.ended) settle(record, now, new Map());
  });
}

/**
 * Declines a repair this run will not attempt (a cause outside the change, or one it cannot settle), with
 * the access or checkout it `need`s and how to `restore` it when a helper named them. An `unverifiable`
 * head (unreadable, or unsafe to align) also holds back a verification it owes until it moves; any other
 * decline lets that verification go on once the PR is observed clean.
 */
function decline(run, { session, now, url, reason, need, restore, unverifiable }) {
  if (!url || !reason) throw new Refusal('malformed', 'decline needs --url and --reason');
  return asWriter(run, session, now, (record) => {
    const member = record.members.find((candidate) => candidate.url === url);
    if (!member) throw new Refusal('malformed', `${url} is not a member of run ${record.number}`);
    if (!['watching', 'blocked'].includes(member.status)) {
      throw new Refusal('not-repairable', `${url} is ${member.status}: close its cycle instead`, summary(record, now));
    }
    const declined = { head: member.expected, reason, need: need || null, restore: restore || null, holdsVerification: Boolean(unverifiable) };
    Object.assign(member, { status: 'blocked', reason, declined });
    record.history.push({ at: iso(now), event: 'declined', url, reason });
    settle(record, now, new Map());
  });
}

/** One row of an observation, with the facts its snapshot holds when it names one. */
function readRow(row) {
  if (!row?.url) throw new Refusal('malformed', 'each observation needs the url of a member');
  if (!VERDICTS.has(row.verdict)) throw new Refusal('malformed', `${row.url}: verdict must be one of ${[...VERDICTS].join(', ')}`);
  const facts = { ...row, links: [...(row.links ?? [])], bots: [...(row.feedback ?? [])], findings: [...(row.findings ?? [])] };
  for (const finding of facts.findings) {
    if (!finding?.id || !finding?.correction) throw new Refusal('malformed', `${row.url}: each finding needs an id and a correction`);
  }
  if (row.snapshot) {
    let snapshot;
    try {
      snapshot = JSON.parse(readFileSync(row.snapshot, 'utf8'));
    } catch (error) {
      throw new Refusal('malformed', `${row.url}: snapshot ${row.snapshot} cannot be read: ${error.message}`);
    }
    facts.head = snapshot.head?.sha ?? facts.head ?? null;
    facts.state = snapshot.pr?.state ?? facts.state;
    facts.draft = snapshot.pr?.draft ?? null;
    facts.observedAt = snapshot.observedAt ?? null;
    facts.bots = (snapshot.feedback ?? [])
      .filter((item) => item.author?.type === 'bot' && item.resolved !== true && item.outdated !== true)
      .map((item) => String(item.id));
  }
  if (facts.head != null && !FULL_SHA.test(facts.head)) throw new Refusal('malformed', `${row.url}: head ${facts.head} is not a full commit SHA`);
  return facts;
}

/** Pauses `member` and every member whose verified result rests on its revision. */
function pause(record, member, reason) {
  member.status = 'paused';
  member.reason = reason;
  for (const other of record.members) {
    const rest = LIVE.has(other.status) && other.dependsOn.find((entry) => entry.url === member.url);
    if (rest) {
      other.status = 'paused';
      other.reason = `rests on ${member.url} at ${rest.revision}, which moved`;
    }
  }
}

/**
 * Settles a push whose outcome is unknown against the head the host shows: that push's commit means it
 * landed, so it is recorded without being repeated and only its description refresh is owed; the head it
 * started from means it did not, so it may be cleared again. Any other head is left to the pause.
 */
function reconcileWrite(record, member, row, now, reconciled) {
  const write = row.head && row.state !== 'merged' && row.state !== 'closed' ? unsettledWrite(record, member.url) : null;
  if (!write) return false;
  const settle = (outcome, reason) => {
    Object.assign(write, { state: outcome === 'landed' ? 'pushed' : 'failed', reason, reconciledAt: iso(now) });
    record.history.push({ at: iso(now), event: 'reconciled', url: member.url, cycle: write.cycle, outcome, head: row.head });
    reconciled.push({ url: member.url, cycle: write.cycle, outcome, head: row.head });
  };
  if (row.head === write.to) {
    settle('landed', `landed: the host holds ${write.to}, reconciled after an interrupted or uncertain write`);
    landPush(record, member, write.to, write.cycle);
    member.refresh = { head: write.to, reason: `the push of cycle ${write.cycle} landed, but its description refresh was not confirmed`, failed: null };
    Object.assign(member, { observed: row.head, observedAt: row.observedAt ?? iso(now), observedState: row.state ?? null });
    return true;
  }
  if (row.head === write.from) {
    settle('not-landed', `not landed: the host still holds ${write.from}`);
    // Its commit is still local: a later cycle builds on it, and the handoff names it.
    member.localRepair = ownRepair(member, write);
  } else reconciled.push({ url: member.url, cycle: write.cycle, outcome: 'unexplained', head: row.head });
  return false;
}

function observe(run, { session, now }, rows) {
  if (!Array.isArray(rows)) throw new Refusal('malformed', 'an observation is a JSON array of rows');
  const facts = rows.map(readRow);
  const reconciled = [];
  return asWriter(run, session, now, (record) => {
    const seen = new Map();
    for (const row of facts) {
      const member = record.members.find((candidate) => candidate.url === row.url);
      if (!member) throw new Refusal('malformed', `${row.url} is not a member of run ${record.number}`);
      seen.set(member.url, row);
      if (!LIVE.has(member.status)) continue;
      // The run's own push, landed: its assessment was made against the former head, so take the next one.
      if (reconcileWrite(record, member, row, now, reconciled)) continue;
      const repairing = member.status === 'repairing';
      const cycle = repairing ? ` during repair cycle ${record.cycles.active}` : '';
      member.verdict = row.verdict;
      member.observed = row.head ?? member.observed;
      member.unavailable = row.verdict === 'unavailable'
        ? { head: member.expected, reason: row.reason ?? null, need: row.need ?? null, restore: row.restore ?? null }
        : null;
      // Only a row that confirms a head counts as a fresh observation for clearing a write.
      if (row.head) {
        member.observedAt = row.observedAt ?? iso(now);
        member.observedState = row.state ?? null;
      }
      if (row.draft != null) member.draft = row.draft;
      member.links = [...new Set([...member.links, ...row.links])];
      member.handledFeedback = [...new Set([...member.handledFeedback, ...row.bots])];
      if (!repairing) {
        member.findings = row.verdict === 'repair' ? row.findings : [];
        const declined = row.verdict === 'repair' && declinedAt(member);
        member.reason = declined ? `declined: ${member.declined.reason}` : row.reason ?? null;
      }
      if (row.state === 'merged') {
        member.status = 'merged';
        member.reason = `merged${cycle || ' before monitoring verified it'}`;
      } else if (row.state === 'closed') {
        member.status = 'closed';
        member.reason = `closed without merging${cycle}`;
      } else if (row.head && row.head !== member.expected) {
        pause(record, member, `head moved from ${member.expected} to ${row.head}${cycle}`);
      } else if (repairing) {
        // A cycle holds it: only a stop condition changes it until the cycle closes.
      } else if (row.verdict === 'repair' || row.verdict === 'unavailable') {
        member.status = 'blocked';
        member.need = row.need ?? null;
        member.restore = row.restore ?? null;
      } else if (member.pendingVerification?.failed?.head === member.expected) {
        // Clean CI does not clear a verification that failed at this head.
        Object.assign(member, { status: 'blocked', reason: member.pendingVerification.failed.reason, need: null, restore: null });
      } else if (member.pendingVerification && declinedAt(member)?.holdsVerification) {
        // Nor a head declined as unverifiable (unreadable or unsafe to align): it waits for a move.
        Object.assign(member, { status: 'blocked', reason: `declined: ${member.declined.reason}`, need: null, restore: null });
      } else {
        Object.assign(member, { status: 'watching', need: null, restore: null });
      }
    }
    for (const member of record.members) {
      if (['merged', 'closed', 'paused', 'blocked'].includes(member.status) && seen.has(member.url)) {
        record.history.push({ at: iso(now), event: member.status, url: member.url, reason: member.reason });
      }
    }
    closeIfEmpty(record, now);
    settle(record, now, seen);
    return reconciled.length > 0 ? { reconciled } : {};
  }, { endedIsResult: true });
}

/**
 * Records the independent verification of PRs whose head no verification here spoke for: `pass` makes
 * each head verified with the new evidence alone, the former head's no longer counting; `fail` blocks
 * each at that head, which is not verified again until it moves. A head that moved since is refused.
 */
function recordVerification(run, { session, now, urls, heads, outcome, reason, evidence = [] }) {
  if (!['pass', 'fail'].includes(outcome)) throw new Refusal('malformed', '--outcome must be pass or fail');
  if (!reason) throw new Refusal('malformed', 'record-verification needs --reason');
  if (!urls?.length || urls.length !== (heads ?? []).length) throw new Refusal('malformed', 'give one --head after each --url');
  for (const head of heads) if (!FULL_SHA.test(head)) throw new Refusal('malformed', `--head ${head} is not a full commit SHA`);
  return asWriter(run, session, now, (record) => {
    const verified = urls.map((url, index) => {
      const member = record.members.find((candidate) => candidate.url === url);
      if (!member) throw new Refusal('malformed', `${url} is not a member of run ${record.number}`);
      if (!member.pendingVerification) throw new Refusal('malformed', `${url} owes no verification`, summary(record, now));
      if (heads[index] !== member.expected) {
        throw new Refusal('stale', `${url}: ${heads[index]} is not the head to verify, ${member.expected}: verify again at that head`, summary(record, now));
      }
      return member;
    });
    for (const member of verified) {
      if (outcome === 'pass') {
        Object.assign(member, { verified: member.expected, pendingVerification: null, evidence: [...evidence] });
        for (const rest of member.dependsOn) {
          const sibling = record.members.find((other) => other.url === rest.url);
          if (sibling?.expected) rest.revision = sibling.expected;
        }
        for (const other of record.members) {
          for (const rest of other.dependsOn) if (rest.url === member.url) rest.revision = member.expected;
        }
      } else {
        const failure = `verification of ${member.expected} failed: ${reason}`;
        member.pendingVerification.failed = { head: member.expected, reason: failure, evidence: [...evidence] };
        member.evidence = [...new Set([...member.evidence, ...evidence])];
        if (LIVE.has(member.status) && member.status !== 'repairing') {
          Object.assign(member, { status: 'blocked', reason: failure });
        }
      }
    }
    record.history.push({ at: iso(now), event: 'verification', outcome, reason, urls: [...urls], heads: [...heads], evidence: [...evidence] });
    record.quiet = null;
    settle(record, now, new Map());
  });
}

/**
 * The quiet period: every remaining member clean, at an unchanged head and with no new automated
 * feedback, for two continuous minutes. Only an observation taken after those two minutes verifies.
 */
function settle(record, now, seen) {
  const remaining = watching(record);
  if (repairWork(record)) {
    // A repair under way or due holds the set: its siblings verify with the repaired revision.
    record.quiet = null;
    return;
  }
  if (remaining.length === 0) {
    const blocked = record.members.some((member) => ['paused', 'blocked', 'unpublished'].includes(member.status));
    end(record, now, blocked ? 'stopped' : 'completed', blocked ? 'no PR is left to monitor' : 'every PR has merged or closed');
    return;
  }
  const rows = remaining.map((member) => seen.get(member.url));
  const eligible = rows.every((row) => row && row.verdict === 'clean');
  if (!eligible) {
    record.quiet = null;
    return;
  }
  const heads = Object.fromEntries(remaining.map((member) => [member.url, member.observed]));
  const feedback = Object.fromEntries(rows.map((row) => [row.url, row.bots]));
  const takenAt = Math.min(...rows.map((row) => (row.observedAt ? Date.parse(row.observedAt) : now)));
  const quiet = record.quiet;
  const changed = !quiet
    || remaining.some((member) => quiet.heads[member.url] !== heads[member.url])
    || remaining.some((member) => (feedback[member.url] ?? []).some((id) => !(quiet.feedback[member.url] ?? []).includes(id)));
  if (changed) {
    record.quiet = { since: iso(takenAt), heads, feedback };
    return;
  }
  if (takenAt - Date.parse(quiet.since) >= QUIET_MS) {
    for (const member of remaining) {
      member.status = 'verified';
      member.reason = `clean from ${quiet.since} to ${iso(takenAt)}`;
    }
    record.history.push({ at: iso(now), event: 'verified', urls: remaining.map((member) => member.url) });
    const unfinished = record.members.some((member) => ['paused', 'blocked', 'unpublished'].includes(member.status));
    end(record, now, unfinished ? 'stopped' : 'completed', unfinished ? 'the remaining PRs are verified; others need attention' : 'every remaining PR is verified');
  }
}

// ---------------------------------------------------------------------------------------------------------
// The handoff
// ---------------------------------------------------------------------------------------------------------

const retry = (url) => `/repair-pr ${url}`;

/** The outcome of one member and, unless it is final or verified, its blocker, remedy and command. */
function memberReport(record, member) {
  const attempts = record.cycles.entries.filter((entry) => entry.urls.length === 0 || entry.urls.includes(member.url));
  const capped = record.cycles.used >= record.cycles.limit;
  const writes = record.intendedWrites
    .filter((write) => write.url === member.url)
    .map(({ cycle, kind, from, to, state, reason }) => ({ cycle, kind: kind ?? 'push', from, to: to ?? null, state, reason: reason ?? null }));
  const risks = [];
  const unsettled = unsettledWrite(record, member.url);
  const own = ownRepair(member, unsettled);
  if (own) {
    const where = own.checkout ? `, in ${own.checkout}` : '';
    risks.push(own.head === unsettled?.to
      ? `repair commit ${own.head} of cycle ${own.cycle} is local${where}, and whether its push landed is not recorded`
      : `repair commit ${own.head} of cycle ${own.cycle} is kept local, unpushed${where}`);
  }
  if (member.preserved) {
    const { head, cycle, checkout, unsettled } = member.preserved;
    const ref = member.branch ? ` (at ${preservedRef(member.branch, head)} once the checkout is aligned)` : '';
    const where = checkout ? `, in ${checkout}` : '';
    risks.push(unsettled
      ? `repair commit ${head} of cycle ${cycle} was pushed with no known outcome before ${member.adopted?.to ?? 'the new head'} was taken up: unless ${member.adopted?.to ?? 'that head'} holds it, it is set aside, not replayed${where}${ref}`
      : `repair commit ${head} of an earlier cycle is set aside, not replayed${where}${ref}: the new head is repaired only where it still fails`);
  }
  if (member.adopted) risks.push(`head ${member.adopted.to} was taken up on request in place of ${member.adopted.from}; the evidence of the former head no longer counts`);
  if (member.refresh) {
    risks.push(`the description is not refreshed for ${member.refresh.head}${member.refresh.failed ? `: ${member.refresh.failed}` : ` (${member.refresh.reason})`}`);
  }
  for (const write of writes) {
    if (write.kind === 'refresh') continue;
    if (write.state === 'in-flight') {
      // Cleared and never recorded: the push may or may not have landed.
      if (['merged', 'closed', 'paused'].includes(member.status)) risks.push(`cycle ${write.cycle}: its write was cleared and in flight when the PR was ${member.status}, and no outcome was recorded: reconcile with the host (read the branch head) before anything else`);
    } else if (write.state === 'intended') {
      if (['merged', 'closed', 'paused'].includes(member.status)) risks.push(`cycle ${write.cycle}: its write was not started when the PR was ${member.status}; nothing was written`);
    } else if (write.state === 'uncertain') {
      risks.push(`cycle ${write.cycle}: the outcome of its write is uncertain${write.reason ? ` (${write.reason})` : ''}: reconcile with the host before anything else`);
    } else if (write.state === 'pushed' && ['merged', 'closed'].includes(member.status) && record.history.findLast((event) => event.url === member.url && ['merged', 'closed'].includes(event.event))?.at < record.history.findLast((event) => event.event === 'write' && event.url === member.url)?.at) {
      risks.push(`cycle ${write.cycle}: ${write.to} was pushed after the PR was observed ${member.status}`);
    } else if (write.state === 'pushed' && write.reason) {
      risks.push(`cycle ${write.cycle}: pushed ${write.to}, but ${write.reason}`);
    }
  }
  if (member.status === 'merged' && member.verified) risks.push('merged before a quiet period verified it');
  if (member.observed && member.verified && !member.pendingVerification && member.observed !== member.verified && member.status !== 'paused') {
    risks.push(`head ${member.observed} is not the verified ${member.verified}`);
  }
  const base = {
    url: member.url,
    repo: member.repo,
    checkout: member.checkout,
    branch: member.branch,
    observedHead: member.observed,
    expectedHead: member.expected,
    verifiedHead: member.verified,
    reviewStatus: member.draft == null ? 'unknown' : member.draft ? 'draft' : 'ready for review',
    lastVerdict: member.verdict,
    adopted: member.adopted ?? null,
    preserved: member.preserved ?? null,
    pendingVerification: member.pendingVerification ?? null,
    attempts: attempts.map(({ cycle, at, reason, outcome, result }) => {
      // Each PR reports its own write: a cycle that pushed a sibling but not this PR did not push it, and
      // one that kept a sibling local still pushed this PR when its own push landed.
      const pushedHere = writes.some((write) => write.cycle === cycle && write.state === 'pushed');
      const own = outcome === 'pushed' && !pushedHere ? 'not pushed' : outcome && outcome !== 'pushed' && pushedHere ? 'pushed' : outcome;
      return { cycle, at, reason, outcome: own ?? 'active', result: result ?? null };
    }),
    writes,
    risks,
    evidence: [...new Set([...member.evidence, ...member.links])],
  };
  const why = member.reason ? `: ${member.reason}` : '';
  const capNote = capped ? `${record.cycles.used} of ${record.cycles.limit} repair cycles are used` : null;
  const join = (...parts) => parts.filter(Boolean).join('; ');
  const findings = member.findings.map(({ id, correction, evidence }) => ({ id, correction, ...(evidence ? { evidence } : {}) }));
  const fixes = findings.map(({ id, correction }) => `${id}: ${correction}`).join('; ');
  switch (member.status) {
    case 'verified':
      return { ...base, outcome: 'verified', next: { final: null, blocker: null, remedy: null, command: null } };
    case 'merged':
      return { ...base, outcome: 'merged', next: { final: member.reason, blocker: null, remedy: null, command: null } };
    case 'closed':
      return { ...base, outcome: 'closed', next: { final: member.reason, blocker: null, remedy: null, command: null } };
    case 'paused':
      return {
        ...base,
        outcome: 'paused',
        next: {
          final: null,
          blocker: member.reason,
          remedy: 'review the commits since the expected head; the command takes up the new head, keeps the contributor\'s commits, sets any local repair aside without replaying it and verifies the new head again',
          command: retry(member.url),
        },
      };
    case 'blocked': {
      const needText = (reason, need, fallback) => (need ? `${reason ?? fallback}: needs ${need}` : reason);
      const declined = declinedAt(member);
      const failedVerification = member.pendingVerification?.failed?.head === member.expected ? member.pendingVerification.failed : null;
      const unavailable = member.unavailable?.head === member.expected
        ? member.unavailable
        : (member.need ? { reason: member.reason, need: member.need, restore: member.restore } : null);
      const blockers = [];
      const remedies = [];
      let coversNewAttempt = false;
      const addRemedy = (text) => {
        if (text && !remedies.includes(text)) remedies.push(text);
      };
      if (declined) {
        blockers.push(needText(declined.reason, declined.need, 'repair declined'));
        if (declined.restore) {
          addRemedy(declined.restore);
        } else {
          addRemedy('a person settles what the blocker names (a cause outside the change, an ambiguous conflict or a repository rule), then authorize another bounded attempt');
          coversNewAttempt = true;
        }
      }
      if (failedVerification) {
        blockers.push(failedVerification.reason);
        addRemedy('fix what the verification names on the head branch and push, or have a person settle it, then run the command: it takes up and verifies the new head');
      }
      if (unavailable) {
        blockers.push(
          unavailable.need
            ? needText(unavailable.reason, unavailable.need, 'the PR cannot be read')
            : (unavailable.reason ? `unavailable: ${unavailable.reason}` : 'the PR cannot be read'),
        );
        addRemedy(unavailable.restore ?? 'restore host access, then run the command again');
      }
      if (capNote) {
        blockers.push(capNote);
        if (!coversNewAttempt) addRemedy('authorize another bounded attempt');
      }
      if (blockers.length === 0 || (blockers.length === 1 && capNote)) {
        const verdictNote = member.verdict ? `${member.verdict === 'repair' ? 'repair needed' : member.verdict}${why}` : member.reason;
        if (verdictNote) blockers.push(verdictNote);
        if (remedies.length === 0) addRemedy('make each correction listed on the head branch and push');
      }
      if (fixes) blockers.push(fixes);
      return {
        ...base,
        outcome: 'blocked',
        next: {
          final: null,
          blocker: join(...blockers),
          remedy: join(...remedies),
          command: retry(member.url),
          findings,
        },
      };
    }
    case 'unpublished':
      return {
        ...base,
        outcome: 'unpublished',
        next: {
          final: null,
          blocker: member.reason,
          remedy: 'clear the reason publication stopped, then resume the implementation: it publishes the rest without repeating verified work',
          command: record.input ? `/implement-issue ${record.input}` : '/implement-issue <original input>',
        },
      };
    case 'repairing':
      return {
        ...base,
        outcome: 'unverified',
        next: {
          final: null,
          blocker: `repair cycle ${record.cycles.active} did not finish before ${record.ended?.reason ?? 'the handoff'}`,
          remedy: 'check the PR on the host, then run the command: it assesses the PR at its live head; a local repair commit, when one was recorded, is named under risks',
          command: retry(member.url),
        },
      };
    default: {
      if (member.pendingVerification) {
        return {
          ...base,
          outcome: 'unverified',
          next: {
            final: null,
            blocker: join(capNote, `head ${member.expected} is not verified yet: ${member.pendingVerification.reason}`),
            remedy: 'once what it waits for is settled, run the command: it verifies the live head independently before it claims success',
            command: retry(member.url),
          },
        };
      }
      const stoppedBy = record.ended?.status === 'expired' ? `the deadline ${record.deadline} passed before a quiet period verified it` : `monitoring stopped before a quiet period verified it`;
      return {
        ...base,
        outcome: 'unverified',
        next: {
          final: null,
          blocker: join(capNote, `${stoppedBy} (last verdict ${member.verdict ?? 'none'}${why})`),
          remedy: 'once what it waits for has finished or been fixed, authorize another bounded attempt',
          command: retry(member.url),
        },
      };
    }
  }
}

/** The combined result: success only when nothing is blocked, paused, unverified or closed unmerged. */
function combined(members) {
  const reasons = members
    .filter((member) => !['verified', 'merged'].includes(member.outcome))
    .map((member) => `${member.url ?? member.repo}: ${member.outcome}${member.next.final ? ` (${member.next.final})` : member.next.blocker ? ` (${member.next.blocker})` : ''}`);
  if (members.every((member) => ['merged', 'closed'].includes(member.outcome))) return { result: 'final', reasons };
  if (reasons.length === 0) return { result: 'success', reasons };
  return { result: 'incomplete', reasons };
}

function report(record, now, extra) {
  const members = record.members.map((member) => memberReport(record, member));
  return { ...summary(record, now, extra), unfinished: record.unfinished, combined: combined(members), members };
}

/**
 * The handoff: the writer ends the run (anything still watched stays unverified) and releases it; any
 * other session only reads where the run stands.
 */
function handoff(run, { session, now }) {
  return locked(run, () => {
    const record = latest(run);
    if (!record) throw new Refusal('missing', 'no monitoring run has started here');
    expireIfDue(record, now);
    const writer = liveWriter(record, now);
    if (!writer || writer.session !== session) return report(record, now, { role: 'observer', session });
    if (!record.ended) end(record, now, 'stopped', 'handed off before monitoring finished');
    record.writer = null;
    writeRecord(run, record);
    return report(record, now, { role: 'writer', session });
  });
}

function status(run, { session, now }) {
  const record = latest(run);
  if (!record) throw new Refusal('missing', 'no monitoring run has started here');
  const writer = liveWriter(record, now);
  const role = writer && writer.session === session ? 'writer' : 'observer';
  const shown = structuredClone(record);
  expireIfDue(shown, now);
  return summary(shown, now, { role, session });
}

// ---------------------------------------------------------------------------------------------------------
// Publication and the run folder
// ---------------------------------------------------------------------------------------------------------

/** Records a URL as soon as publication yields it; the first one fixes the publication time. */
function published(run, { now, urls }) {
  if (!urls?.length) throw new Refusal('malformed', 'published needs --url');
  return locked(run, () => {
    const path = join(folderOf(run), 'published.json');
    let record = { publishedAt: iso(now), urls: [] };
    if (existsSync(path)) {
      try {
        record = JSON.parse(readFileSync(path, 'utf8'));
      } catch (error) {
        throw new Refusal('untrusted', `published.json cannot be read: ${error.message}`);
      }
      parseTime(record.publishedAt, 'publishedAt');
    }
    for (const url of urls) if (!record.urls.includes(url)) record.urls.push(url);
    writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`);
    return { status: 'recorded', ...record };
  });
}

/**
 * The branch-scoped run folder of `branch` in the repository at `cwd`: `<git-dir>/katana/<branch>/` of
 * the worktree checked out on it, the folder implement-issue keeps its rounds in, or the common git
 * dir's when no worktree is on it.
 */
function locate({ branch, cwd }) {
  const list = git(cwd, ['worktree', 'list', '--porcelain']);
  if (list === null) throw new Refusal('missing', `${cwd} is not inside a git repository`);
  const worktree = list.split(/\n\n+/).map((block) => ({
    path: /^worktree (.+)$/m.exec(block)?.[1],
    branch: /^branch refs\/heads\/(.+)$/m.exec(block)?.[1],
  })).find((entry) => entry.branch === branch);
  const gitDir = worktree
    ? git(worktree.path, ['rev-parse', '--path-format=absolute', '--git-dir'])
    : git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  return { run: join(gitDir, 'katana', branch), worktree: worktree?.path ?? null };
}

/**
 * The run folder that holds a branch's monitoring run. A linked set's run lives in the folder the
 * handoff came from, such as a factory home's; each member's own folder carries a pointer to it.
 */
function folder({ branch, cwd }) {
  if (!branch) throw new Refusal('malformed', 'folder needs --branch');
  const own = locate({ branch, cwd });
  const run = resolveRun(own.run);
  return { status: 'found', run, worktree: own.worktree, pointer: run !== own.run };
}

/** The folder a pointer in `run` names, when that folder holds runs; otherwise `run` itself. */
export function resolveRun(run) {
  const path = join(folderOf(run), 'pointer.json');
  if (!existsSync(path)) return run;
  try {
    const { home } = JSON.parse(readFileSync(path, 'utf8'));
    if (home && home !== run && runNumbers(home).length > 0) return home;
  } catch {
    // an unreadable pointer leaves the folder to itself
  }
  return run;
}

/**
 * Points every member's own branch run folder (its worktree's and its repository's common one) at the
 * folder that holds the run, so an explicit request from any member's checkout finds the same run.
 */
function pointMembers(run, record) {
  for (const member of record.members) {
    if (!member.checkout || !member.branch || !existsSync(member.checkout)) continue;
    const places = new Set();
    try {
      places.add(locate({ branch: member.branch, cwd: member.checkout }).run);
    } catch {
      continue;
    }
    const common = git(member.checkout, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    if (common) places.add(join(common, 'katana', member.branch));
    for (const place of places) {
      if (place === run) continue;
      mkdirSync(folderOf(place), { recursive: true });
      const pointer = { home: run, identity: record.identity, urls: record.members.map((each) => each.url).filter(Boolean) };
      writeFileSync(join(folderOf(place), 'pointer.json'), `${JSON.stringify(pointer, null, 2)}\n`);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------------------

async function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      now: { type: 'string' }, session: { type: 'string' }, origin: { type: 'string' }, url: { type: 'string', multiple: true },
      reason: { type: 'string' }, need: { type: 'string' }, restore: { type: 'string' }, unverifiable: { type: 'boolean' }, branch: { type: 'string' }, cwd: { type: 'string' }, outcome: { type: 'string' },
      evidence: { type: 'string', multiple: true }, head: { type: 'string', multiple: true },
    },
  });
  const [command, given] = positionals;
  const run = given ? resolveRun(given) : given;
  const now = options.now ? parseTime(options.now, '--now') : Date.now();
  const session = options.session ?? randomUUID();
  const readInput = async () => {
    const raw = (await text(process.stdin)).trim();
    try {
      return JSON.parse(raw || 'null');
    } catch (error) {
      throw new Refusal('malformed', `stdin is not JSON: ${error.message}`);
    }
  };
  if (command === 'folder') return folder({ branch: options.branch, cwd: options.cwd ?? process.cwd() });
  if (!run) throw new Error(USAGE);
  if (command === 'published') return published(run, { now, urls: options.url });
  if (command === 'start') return start(run, { origin: options.origin, session, now }, (await readInput()) ?? {});
  if (command === 'observe') return observe(run, { session, now }, await readInput());
  if (command === 'beat') return asWriter(run, session, now, () => {});
  if (command === 'reserve-cycle') return reserveCycle(run, { session, now, reason: options.reason, urls: options.url });
  if (command === 'check-write') return checkWrite(run, { session, now, url: options.url?.[0], head: options.head?.[0] });
  if (command === 'record-write') return recordWrite(run, { session, now, url: options.url?.[0], outcome: options.outcome, head: options.head?.[0], reason: options.reason });
  if (command === 'record-verification') {
    return recordVerification(run, { session, now, urls: options.url, heads: options.head, outcome: options.outcome, reason: options.reason, evidence: options.evidence });
  }
  if (command === 'close-cycle') return closeCycle(run, { session, now, outcome: options.outcome, reason: options.reason, evidence: options.evidence });
  if (command === 'decline') return decline(run, { session, now, url: options.url?.[0], reason: options.reason, need: options.need, restore: options.restore, unverifiable: options.unverifiable });
  if (command === 'status') return status(run, { session: options.session, now });
  if (command === 'handoff') return handoff(run, { session: options.session, now });
  throw new Error(USAGE);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(await main(), null, 2));
  } catch (error) {
    if (error instanceof Refusal) {
      console.log(JSON.stringify(error.result, null, 2));
      process.exitCode = 1;
    } else {
      console.error(error.message);
      process.exitCode = 2;
    }
  }
}
