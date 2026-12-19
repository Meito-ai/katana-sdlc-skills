#!/usr/bin/env node

// The bookkeeping half of the address-findings skill: writes the implementer's two columns (Status and
// Reason) into a review ledger and refuses anything else. It never changes a verdict or a round, never
// touches a finding that is not open, and fails unless every open finding was given an outcome. The
// fixes themselves are made by the agent that runs the skill; nothing here edits code.
//
// The ledger format is review-change's (`<!-- katana:review-ledger:v1 -->`, one block per finding).

import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const LEDGER_MARKER = '<!-- katana:review-ledger:v1 -->';
export const OUTCOMES = ['fixed', 'answered', 'escalated'];
export const ATTEMPT_LIMIT = 3;
// The ledger's own outcome line, which review-change computes and a stage routes on. This skill ships
// without review-change, so the rule is repeated here; test/address-findings keeps the two equal.
export const LEDGER_OUTCOMES = ['accepted', 'revision needed', 'decision needed'];
const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'not', 'are', 'was', 'has', 'have',
  'on', 'in', 'of', 'to', 'by', 'as', 'at', 'is', 'be', 'or', 'an', 'a', 'it', 'its', 'no',
]);

const LABELS = [
  ['axis', 'Axis'],
  ['severity', 'Severity'],
  ['decisionNeeded', 'Decision needed'],
  ['repo', 'Repo'],
  ['revision', 'Revision'],
  ['location', 'Location'],
  ['summary', 'Summary'],
  ['evidence', 'Evidence'],
  ['status', 'Status'],
  ['reason', 'Reason'],
  ['verdict', 'Verdict'],
  ['round', 'Round'],
];

// A ledger across repos names the owning repo and the revision it was reviewed at on every finding; a
// single-repo ledger has neither line, and none is added.
const QUALIFIERS = ['Repo', 'Revision'];

const oneLine = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

