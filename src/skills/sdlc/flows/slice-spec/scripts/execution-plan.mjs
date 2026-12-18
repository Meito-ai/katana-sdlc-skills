#!/usr/bin/env node

// Deterministic sizing validation, execution ordering, rerun reconciliation,
// and `## Execution plan` Mermaid diagram rendering/upserting/validation for `slice-spec`.

import { readFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

export const GRANULARITIES = ['fine', 'balanced', 'coarse'];
export const DEFAULT_GRANULARITY = 'balanced';
export const AC_WARNING_THRESHOLD = 11;
export const EXECUTION_PLAN_HEADING = '## Execution plan';
export const EXECUTION_PLAN_MARKER = '<!-- katana:execution-plan:v1 -->';

const BATCH_PREFIX_RE = /^\d+\/\d+\s*·\s*/;
const POSITIVE_INT_STRING_RE = /^[1-9]\d*$/;
const NON_NEGATIVE_INT_STRING_RE = /^(?:0|[1-9]\d*)$/;

function parseNonNegativeInteger(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!NON_NEGATIVE_INT_STRING_RE.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
  }
  return null;
}

/** Removes any leading `n/N · ` batch prefix from a ticket title. */
export function stripBatchPrefix(title) {
  return String(title ?? '').replace(BATCH_PREFIX_RE, '').trim();
}