/** The ledger as a preamble and its blocks, each block a map from label to the text after it. */
export function parseBlocks(markdown) {
  const lines = markdown.split(/\r?\n/);
  if (!lines.some((line) => line.trim() === LEDGER_MARKER)) throw new Error('not a review ledger: marker missing');

  const blocks = [];
  for (const line of lines) {
    if (/^## /.test(line)) blocks.push({ id: line.slice(3).trim(), fields: new Map() });
    else if (blocks.length > 0 && line.trim() !== '') {
      const field = /^- ([^:]+):(.*)$/.exec(line);
      if (!field) throw new Error(`${blocks.at(-1).id}: "${line.trim()}" is not a field`);
      blocks.at(-1).fields.set(field[1].trim(), field[2].trim());
    }
  }

  const seen = new Set();
  for (const block of blocks) {
    if (block.id === '') throw new Error('a block has no ID');
    if (seen.has(block.id)) throw new Error(`${block.id}: appears twice`);
    seen.add(block.id);
    for (const [, label] of LABELS) {
      if (label !== 'Reason' && !QUALIFIERS.includes(label) && !block.fields.has(label)) throw new Error(`${block.id}: missing ${label}`);
    }
    const unknown = [...block.fields.keys()].find((label) => !LABELS.some(([, known]) => known === label));
    if (unknown !== undefined) throw new Error(`${block.id}: unknown field ${unknown}`);
  }
  const named = blocks.filter((block) => block.fields.has('Repo'));
  const bare = named.length > 0 && blocks.find((block) => !block.fields.has('Repo') || !block.fields.has('Revision'));
  if (bare) throw new Error(`${bare.id}: Repo must be named on every finding of a ledger across repos, with its Revision`);
  assertOutcome(lines, blocks);
  return blocks;
}

/** `decision needed` when an open finding needs a decision, else `revision needed` when an open Important one remains, else `accepted`. */
export function outcomeOf(blocks) {
  const open = blocks.filter((block) => block.fields.get('Verdict') === 'open');
  if (open.some((block) => block.fields.get('Decision needed') === 'yes')) return 'decision needed';
  if (open.some((block) => block.fields.get('Severity') === 'Important')) return 'revision needed';
  return 'accepted';
}

/** Throws unless the ledger's outcome line, when it has one, agrees with its findings. */
function assertOutcome(lines, blocks) {
  const firstBlock = lines.findIndex((line) => /^## /.test(line));
  const preamble = firstBlock === -1 ? lines : lines.slice(0, firstBlock);
  const found = preamble.filter((line) => /^Outcome:/.test(line)).map((line) => line.slice('Outcome:'.length).trim());
  if (found.length > 1) throw new Error('Outcome appears twice');
  if (found.length === 0) return;
  if (!LEDGER_OUTCOMES.includes(found[0])) throw new Error(`Outcome must be one of ${LEDGER_OUTCOMES.join(', ')}`);
  const computed = outcomeOf(blocks);
  if (found[0] !== computed) throw new Error(`Outcome: ${found[0]} does not match the findings, which give ${computed}`);
}

function renderBlocks(blocks) {
  const rendered = blocks.map((block) =>
    [
      `## ${block.id}`,
      ...LABELS.filter(([, label]) => !QUALIFIERS.includes(label) || block.fields.has(label)).map(
        ([, label]) => `- ${label}: ${block.fields.get(label) ?? ''}`.trimEnd(),
      ),
    ].join('\n'),
  );
  return ['# Review ledger', LEDGER_MARKER, `Outcome: ${outcomeOf(blocks)}`, ...rendered].join('\n\n') + '\n';
}

const spansRepos = (blocks) => blocks.some((block) => block.fields.has('Repo'));

/** The findings `repo` owns, or every finding of a single-repo ledger. Throws when a ledger across repos gets no repo. */
function owned(blocks, repo) {
  if (!spansRepos(blocks)) {
    if (repo) throw new Error(`the ledger names no repo, so it is addressed without --repo ${repo}`);
    return blocks;
  }
  if (!repo) throw new Error('ledger spans repos: name the repo to address with --repo');
  return blocks.filter((block) => block.fields.get('Repo') === repo);
}

/**
 * Whether `checkout` holds the revision every open finding `repo` owns was reviewed at: its HEAD is
 * that revision or a descendant of it. A fix made from older code would answer a finding the review
 * never saw.
 */
export function checkRevisions(markdown, repo, checkout) {
  const problems = [];
  for (const block of owned(parseBlocks(markdown), repo)) {
    if (block.fields.get('Verdict') !== 'open') continue;
    const revision = block.fields.get('Revision');
    try {
      execFileSync('git', ['-C', checkout, 'merge-base', '--is-ancestor', revision, 'HEAD'], { stdio: 'ignore' });
    } catch {
      problems.push(`${block.id}: ${checkout} is not at or after ${revision}, the revision it was reviewed at`);
    }
  }
  return { ok: problems.length === 0, problems };
}

/** Candidate fix commits from this cycle only. The caller checks that they still fix HEAD. */
function committedProgress(markdown, repo, checkout, start) {
  const ids = new Set(owned(parseBlocks(markdown), repo)
    .filter((block) => block.fields.get('Verdict') === 'open').map((block) => block.id));
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(start)) throw new Error('--start needs a full commit SHA');
  try {
    execFileSync('git', ['-C', checkout, 'merge-base', '--is-ancestor', start, 'HEAD'], { stdio: 'ignore' });
  } catch {
    throw new Error('cycle start is not in checkout history');
  }
  const output = execFileSync('git', ['-C', checkout, 'log', '--first-parent', '-z',
    '--format=%H%x00%(trailers:key=Finding,valueonly,separator=%x2c)', `${start}..HEAD`], { encoding: 'utf8' });
  const fields = output.split('\0');
  const commits = new Map();
  for (let i = 0; i + 1 < fields.length; i += 2) {
    for (const id of fields[i + 1].split(',').map((value) => value.trim())) {
      if (ids.has(id) && !commits.has(id)) commits.set(id, fields[i]);
    }
  }
  return Object.fromEntries(commits);
}

/**
 * The ledger with each update written into its finding's Status and Reason. `updates` is a list of
 * `{ id, status, reason }`. Throws, naming the finding, unless every open finding got exactly one valid
 * update and no update names a finding that is not open. On a ledger across repos, `repo` names the
 * repo this run addresses: only its open findings need an update, and an update for another repo's
 * finding is refused. With `only`, just those findings need and may take an update: the caller returns
 * them to review without addressing the rest.
 */
export function addressLedger(markdown, updates, settled = [], repo = null, only = null) {
  const blocks = parseBlocks(markdown);
  const mine = owned(blocks, repo);
  const byId = new Map(blocks.map((block) => [block.id, block]));
  for (const id of settled) {
    const block = byId.get(id);
    if (block && !mine.includes(block)) throw new Error(`${id}: settled for ${block.fields.get('Repo')}, not ${repo}`);
  }
  const given = new Set();
  for (const id of only ?? []) {
    if (!mine.some((block) => block.id === id && block.fields.get('Verdict') === 'open')) throw new Error(`${id}: --only names no open finding${repo ? ` of ${repo}` : ''}`);
  }

  for (const update of updates) {
    const block = byId.get(update.id);
    if (!block) throw new Error(`${update.id}: not in the ledger`);
    if (given.has(update.id)) throw new Error(`${update.id}: given two outcomes`);
    given.add(update.id);
    if (!mine.includes(block)) throw new Error(`${update.id}: belongs to ${block.fields.get('Repo')}, not ${repo}`);
    if (only && !only.includes(update.id)) throw new Error(`${update.id}: is not one of --only ${only.join(',')}`);
    if (block.fields.get('Verdict') !== 'open') throw new Error(`${update.id}: is not open, and only the reviewer closes a finding`);
    if (!OUTCOMES.includes(update.status)) throw new Error(`${update.id}: Status must be one of ${OUTCOMES.join(', ')}`);
    const reason = oneLine(update.reason);
    if (reason === '') throw new Error(`${update.id}: Reason must not be empty`);
    if (block.fields.get('Decision needed') === 'yes' && update.status !== 'escalated' && !settled.includes(update.id) && !decidedBy(reason, update.id)) {
      throw new Error(`${update.id}: is decision-needed, so its Status must be escalated unless decisions settle it or its Reason records an (implementer) decision`);
    }
    if (update.status === 'fixed' && !/^[0-9a-f]{7,40}\b/i.test(reason)) {
      throw new Error(`${update.id}: a fixed finding's Reason must start with the fix commit`);
    }
    block.fields.set('Status', update.status);
    block.fields.set('Reason', reason);
  }

  const missing = mine.filter((block) => block.fields.get('Verdict') === 'open' && !given.has(block.id)
    && (!only || only.includes(block.id)));
  if (missing.length > 0) throw new Error(`${missing[0].id}: is open and was given no outcome`);
  return renderBlocks(blocks);
}

/** Whether `reason` records the implementer's own decision on finding `id`: `<id>: <question> -> <choice> (implementer)`. */
function decidedBy(reason, id) {
  return new RegExp(`\\b${id}: \\S.*? -> \\S.*? \\(implementer\\)`).test(reason);
}

/** Throws unless `after` differs from `before` only in the Status and Reason of open findings. */
export function assertVerdictsUnchanged(before, after) {
  const was = parseBlocks(before);
  const now = parseBlocks(after);
  if (was.map((b) => b.id).join() !== now.map((b) => b.id).join()) throw new Error('the findings changed');
  was.forEach((block, i) => {
    for (const [, label] of LABELS) {
      if (label === 'Status' || label === 'Reason') continue;
      if (block.fields.get(label) !== now[i].fields.get(label)) throw new Error(`${block.id}: ${label} changed`);
    }
  });
}

const normalizeClass = (value) => String(value ?? '').toLowerCase().replace(/[^a-z0-9._-]+/g, ' ').trim();
const stemToken = (token) => {
  const cleaned = token.replace(/^[._-]+|[._-]+$/g, '');
  return cleaned.length >= 5 && cleaned.endsWith('s') && !cleaned.endsWith('ss') ? cleaned.slice(0, -1) : cleaned;
};
const classTokens = (value) => normalizeClass(value)
  .split(/\s+/)
  .map(stemToken)
  .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
const extractFindingIds = (raw) => [...String(raw ?? '').matchAll(/\b(F\d+)\b/g)].map((m) => m[1]);

function parseAttemptHistory(markdown) {
  const lines = markdown.replaceAll('\r\n', '\n').split('\n');
  const attempts = [];
  const recurrences = [];
  const scopeConflictClasses = new Set();
  const scopeConflictIds = new Set();

  let section = null;
  let reassessCycle = null;
  let reassessFields = null;
  let currentAttempt = null;
  let currentRecurrence = null;

  const flushReassessHeader = () => {
    if (reassessFields && (reassessFields.get('Status') ?? '').toLowerCase() === 'scope-conflict') {
      const cls = reassessFields.get('Class');
      if (cls) scopeConflictClasses.add(normalizeClass(cls));
      for (const id of [...extractFindingIds(reassessFields.get('Prior')), ...extractFindingIds(reassessFields.get('Current'))]) {
        scopeConflictIds.add(id);
      }
    }
    reassessFields = null;
  };

  for (const line of lines) {
    if (line.startsWith('## ')) {
      flushReassessHeader();
      currentAttempt = null;
      currentRecurrence = null;
      const heading = line.slice(3).trim();
      if (heading === 'Attempts') {
        section = 'attempts';
        reassessCycle = null;
      } else {
        const rm = /^Reassessment cycle (\d+)$/.exec(heading);
        if (rm) {
          section = 'reassessment';
          reassessCycle = Number(rm[1]);
          reassessFields = new Map();
        } else {
          section = null;
          reassessCycle = null;
        }
      }
      continue;
    }

    if (section === 'attempts') {
      if (line.startsWith('### ')) {
        const h3 = /^### Cycle (\d+)\s*[·|-]\s*Attempt (\d+)\s*[·|-]\s*(.+)$/.exec(line.trim());
        if (!h3) {
          throw new Error(`malformed attempt heading: "${line.trim()}" (expected "### Cycle <1..3> · Attempt <1..3> · <Class>")`);
        }
        const cycle = Number(h3[1]);
        const attempt = Number(h3[2]);
        const className = h3[3].trim();
        if (cycle < 1 || cycle > 3) throw new Error(`Cycle ${cycle} Attempt ${attempt}: cycle must be 1..3`);
        if (attempt < 1 || attempt > ATTEMPT_LIMIT) {
          throw new Error(`Cycle ${cycle} Attempt ${attempt} (${className}): attempt exceeds 1..${ATTEMPT_LIMIT} cap`);
        }
        currentAttempt = { cycle, attempt, className, normClass: normalizeClass(className), fields: new Map() };
        attempts.push(currentAttempt);
      } else if (currentAttempt) {
        const f = /^- ([^:]+):(.*)$/.exec(line);
        if (f) currentAttempt.fields.set(f[1].trim(), f[2].trim());
      }
    } else if (section === 'reassessment') {
      if (line.startsWith('### ')) {
        flushReassessHeader();
        const h3 = /^### Recurrence\s*[·|-]\s*(.+)$/.exec(line.trim());
        if (h3) {
          currentRecurrence = {
            cycle: reassessCycle,
            className: h3[1].trim(),
            normClass: normalizeClass(h3[1].trim()),
            fields: new Map(),
          };
          recurrences.push(currentRecurrence);
        } else {
          currentRecurrence = null;
        }
      } else {
        const f = /^- ([^:]+):(.*)$/.exec(line);
        if (f) {
          if (currentRecurrence) currentRecurrence.fields.set(f[1].trim(), f[2].trim());
          else if (reassessFields) reassessFields.set(f[1].trim(), f[2].trim());
        }
      }
    }
  }
  flushReassessHeader();

  const seen = new Set();
  // `expansion`: the only viable fix needs work beyond approved scope, so the caller pauses for the engineer.
  const validResults = new Set(['passed', 'failed', 'escalated', 'scope-conflict', 'expansion']);
  for (const a of attempts) {
    const key = `${a.cycle}|${a.normClass}|${a.attempt}`;
    if (seen.has(key)) throw new Error(`Cycle ${a.cycle} Attempt ${a.attempt} (${a.className}): duplicate attempt record`);
    seen.add(key);
    a.ids = extractFindingIds(a.fields.get('IDs'));
    a.owners = (a.fields.get('Owners') ?? 'single').split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
    a.approach = a.fields.get('Approach') ?? '';
    a.result = (a.fields.get('Result') ?? '').toLowerCase();
    a.check = a.fields.get('Check') ?? '';
    a.commit = a.fields.get('Commit') ?? 'none';
    a.evidence = a.fields.get('Evidence') ?? '';
    if (a.ids.length === 0) throw new Error(`Cycle ${a.cycle} Attempt ${a.attempt} (${a.className}): missing IDs`);
    if (!a.approach) throw new Error(`Cycle ${a.cycle} Attempt ${a.attempt} (${a.className}): missing Approach`);
    if (!validResults.has(a.result)) {
      throw new Error(`Cycle ${a.cycle} Attempt ${a.attempt} (${a.className}): invalid Result "${a.result}"`);
    }
    if (a.result === 'scope-conflict') {
      scopeConflictClasses.add(a.normClass);
      for (const id of a.ids) scopeConflictIds.add(id);
    }
  }
  for (const r of recurrences) {
    r.priorIds = extractFindingIds(r.fields.get('Prior'));
    r.currentIds = extractFindingIds(r.fields.get('Current'));
  }

  return { attempts, recurrences, scopeConflictClasses, scopeConflictIds };
}

/**
 * Recovers per-class and per-finding remaining attempts in `cycle` from `history` and `ledger`,
 * including across replacement IDs and multiple repos sharing one work-item budget.
 */
export function attemptBudget(ledgerMarkdown, historyMarkdown, cycle, repo = null) {
  if (!Number.isInteger(cycle) || cycle < 1 || cycle > 3) {
    throw new Error(`--cycle must be 1, 2, or 3 (got ${cycle})`);
  }
  const blocks = parseBlocks(ledgerMarkdown);
  const openMine = owned(blocks, repo).filter((b) => b.fields.get('Verdict') === 'open');
  const { attempts, recurrences, scopeConflictClasses, scopeConflictIds } = parseAttemptHistory(historyMarkdown);

  // Build known classes map: normClass -> display name (include scope-conflict classes too)
  const knownClasses = new Map();
  for (const a of attempts) if (!knownClasses.has(a.normClass)) knownClasses.set(a.normClass, a.className);
  for (const r of recurrences) if (!knownClasses.has(r.normClass)) knownClasses.set(r.normClass, r.className);
  for (const sc of scopeConflictClasses) if (!knownClasses.has(sc)) knownClasses.set(sc, sc);

  /** Expands an ID transitively across all recurrence links (e.g. F1 -> F2 -> F3). */
  const transitiveRecurrence = (seedId) => {
    const linkedIds = new Set([seedId]);
    const linkedClasses = new Set();
    let canonical = null;
    let changed = true;
    while (changed) {
      changed = false;
      for (const r of recurrences) {
        const allIds = [...r.priorIds, ...r.currentIds];
        const touches = allIds.some((id) => linkedIds.has(id)) || linkedClasses.has(r.normClass);
        if (!touches) continue;
        if (!canonical) canonical = r;
        if (!linkedClasses.has(r.normClass)) {
          linkedClasses.add(r.normClass);
          changed = true;
        }
        for (const id of allIds) {
          if (!linkedIds.has(id)) {
            linkedIds.add(id);
            changed = true;
          }
        }
      }
    }
    return canonical ? { canonical, linkedIds, linkedClasses } : null;
  };

  const matchFindingClass = (block) => {
    const id = block.id;
    // 1. Transitive reassessment mapping (handles multi-hop replacement chains and cross-repo links)
    const chain = transitiveRecurrence(id);
    if (chain) {
      const normClass = chain.canonical.normClass;
      return {
        normClass,
        className: knownClasses.get(normClass) ?? chain.canonical.className,
        linkedIds: chain.linkedIds,
        linkedClasses: chain.linkedClasses,
      };
    }

    // 2. Direct ID match in attempts
    const direct = attempts.find((a) => a.ids.includes(id));
    if (direct) {
      return {
        normClass: direct.normClass,
        className: knownClasses.get(direct.normClass) ?? direct.className,
        linkedIds: new Set([id]),
        linkedClasses: new Set([direct.normClass]),
      };
    }

    // 3. Normalized rule/cause token overlap (handles replacement IDs without reassessment)
    const text = normalizeClass(`${block.fields.get('Evidence') ?? ''} ${block.fields.get('Summary') ?? ''}`);
    const fTokens = new Set(classTokens(text));
    let best = null;
    for (const [normClass, className] of knownClasses.entries()) {
      if (text.includes(normClass) && normClass.length >= 4) {
        return { normClass, className, linkedIds: new Set([id]), linkedClasses: new Set([normClass]) };
      }
      const cTokens = classTokens(className);
      if (cTokens.length === 0) continue;
      const overlap = cTokens.filter((t) => fTokens.has(t)).length;
      const ratio = overlap / cTokens.length;
      const threshold = cTokens.length === 1 ? 1 : Math.max(2, Math.ceil(cTokens.length * 0.6));
      if (overlap >= threshold && (!best || ratio > best.ratio || (ratio === best.ratio && overlap > best.overlap))) {
        best = { normClass, className, ratio, overlap, linkedIds: new Set([id]), linkedClasses: new Set([normClass]) };
      }
    }
    if (best) return best;

    const freshName = block.fields.get('Summary') || id;
    return { normClass: `unmatched:${id}`, className: freshName, linkedIds: new Set([id]), linkedClasses: new Set([`unmatched:${id}`]) };
  };

  const classGroups = new Map();
  const findings = {};

  for (const block of openMine) {
    const matched = matchFindingClass(block);
    const group = classGroups.get(matched.normClass) ?? {
      class: matched.className,
      normClass: matched.normClass,
      ids: [],
      linkedIds: new Set(),
      linkedClasses: new Set([matched.normClass]),
    };
    group.ids.push(block.id);
    for (const lid of matched.linkedIds) group.linkedIds.add(lid);
    for (const lc of matched.linkedClasses) group.linkedClasses.add(lc);
    classGroups.set(matched.normClass, group);
  }

  const classes = [];
  for (const group of classGroups.values()) {
    const relatedAttempts = attempts.filter(
      (a) => group.linkedClasses.has(a.normClass) || a.ids.some((id) => group.linkedIds.has(id)),
    );
    const inCycle = relatedAttempts.filter((a) => a.cycle === cycle);
    const used = inCycle.length;
    const remaining = Math.max(0, ATTEMPT_LIMIT - used);
    const exhausted = used >= ATTEMPT_LIMIT;

    const priorCounts = new Map();
    let previouslyExhausted = false;
    for (const a of relatedAttempts.filter((item) => item.cycle < cycle)) {
      const next = (priorCounts.get(a.cycle) ?? 0) + 1;
      priorCounts.set(a.cycle, next);
      if (next >= ATTEMPT_LIMIT || (a.attempt >= ATTEMPT_LIMIT && a.result === 'escalated')) {
        previouslyExhausted = true;
      }
    }

    const scopeConflict = [...group.linkedClasses].some((c) => scopeConflictClasses.has(c))
      || [...group.linkedIds].some((id) => scopeConflictIds.has(id))
      || relatedAttempts.some((a) => a.result === 'scope-conflict');

    const hasFailedInCycle = inCycle.some((a) => a.result !== 'passed');
    const owners = [...new Set(relatedAttempts.flatMap((a) => a.owners))];
    const priorApproaches = relatedAttempts
      .filter((a) => a.cycle <= cycle)
      .map((a) => ({
        cycle: a.cycle,
        attempt: a.attempt,
        owners: a.owners,
        approach: a.approach,
        result: a.result,
        evidence: a.evidence,
      }));

    const summary = {
      class: group.class,
      ids: group.ids,
      owners,
      used,
      limit: ATTEMPT_LIMIT,
      remaining,
      exhausted,
      previouslyExhausted,
      requiresMateriallyDifferent: hasFailedInCycle || previouslyExhausted,
      scopeConflict,
      priorApproaches,
    };
    classes.push(summary);
    for (const id of group.ids) {
      findings[id] = {
        class: summary.class,
        used: summary.used,
        limit: summary.limit,
        remaining: summary.remaining,
        exhausted: summary.exhausted,
        previouslyExhausted: summary.previouslyExhausted,
        requiresMateriallyDifferent: summary.requiresMateriallyDifferent,
        scopeConflict: summary.scopeConflict,
        priorApproaches: summary.priorApproaches,
      };
    }
  }

  return { cycle, limit: ATTEMPT_LIMIT, classes, findings };
}

const USAGE = `Usage:
  address.mjs validate --ledger <ledger.md> [--repo <name> --checkout <path>]
      fail, naming the finding, unless the ledger parses; with --repo, also unless the checkout holds
      the revision each open finding of that repo was reviewed at
  address.mjs progress --ledger <ledger.md> --start <sha> [--repo <name> --checkout <path>]
      return the latest commit with a Finding trailer for each open ID in this repo and cycle
  address.mjs attempts --ledger <ledger.md> --history <attempts.md> --cycle <n> [--repo <name>]
      recover per-class consumed and remaining attempts (max 3) for open findings, across retries and replacement IDs
  address.mjs apply --ledger <ledger.md> --output <ledger.md> [--repo <name>] [--settled F2,F5] [--only F7] < updates.json
      read the updates as JSON on stdin; write the ledger with each update's Status and Reason set;
      fail unless every open finding (of --repo, on a ledger across repos; of --only, when given) has one, and unless each
      decision-needed one is escalated, --settled, or its Reason records "F<n>: <question> -> <choice> (implementer)"`;

function parseOptions(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!args[i].startsWith('--') || args[i + 1] === undefined) throw new Error(USAGE);
    options[args[i].slice(2)] = args[i + 1];
  }
  return options;
}

export async function main(argv) {
  const [command, ...rest] = argv;
  const options = parseOptions(rest);
  if (command === 'progress') {
    if (!options.ledger || !options.start) throw new Error(USAGE);
    const markdown = await readFile(options.ledger, 'utf8');
    return JSON.stringify(committedProgress(markdown, options.repo, options.checkout ?? '.', options.start));
  }
  if (command === 'attempts') {
    if (!options.ledger || !options.history || !options.cycle) throw new Error(USAGE);
    if (!/^[123]$/.test(options.cycle)) throw new Error(`--cycle must be 1, 2, or 3 (got ${options.cycle})`);
    const isInlineHistory = options.history.includes('\n') || /^\s*#/.test(options.history);
    const [ledgerMarkdown, historyMarkdown] = await Promise.all([
      readFile(options.ledger, 'utf8'),
      isInlineHistory ? Promise.resolve(options.history) : readFile(options.history, 'utf8'),
    ]);
    return JSON.stringify(attemptBudget(ledgerMarkdown, historyMarkdown, Number(options.cycle), options.repo ?? null));
  }
  if (command === 'validate') {
    if (!options.ledger) throw new Error(USAGE);
    const markdown = await readFile(options.ledger, 'utf8');
    const blocks = parseBlocks(markdown);
    if (options.repo || spansRepos(blocks)) {
      const result = checkRevisions(markdown, options.repo, options.checkout ?? '.');
      if (!result.ok) throw new Error(result.problems.join('\n'));
      return `ok: ${owned(blocks, options.repo).length} finding(s) of ${options.repo}`;
    }
    return `ok: ${blocks.length} finding(s)`;
  }
  if (command !== 'apply' || !options.ledger || !options.output) throw new Error(USAGE);

  const before = await readFile(options.ledger, 'utf8');
  const settled = options.settled?.split(',') ?? [];
  if (settled.some((id) => !/^F\d+$/.test(id))) throw new Error('--settled needs comma-separated finding IDs');
  const only = options.only?.split(',') ?? null;
  if (only?.some((id) => !/^F\d+$/.test(id))) throw new Error('--only needs comma-separated finding IDs');
  const after = addressLedger(before, JSON.parse(await text(process.stdin)), settled, options.repo ?? null, only);
  assertVerdictsUnchanged(before, after);
  await writeFile(options.output, after);
  return `ok: ${options.output}`;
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