/** Normalizes a ticket title (ignoring any `n/N · ` prefix, case, and repeated whitespace). */
export function normalizeTitle(title) {
  return stripBatchPrefix(title).toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Validates session sizing preferences (`granularity` and optional positive whole-number `maxNew`).
 * Omitting `granularity` defaults to `balanced`. Omitting `maxNew` (or passing `none`) means no cap.
 */
export function validateSizing({ granularity, maxNew } = {}) {
  const errors = [];

  let normalizedGranularity = DEFAULT_GRANULARITY;
  if (granularity !== undefined && granularity !== null && String(granularity).trim() !== '') {
    const candidate = String(granularity).trim().toLowerCase();
    if (GRANULARITIES.includes(candidate)) {
      normalizedGranularity = candidate;
    } else {
      errors.push(`granularity must be one of ${GRANULARITIES.join(', ')}; got "${granularity}"`);
    }
  }

  let normalizedMax = null;
  if (maxNew !== undefined && maxNew !== null) {
    if (typeof maxNew === 'number') {
      if (Number.isSafeInteger(maxNew) && maxNew >= 1) {
        normalizedMax = maxNew;
      } else {
        errors.push(`max-new must be a positive whole number or omitted; got ${maxNew}`);
      }
    } else {
      const raw = String(maxNew).trim();
      if (raw !== '' && raw.toLowerCase() !== 'none') {
        if (POSITIVE_INT_STRING_RE.test(raw)) {
          const parsed = Number(raw);
          if (Number.isSafeInteger(parsed) && parsed >= 1) {
            normalizedMax = parsed;
          } else {
            errors.push(`max-new must be a positive whole number or omitted; got "${maxNew}"`);
          }
        } else {
          errors.push(`max-new must be a positive whole number or omitted; got "${maxNew}"`);
        }
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, granularity: normalizedGranularity, maxNew: normalizedMax };
}

/**
 * Checks whether `proposedNewCount` satisfies `maxNew`.
 * The cap applies strictly to new tickets; `existingChildrenCount` never counts against `maxNew`.
 */
export function checkFeasibility({ maxNew, proposedNewCount, existingChildrenCount = 0, revised = false } = {}) {
  const sizing = validateSizing({ maxNew });
  if (!sizing.ok) {
    return { ok: false, invalid: true, errors: sizing.errors, reason: sizing.errors.join('; ') };
  }
  const proposed = parseNonNegativeInteger(proposedNewCount);
  const existing = parseNonNegativeInteger(existingChildrenCount);
  if (proposed === null) {
    return { ok: false, invalid: true, reason: `proposed must be a non-negative integer; got ${proposedNewCount}` };
  }
  if (existing === null) {
    return { ok: false, invalid: true, reason: `existing must be a non-negative integer; got ${existingChildrenCount}` };
  }
  if (sizing.maxNew === null || proposed <= sizing.maxNew) {
    return {
      ok: true,
      feasible: true,
      maxNew: sizing.maxNew,
      proposedNewCount: proposed,
      existingChildrenCount: existing,
      revised: Boolean(revised),
    };
  }
  const kind = revised ? 'revised' : 'initial';
  return {
    ok: true,
    feasible: false,
    maxNew: sizing.maxNew,
    requested: sizing.maxNew,
    smallestFeasible: proposed,
    existingChildrenCount: existing,
    revised: Boolean(revised),
    reason: `requested maximum of ${sizing.maxNew} new ticket(s) makes a safe ${kind} breakdown impossible; smallest feasible breakdown needs ${proposed} new ticket(s) to preserve requirement coverage, one-session verifiability, and unchanged existing children`,
  };
}

/**
 * Evaluates estimated acceptance criteria counts per slice at breakdown review.
 * Emits no count warning at 10 or fewer ACs. Flags 11+ ACs as advisory only (count alone
 * never forces a split), verifying that each flagged slice states behaviors, single-session
 * verifiability, a keep/split recommendation, split criteria moves (when splitting), and why.
 */
export function checkAcAdvisory(slices = []) {
  if (!Array.isArray(slices)) {
    return { ok: false, threshold: AC_WARNING_THRESHOLD, slices: [], warnings: [], errors: ['slices must be an array'] };
  }
  const errors = [];
  const evaluated = [];
  const warnings = [];

  for (let i = 0; i < slices.length; i += 1) {
    const raw = slices[i];
    const label = String(raw?.ref ?? raw?.title ?? `slice #${i + 1}`).trim() || `slice #${i + 1}`;
    const estimatedAcs = parseNonNegativeInteger(raw?.estimatedAcs);
    if (estimatedAcs === null) {
      errors.push(`${label}: estimatedAcs must be a non-negative integer`);
      continue;
    }
    if (estimatedAcs < AC_WARNING_THRESHOLD) {
      evaluated.push({
        ref: raw?.ref ?? null,
        title: String(raw?.title ?? ''),
        estimatedAcs,
        flagged: false,
        warning: null,
      });
      continue;
    }

    const sliceErrors = [];
    const behaviors = Array.isArray(raw?.behaviors)
      ? raw.behaviors.map((b) => String(b ?? '').trim()).filter(Boolean)
      : [];
    if (behaviors.length === 0) sliceErrors.push(`${label}: flagged slice (${estimatedAcs} ACs) must list behaviors`);
    if (typeof raw?.singleSessionVerifiable !== 'boolean') {
      sliceErrors.push(`${label}: flagged slice (${estimatedAcs} ACs) must set singleSessionVerifiable boolean`);
    }
    const rawRec = typeof raw?.recommendation === 'string'
      ? raw.recommendation.trim().toLowerCase().replace(/\s+/g, ' ')
      : '';
    const recommendation = rawRec === 'keep together' ? 'keep' : rawRec;
    if (recommendation !== 'keep' && recommendation !== 'split') {
      sliceErrors.push(`${label}: flagged slice (${estimatedAcs} ACs) must recommend "keep together" ("keep") or "split"`);
    }
    const reason = String(raw?.reason ?? '').trim();
    if (!reason) sliceErrors.push(`${label}: flagged slice (${estimatedAcs} ACs) must explain why`);

    let splitProposal = null;
    if (recommendation === 'split') {
      if (!Array.isArray(raw?.splitProposal) || raw.splitProposal.length < 2) {
        sliceErrors.push(`${label}: split recommendation requires splitProposal with at least 2 proposed tickets`);
      } else {
        const normalized = [];
        for (let j = 0; j < raw.splitProposal.length; j += 1) {
          const part = raw.splitProposal[j];
          const partTitle = String(part?.title ?? '').trim();
          const criteria = Array.isArray(part?.criteria)
            ? part.criteria.map((c) => String(c ?? '').trim()).filter(Boolean)
            : [];
          if (!partTitle || criteria.length === 0) {
            sliceErrors.push(`${label}: splitProposal[${j}] must name a title and which criteria move to it`);
          } else {
            normalized.push({ title: partTitle, criteria });
          }
        }
        splitProposal = normalized;
      }
    }

    if (sliceErrors.length > 0) {
      errors.push(...sliceErrors);
      continue;
    }

    const warning = {
      ref: raw?.ref ?? null,
      title: String(raw?.title ?? ''),
      estimatedAcs,
      behaviors,
      singleSessionVerifiable: raw.singleSessionVerifiable,
      recommendation,
      ...(splitProposal ? { splitProposal } : {}),
      reason,
      advisoryOnly: true,
    };
    warnings.push(warning);
    evaluated.push({
      ref: raw?.ref ?? null,
      title: String(raw?.title ?? ''),
      estimatedAcs,
      flagged: true,
      warning,
    });
  }

  return {
    ok: errors.length === 0,
    threshold: AC_WARNING_THRESHOLD,
    slices: evaluated,
    warnings,
    errors,
  };
}

function buildLookup(entries, kind) {
  const map = new Map();
  const addKey = (key, entry) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    const bucket = map.get(key);
    if (!bucket.includes(entry)) bucket.push(entry);
  };
  if (kind === 'new') {
    const explicitRefs = new Set();
    for (const entry of entries) {
      if (entry.explicitRef) {
        explicitRefs.add(entry.ref);
        addKey(entry.ref, entry);
      } else {
        addKey(entry.ref, entry);
      }
      if (entry.id) addKey(String(entry.id).trim(), entry);
      addKey(entry.title.trim(), entry);
      addKey(normalizeTitle(entry.title), entry);
    }
    for (const entry of entries) {
      const posKey = String(entry.approvedIndex + 1);
      if (!explicitRefs.has(posKey)) addKey(posKey, entry);
    }
    return map;
  }
  for (const entry of entries) {
    if (entry.id) addKey(String(entry.id).trim(), entry);
    if (entry.title) {
      addKey(entry.title.trim(), entry);
      addKey(normalizeTitle(entry.title), entry);
    }
  }
  return map;
}

function resolveBlockerRef(rawRef, newLookup, existingLookup) {
  const trimmed = String(rawRef ?? '').trim();
  const normalized = normalizeTitle(trimmed);

  const newMatches = newLookup.get(trimmed) ?? newLookup.get(normalized) ?? [];
  const existingMatches = existingLookup.get(trimmed) ?? existingLookup.get(normalized) ?? [];

  if (newMatches.length === 1 && existingMatches.length === 0) {
    return { kind: 'new', target: newMatches[0] };
  }
  if (existingMatches.length === 1 && newMatches.length === 0) {
    return { kind: 'existing', target: existingMatches[0] };
  }
  // On rerun after partial publication, an existing child can be the already-created copy of
  // the same batch ticket (same normalized title); resolve it to the batch ticket cleanly.
  if (
    newMatches.length === 1 &&
    existingMatches.length === 1 &&
    normalizeTitle(newMatches[0].title) === normalizeTitle(existingMatches[0].title)
  ) {
    return { kind: 'new', target: newMatches[0] };
  }
  if (newMatches.length === 0 && existingMatches.length === 0) {
    return { kind: 'unresolved', ref: trimmed };
  }
  return {
    kind: 'ambiguous',
    ref: trimmed,
    matches: [
      ...newMatches.map((m) => m.ref ?? m.title),
      ...existingMatches.map((m) => m.id ?? m.title),
    ],
  };
}

function findCycles(nodes, blockedByEdges) {
  // Edges are blocker -> dependent, or we can traverse dependent -> blocker.
  // Traversing blocker -> dependent gives cycles in execution direction.
  const remaining = new Set(nodes.map((n) => n.approvedIndex));
  const adj = new Map();
  for (const n of nodes) adj.set(n.approvedIndex, []);
  for (const [depIdx, blockers] of blockedByEdges.entries()) {
    if (!remaining.has(depIdx)) continue;
    for (const blockerIdx of blockers) {
      if (remaining.has(blockerIdx)) adj.get(blockerIdx).push(depIdx);
    }
  }

  const byIdx = new Map(nodes.map((n) => [n.approvedIndex, n]));
  const state = new Map(); // 0=unvisited, 1=visiting, 2=done
  const stack = [];
  const seenSignatures = new Set();
  const cycles = [];

  function dfs(u) {
    state.set(u, 1);
    stack.push(u);
    for (const v of adj.get(u) ?? []) {
      const st = state.get(v) ?? 0;
      if (st === 1) {
        const start = stack.indexOf(v);
        const cycleIndices = [...stack.slice(start), v];
        const minNode = Math.min(...cycleIndices.slice(0, -1));
        const body = cycleIndices.slice(0, -1);
        const rot = body.indexOf(minNode);
        const canonical = [...body.slice(rot), ...body.slice(0, rot)];
        const sig = canonical.join(',');
        if (!seenSignatures.has(sig)) {
          seenSignatures.add(sig);
          cycles.push([...canonical, canonical[0]].map((idx) => byIdx.get(idx).ref));
        }
      } else if (st === 0) {
        dfs(v);
      }
    }
    stack.pop();
    state.set(u, 2);
  }

  for (const n of nodes) {
    if ((state.get(n.approvedIndex) ?? 0) === 0) dfs(n.approvedIndex);
  }
  return cycles;
}

/**
 * Orders a batch of approved new tickets by dependencies (blockers first).
 * Among currently available tickets, scored entries sort by descending WSJF while keeping
 * unscored ticket positions and WSJF ties in approved order.
 * Detects unresolved/ambiguous blockers and dependency cycles before any tracker write.
 */
export function orderBatch({ tickets, existingChildren = [] } = {}) {
  if (!Array.isArray(tickets) || tickets.length === 0) {
    return { ok: false, reason: 'empty', affected: [], message: 'tickets must be a non-empty array' };
  }

  const normalizedTickets = tickets.map((ticket, approvedIndex) => {
    const baseTitle = stripBatchPrefix(ticket.title);
    const hasExplicitRef = ticket.ref !== undefined && ticket.ref !== null && String(ticket.ref).trim() !== '';
    const ref = hasExplicitRef ? String(ticket.ref).trim() : `slice-${approvedIndex + 1}`;
    const wsjf = typeof ticket.wsjf === 'number' && Number.isFinite(ticket.wsjf) ? ticket.wsjf : null;
    return {
      ...ticket,
      ref,
      explicitRef: hasExplicitRef,
      title: String(ticket.title ?? '').trim(),
      baseTitle,
      approvedIndex,
      wsjf,
      hasScore: wsjf !== null,
      blockedBy: Array.isArray(ticket.blockedBy) ? ticket.blockedBy : [],
      column: ticket.column ?? 'default',
    };
  });

  const newLookup = buildLookup(normalizedTickets, 'new');
  const existingLookup = buildLookup(existingChildren, 'existing');

  const unresolved = [];
  const ambiguous = [];
  const blockedByNew = new Map(); // approvedIndex -> Set<approvedIndex>
  const dependentsOf = new Map(); // approvedIndex -> Set<approvedIndex>
  const externalChildBlockers = new Map(); // approvedIndex -> Set<string>

  for (const t of normalizedTickets) {
    blockedByNew.set(t.approvedIndex, new Set());
    dependentsOf.set(t.approvedIndex, new Set());
    externalChildBlockers.set(t.approvedIndex, new Set());
  }

  for (const t of normalizedTickets) {
    for (const rawBlocker of t.blockedBy) {
      if (rawBlocker === null || rawBlocker === undefined || String(rawBlocker).trim() === '') continue;
      const resolved = resolveBlockerRef(rawBlocker, newLookup, existingLookup);
      if (resolved.kind === 'unresolved') {
        unresolved.push({ ref: t.ref, title: t.baseTitle, blocker: resolved.ref });
      } else if (resolved.kind === 'ambiguous') {
        ambiguous.push({ ref: t.ref, title: t.baseTitle, blocker: resolved.ref, matches: resolved.matches });
      } else if (resolved.kind === 'existing') {
        externalChildBlockers.get(t.approvedIndex).add(resolved.target.id);
      } else if (resolved.kind === 'new') {
        blockedByNew.get(t.approvedIndex).add(resolved.target.approvedIndex);
        dependentsOf.get(resolved.target.approvedIndex).add(t.approvedIndex);
      }
    }
  }

  if (unresolved.length > 0 || ambiguous.length > 0) {
    const affectedRefs = new Set([...unresolved.map((u) => u.ref), ...ambiguous.map((a) => a.ref)]);
    return {
      ok: false,
      reason: unresolved.length > 0 ? 'unresolved' : 'ambiguous',
      unresolved,
      ambiguous,
      affected: normalizedTickets
        .filter((t) => affectedRefs.has(t.ref))
        .map((t) => ({ ref: t.ref, title: t.baseTitle })),
    };
  }

  // Consumed-slot Kahn's topological sort:
  // Invariant: |availableScored| === |availableScoredSlots| at every iteration.
  const inDegree = new Map();
  const availableUnscored = [];
  const availableScored = [];
  const availableScoredSlots = [];

  const enqueueAvailable = (ticket) => {
    if (ticket.hasScore) {
      availableScored.push(ticket);
      availableScoredSlots.push(ticket.approvedIndex);
    } else {
      availableUnscored.push(ticket);
    }
  };

  for (const t of normalizedTickets) {
    const deg = blockedByNew.get(t.approvedIndex).size;
    inDegree.set(t.approvedIndex, deg);
    if (deg === 0) enqueueAvailable(t);
  }

  const sorted = [];
  while (availableUnscored.length > 0 || availableScored.length > 0) {
    availableUnscored.sort((a, b) => a.approvedIndex - b.approvedIndex);
    availableScoredSlots.sort((a, b) => a - b);

    const nextUnscored = availableUnscored[0];
    const minScoredSlot = availableScoredSlots[0];

    let chosen;
    if (nextUnscored && (minScoredSlot === undefined || nextUnscored.approvedIndex < minScoredSlot)) {
      chosen = availableUnscored.shift();
    } else {
      availableScored.sort((a, b) => b.wsjf - a.wsjf || a.approvedIndex - b.approvedIndex);
      chosen = availableScored.shift();
      availableScoredSlots.shift();
    }

    sorted.push(chosen);
    for (const depIdx of dependentsOf.get(chosen.approvedIndex)) {
      const nextDeg = inDegree.get(depIdx) - 1;
      inDegree.set(depIdx, nextDeg);
      if (nextDeg === 0) enqueueAvailable(normalizedTickets[depIdx]);
    }
  }

  if (sorted.length < normalizedTickets.length) {
    const placed = new Set(sorted.map((t) => t.approvedIndex));
    const unplaced = normalizedTickets.filter((t) => !placed.has(t.approvedIndex));
    const cycles = findCycles(unplaced, blockedByNew);
    return {
      ok: false,
      reason: 'cycle',
      cycles,
      affected: unplaced.map((t) => ({ ref: t.ref, title: t.baseTitle })),
    };
  }

  const total = sorted.length;
  const byIdx = new Map(normalizedTickets.map((t) => [t.approvedIndex, t]));
  const ordered = sorted.map((t, index) => {
    const position = index + 1;
    const prefixedTitle = `${position}/${total} · ${t.baseTitle}`;
    const newBlockerRefs = [...blockedByNew.get(t.approvedIndex)].map((idx) => byIdx.get(idx).ref);
    const existingBlockerIds = [...externalChildBlockers.get(t.approvedIndex)];
    return {
      ref: t.ref,
      id: t.id ?? null,
      approvedIndex: t.approvedIndex,
      position,
      total,
      baseTitle: t.baseTitle,
      prefixedTitle,
      wsjf: t.wsjf,
      column: t.column,
      newBlockers: newBlockerRefs,
      externalChildBlockers: existingBlockerIds,
    };
  });

  const byColumn = {};
  for (const item of ordered) {
    if (!byColumn[item.column]) byColumn[item.column] = [];
    byColumn[item.column].push({
      ref: item.ref,
      position: item.position,
      prefixedTitle: item.prefixedTitle,
    });
  }

  return { ok: true, total, ordered, byColumn };
}

/**
 * Reconciles an ordered batch against live existing children before creating missing tickets.
 * Already-published children are kept unchanged and their real IDs resolve downstream blockers.
 */
export function reconcileChildren({ orderedBatch = [], existingChildren = [] } = {}) {
  const byId = new Map();
  const byNormTitle = new Map();

  for (const child of existingChildren) {
    if (child.id) byId.set(String(child.id).trim(), child);
    const norm = normalizeTitle(child.title);
    if (norm) {
      if (!byNormTitle.has(norm)) byNormTitle.set(norm, []);
      byNormTitle.get(norm).push(child);
    }
  }

  const matchedExistingIds = new Map(); // existing.id -> ticket.ref
  const ambiguous = [];
  const matches = new Map(); // ticket.ref -> existingChild

  for (const ticket of orderedBatch) {
    let candidates = [];
    if (ticket.id && byId.has(String(ticket.id).trim())) {
      candidates = [byId.get(String(ticket.id).trim())];
    } else {
      const norm = normalizeTitle(ticket.baseTitle ?? ticket.title);
      candidates = byNormTitle.get(norm) ?? [];
    }

    if (candidates.length > 1) {
      ambiguous.push({
        ref: ticket.ref,
        title: ticket.baseTitle ?? ticket.title,
        matchingIds: candidates.map((c) => c.id),
      });
    } else if (candidates.length === 1) {
      const found = candidates[0];
      if (matchedExistingIds.has(found.id)) {
        ambiguous.push({
          ref: ticket.ref,
          title: ticket.baseTitle ?? ticket.title,
          matchingIds: [found.id],
          conflictsWith: matchedExistingIds.get(found.id),
        });
      } else {
        matchedExistingIds.set(found.id, ticket.ref);
        matches.set(ticket.ref, found);
      }
    }
  }

  if (ambiguous.length > 0) {
    return { ok: false, reason: 'ambiguous-match', affected: ambiguous };
  }

  const byRef = new Map(orderedBatch.map((t) => [t.ref, t]));
  const completed = [];
  const pending = [];

  for (const ticket of orderedBatch) {
    const existing = matches.get(ticket.ref);
    if (existing) {
      const existingBlockerSet = new Set(existing.blockedBy ?? []);
      const expectedBlockerIds = [
        ...(ticket.externalChildBlockers ?? []),
        ...(ticket.newBlockers ?? []).map((ref) => matches.get(ref)?.id).filter(Boolean),
      ];
      const missingBlockers = expectedBlockerIds.filter((id) => !existingBlockerSet.has(id));
      completed.push({
        ref: ticket.ref,
        id: existing.id,
        position: ticket.position,
        existingTitle: existing.title,
        prefixedTitle: ticket.prefixedTitle,
        state: existing.state ?? null,
        missingBlockers,
      });
    } else {
      const resolvedBlockers = [
        ...(ticket.externalChildBlockers ?? []).map((id) => ({ kind: 'published', id, ref: null })),
        ...(ticket.newBlockers ?? []).map((ref) => {
          const matched = matches.get(ref);
          if (matched) return { kind: 'published', id: matched.id, ref };
          return { kind: 'pending', ref, prefixedTitle: byRef.get(ref)?.prefixedTitle ?? ref };
        }),
      ];
      pending.push({
        ...ticket,
        resolvedBlockers,
      });
    }
  }

  return {
    ok: true,
    total: orderedBatch.length,
    completed,
    pending,
  };
}

function sanitizeMermaidId(rawId, used) {
  let base = String(rawId ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!base || /^\d/.test(base)) base = `N_${base || 'item'}`;
  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}_${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

function sanitizeLabelText(rawTitle, maxTitleLength) {
  const cleaned = String(rawTitle ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/"/g, "'")
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxTitleLength) return cleaned;
  const slice = cleaned.slice(0, Math.max(1, maxTitleLength - 1));
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace >= Math.floor(maxTitleLength * 0.6) ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}

/**
 * Renders the `## Execution plan` Mermaid `flowchart LR` section for all existing and new children.
 * Independent children remain parallel (declared as nodes with no artificial edges between them).
 */
export function renderExecutionPlan(children, { maxTitleLength = 48 } = {}) {
  const usedNodeIds = new Set();
  const idToNode = new Map();
  const nodeLines = [];

  for (const child of children) {
    const id = String(child.id).trim();
    const nodeId = sanitizeMermaidId(id, usedNodeIds);
    idToNode.set(id, nodeId);
    const shortTitle = sanitizeLabelText(child.title, maxTitleLength);
    const label = shortTitle ? `${id} · ${shortTitle}` : id;
    nodeLines.push(`    ${nodeId}["${label}"]`);
  }

  const edgeSet = new Set();
  const edgeLines = [];
  for (const child of children) {
    const targetId = String(child.id).trim();
    const targetNode = idToNode.get(targetId);
    for (const blocker of child.blockedBy ?? []) {
      const blockerId = String(blocker).trim();
      const blockerNode = idToNode.get(blockerId);
      if (!blockerNode || blockerNode === targetNode) continue;
      const key = `${blockerNode}->${targetNode}`;
      if (edgeSet.has(key)) continue;
      edgeSet.add(key);
      edgeLines.push(`    ${blockerNode} --> ${targetNode}`);
    }
  }

  const bodyLines = ['flowchart LR', ...nodeLines, ...edgeLines];
  return [
    EXECUTION_PLAN_HEADING,
    '',
    EXECUTION_PLAN_MARKER,
    '',
    '```mermaid',
    ...bodyLines,
    '```',
  ].join('\n');
}

/** Finds top-level headings (`^#{1,2}\s`) outside fenced code blocks. */
function findHeadingsOutsideFences(lines) {
  const headings = [];
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!inFence) {
        inFence = true;
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen && /^\s*(`{3,}|~{3,})\s*$/.test(line)) {
        inFence = false;
      }
      continue;
    }
    if (!inFence && /^#{1,2}\s/.test(line)) {
      headings.push({ index: i, text: line.trim() });
    }
  }
  return headings;
}

function cardHeadingsBeforeSpec(headings) {
  const specHeading = headings.find((h) => h.text === '# Spec');
  return specHeading ? headings.filter((h) => h.index < specHeading.index) : headings;
}

function joinSections(before, section, after) {
  const trimmedBefore = [...before];
  while (trimmedBefore.length > 0 && trimmedBefore.at(-1).trim() === '') trimmedBefore.pop();
  const parts = [];
  if (trimmedBefore.length > 0) parts.push(trimmedBefore.join('\n'));
  parts.push(section);
  if (after.length > 0) parts.push(after.join('\n'));
  return `${parts.join('\n\n')}\n`;
}

/**
 * Replaces `## Execution plan` in place when present in the epic card (never inside `# Spec`);
 * otherwise inserts before the earliest `## WSJF` or `# Spec` heading outside fenced code blocks,
 * or appends at the end. Preserves card, `## WSJF`, and `# Spec` PRD lines untouched.
 */
export function upsertExecutionPlan(epicBody, children, options) {
  const section = renderExecutionPlan(children, options);
  const normalized = String(epicBody ?? '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
  if (!normalized) return `${section}\n`;

  const lines = normalized.split('\n');
  const headings = findHeadingsOutsideFences(lines);
  const cardHeadings = cardHeadingsBeforeSpec(headings);

  const existingHeading = cardHeadings.find((h) => h.text === EXECUTION_PLAN_HEADING);
  if (existingHeading) {
    const nextHeading = headings.find((h) => h.index > existingHeading.index);
    return joinSections(
      lines.slice(0, existingHeading.index),
      section,
      nextHeading ? lines.slice(nextHeading.index) : [],
    );
  }

  const insertBefore = headings.find((h) => h.text === '## WSJF' || h.text === '# Spec');
  if (insertBefore) {
    return joinSections(lines.slice(0, insertBefore.index), section, lines.slice(insertBefore.index));
  }

  return `${normalized}\n\n${section}\n`;
}

/**
 * Validates an epic card's `## Execution plan` Mermaid diagram (before `# Spec`) against live
 * published children and reports any drift in ticket IDs or direct child-to-child blocker edges.
 */
export function validateExecutionPlan(epicBody, children) {
  const normalized = String(epicBody ?? '').replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const headings = findHeadingsOutsideFences(lines);
  const planHeading = cardHeadingsBeforeSpec(headings).find((h) => h.text === EXECUTION_PLAN_HEADING);

  const expectedIds = new Set(children.map((c) => String(c.id).trim()));
  const expectedEdges = new Set();
  for (const child of children) {
    const targetId = String(child.id).trim();
    for (const blocker of child.blockedBy ?? []) {
      const blockerId = String(blocker).trim();
      if (expectedIds.has(blockerId) && blockerId !== targetId) {
        expectedEdges.add(`${blockerId} -> ${targetId}`);
      }
    }
  }

  if (!planHeading) {
    return {
      valid: false,
      missingSection: true,
      missingIds: [...expectedIds].sort(),
      extraIds: [],
      missingEdges: [...expectedEdges].sort(),
      extraEdges: [],
      drift: ['missing ## Execution plan section'],
    };
  }

  const nextHeading = headings.find((h) => h.index > planHeading.index);
  const sectionLines = lines.slice(planHeading.index, nextHeading ? nextHeading.index : lines.length);
  const sectionText = sectionLines.join('\n');
  const mermaidMatch = sectionText.match(/```mermaid\s*\n([\s\S]*?)```/);
  if (!mermaidMatch) {
    return {
      valid: false,
      missingSection: false,
      missingIds: [...expectedIds].sort(),
      extraIds: [],
      missingEdges: [...expectedEdges].sort(),
      extraEdges: [],
      drift: ['## Execution plan has no mermaid diagram block'],
    };
  }

  const nodeToRealId = new Map();
  const actualIds = new Set();
  const actualEdges = new Set();

  for (const rawLine of mermaidMatch[1].split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('flowchart') || line.startsWith('graph') || line.startsWith('%%')) continue;

    // Match node definitions on standalone or inline-edge lines: `NODE_ID["REAL-ID · Title"]`
    for (const match of line.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*\["([^"]+)"\]/g)) {
      const [, nodeId, label] = match;
      const realId = label.split(' · ')[0].trim();
      nodeToRealId.set(nodeId, realId);
      actualIds.add(realId);
    }

    // Match direct edges: `A --> B` (with optional inline labels already parsed above)
    const edgeMatch = line.match(
      /^([A-Za-z_][A-Za-z0-9_]*)(?:\s*\["[^"]+"\])?\s*-->\s*([A-Za-z_][A-Za-z0-9_]*)(?:\s*\["[^"]+"\])?$/,
    );
    if (edgeMatch) {
      const fromReal = nodeToRealId.get(edgeMatch[1]) ?? edgeMatch[1];
      const toReal = nodeToRealId.get(edgeMatch[2]) ?? edgeMatch[2];
      actualEdges.add(`${fromReal} -> ${toReal}`);
    }
  }

  const missingIds = [...expectedIds].filter((id) => !actualIds.has(id)).sort();
  const extraIds = [...actualIds].filter((id) => !expectedIds.has(id)).sort();
  const missingEdges = [...expectedEdges].filter((e) => !actualEdges.has(e)).sort();
  const extraEdges = [...actualEdges].filter((e) => !expectedEdges.has(e)).sort();

  const drift = [];
  if (missingIds.length) drift.push(`missing ticket IDs: ${missingIds.join(', ')}`);
  if (extraIds.length) drift.push(`stale ticket IDs: ${extraIds.join(', ')}`);
  if (missingEdges.length) drift.push(`missing direct dependencies: ${missingEdges.join(', ')}`);
  if (extraEdges.length) drift.push(`extra dependencies: ${extraEdges.join(', ')}`);

  return {
    valid: drift.length === 0,
    missingSection: false,
    missingIds,
    extraIds,
    missingEdges,
    extraEdges,
    drift,
  };
}

function parseOptions(values) {
  const options = {};
  for (let index = 0; index < values.length; ) {
    const name = values[index];
    if (!name?.startsWith('--')) {
      throw new Error(`Invalid argument near ${name ?? 'end of command'}`);
    }
    const key = name.slice(2);
    const next = values[index + 1];
    if (key === 'revised' && (next === undefined || next.startsWith('--'))) {
      options[key] = 'true';
      index += 1;
      continue;
    }
    if (next === undefined) {
      throw new Error(`Invalid argument near ${name ?? 'end of command'}`);
    }
    options[key] = next;
    index += 2;
  }
  return options;
}

async function readJsonInput(inputPath, commandName) {
  const raw = inputPath
    ? await readFile(inputPath, 'utf8')
    : process.stdin.isTTY
      ? ''
      : await text(process.stdin);
  if (raw.trim() === '') {
    throw new Error(`${commandName} needs --input <file> or JSON on stdin`);
  }
  return JSON.parse(raw);
}

const USAGE = `Usage:
  execution-plan.mjs sizing    [--granularity fine|balanced|coarse] [--max-new N|none] [--proposed N] [--existing N] [--revised]
  execution-plan.mjs ac-check  [--input <slices.json>]
  execution-plan.mjs order     [--input <batch.json>]
  execution-plan.mjs reconcile [--input <reconcile.json>]
  execution-plan.mjs upsert    --description <epic.md> --children <children.json>
  execution-plan.mjs validate  --description <epic.md> --children <children.json>`;

export async function main(argv) {
  const [command, ...rest] = argv;
  const options = parseOptions(rest);

  if (command === 'sizing') {
    const sizing = validateSizing({
      granularity: options.granularity,
      maxNew: options['max-new'],
    });
    if (!sizing.ok) throw new Error(sizing.errors.join('; '));
    if (options.proposed !== undefined) {
      const feasibility = checkFeasibility({
        maxNew: sizing.maxNew,
        proposedNewCount: options.proposed,
        existingChildrenCount: options.existing !== undefined ? options.existing : 0,
        revised: options.revised !== undefined && String(options.revised).toLowerCase() !== 'false',
      });
      if (!feasibility.ok) throw new Error(feasibility.reason);
      return JSON.stringify({ ...sizing, ...feasibility }, null, 2);
    }
    return JSON.stringify(sizing, null, 2);
  }

  if (command === 'ac-check') {
    const payload = await readJsonInput(options.input, 'ac-check');
    const slices = Array.isArray(payload) ? payload : payload?.slices;
    const result = checkAcAdvisory(slices);
    if (!result.ok) throw new Error(JSON.stringify(result, null, 2));
    return JSON.stringify(result, null, 2);
  }

  if (command === 'order') {
    const payload = await readJsonInput(options.input, 'order');
    const result = orderBatch(payload);
    if (!result.ok) throw new Error(JSON.stringify(result, null, 2));
    return JSON.stringify(result, null, 2);
  }

  if (command === 'reconcile') {
    const payload = await readJsonInput(options.input, 'reconcile');
    const result = reconcileChildren(payload);
    if (!result.ok) throw new Error(JSON.stringify(result, null, 2));
    return JSON.stringify(result, null, 2);
  }

  if (command === 'upsert') {
    if (!options.description) throw new Error('upsert needs --description <epic.md>');
    if (!options.children) throw new Error('upsert needs --children <children.json>');
    const description = await readFile(options.description, 'utf8');
    const children = JSON.parse(await readFile(options.children, 'utf8'));
    return upsertExecutionPlan(description, children).trimEnd();
  }

  if (command === 'validate') {
    if (!options.description) throw new Error('validate needs --description <epic.md>');
    if (!options.children) throw new Error('validate needs --children <children.json>');
    const description = await readFile(options.description, 'utf8');
    const children = JSON.parse(await readFile(options.children, 'utf8'));
    const result = validateExecutionPlan(description, children);
    return JSON.stringify(result, null, 2);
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
