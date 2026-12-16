// Reads a verification map from any source (working tree or a git revision) and compares the
// base and HEAD maps by stable feature and case ID, so a change cannot silently drop or weaken
// an expectation it was supposed to be checked against.

import { spawnSync } from 'node:child_process';
import { posix } from 'node:path';

import { linesOutsideFences, parsePackIndex, stripTicks } from './check-pack-index.mjs';

const normalize = (text) => (text ?? '').replace(/\s+/g, ' ').trim();

const CASE_FIELDS = { 'driving steps': 'driving', 'observable assertions': 'assertions' };

/**
 * Extracts each `### <case-id>` under `## Cases` with its driving steps and observable assertions.
 * A case without an `Observable assertions` bullet uses its whole body as the assertion text.
 */
export function extractCases(featureMarkdown) {
  const cases = [];
  let inCases = false;
  let current = null;
  let field = null;

  for (const { line } of linesOutsideFences(featureMarkdown)) {
    if (!inCases) {
      if (/^##\s+Cases[ \t]*$/i.test(line)) inCases = true;
      continue;
    }
    if (/^#{1,2}\s+/.test(line)) break;
    const heading = /^###\s+(.+?)\s*#*$/.exec(line);
    if (heading) {
      const id = stripTicks(heading[1]);
      current = id ? { id, driving: '', assertions: '', body: '' } : null;
      if (current) cases.push(current);
      field = null;
      continue;
    }
    if (!current) continue;
    current.body += `${line}\n`;
    const bullet = /^[-*]\s+(?:\*\*)?([^*:]+?)(?:\*\*)?:\s*(.*)$/.exec(line);
    if (bullet) {
      field = CASE_FIELDS[bullet[1].trim().toLowerCase()] ?? null;
      if (field) current[field] = bullet[2];
      continue;
    }
    if (field && /^\s+\S/.test(line)) current[field] += `\n${line.trim()}`;
  }

  return cases.map(({ id, driving, assertions, body }) => ({
    id,
    driving: driving.trim(),
    assertions: (assertions || body).trim(),
  }));
}

/** Returns `Map<surface, normalized section text>` for each `### Surface: <name>` in a pack README. */
export function surfaceSections(readmeText) {
  const sections = new Map();
  let current = null;
  for (const { line } of linesOutsideFences(readmeText ?? '')) {
    const heading = /^###\s+Surface:\s*(.+?)\s*$/i.exec(line);
    if (heading) {
      current = stripTicks(heading[1]);
      sections.set(current, '');
      continue;
    }
    if (/^#{1,3}\s+/.test(line)) {
      current = null;
      continue;
    }
    if (current) sections.set(current, `${sections.get(current)}\n${line}`);
  }
  for (const [surface, text] of sections) sections.set(surface, normalize(text));
  return sections;
}

/** Reads `<rev>:<path>` from git, or null when the object is missing. */
export function gitReader(repoRoot, rev) {
  return (repoPath) => {
    const res = spawnSync('git', ['show', `${rev}:${repoPath}`], { cwd: repoRoot, encoding: 'utf8' });
    return res.status === 0 ? res.stdout : null;
  };
}

/** True when `<rev>:<repoPath>` names any object (file or directory). */
export function gitObjectExists(repoRoot, rev, repoPath) {
  return spawnSync('git', ['cat-file', '-e', `${rev}:${repoPath}`], { cwd: repoRoot }).status === 0;
}

/**
 * Loads a map snapshot through `read(packRelativePath) -> text | null`.
 * `dir` is the pack's repo-relative directory, or null for a pack outside the repository.
 * `extractMeta(featureText)` supplies entry points, source paths and shared dependencies.
 * Returns `{ status: 'ready', dir, readme, features }` or `{ status: 'unreadable', dir, reason }`.
 */
export function loadMapSnapshot({ read, dir, extractMeta }) {
  const readme = read('README.md');
  if (readme === null) return { status: 'unreadable', dir, reason: 'README.md missing or unreadable' };
  const parsed = parsePackIndex(readme);
  if (parsed.findings.length > 0) return { status: 'unreadable', dir, reason: parsed.findings.join('; ') };

  const features = [];
  const seen = new Set();
  for (const entry of parsed.entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    const file = posix.normalize(entry.target.split('#')[0]);
    if (file.startsWith('..') || posix.isAbsolute(file)) {
      return { status: 'unreadable', dir, reason: `feature file ${file} escapes the pack directory` };
    }
    const text = read(file);
    if (text === null) return { status: 'unreadable', dir, reason: `unreadable file: ${file}` };
    const caseDetails = extractCases(text);
    features.push({
      id: entry.id,
      surface: entry.surface,
      summary: entry.summary,
      file,
      ...extractMeta(text),
      cases: caseDetails.map((c) => c.id),
      caseDetails,
    });
  }
  return { status: 'ready', dir, readme, features };
}

/**
 * Change kinds that remove, weaken or contradict a base expectation. Only an approved source may
 * authorize them; every other kind leaves the base expectations checkable through HEAD's map.
 */
const WEAKENING_KINDS = new Set(['assertion-changed', 'case-removed', 'feature-removed', 'pointer-disabled', 'map-unreadable']);

function change(kind, fields = {}) {
  return { kind, ...fields, requiresAuthorization: WEAKENING_KINDS.has(kind) };
}

function caseVersion(feature, detail) {
  return { file: feature.file, driving: detail.driving, assertions: detail.assertions };
}

/**
 * A renamed feature keeps its file, or keeps its entry points together with its case IDs or its
 * assertions. Matching case IDs alone could let an unrelated feature absorb a removed one.
 */
function looksRenamed(a, b) {
  if (a.file === b.file) return true;
  const entryPoints = (f) => [...(f.entryPoints ?? [])].sort().join('\u0000');
  if (entryPoints(a) !== entryPoints(b)) return false;
  if (a.caseDetails.length === 0 || a.caseDetails.length !== b.caseDetails.length) return false;
  const ids = (f) => f.caseDetails.map((c) => c.id).sort().join('\u0000');
  const assertions = (f) => f.caseDetails.map((c) => normalize(c.assertions)).sort().join('\u0000');
  return ids(a) === ids(b) || assertions(a) === assertions(b);
}

function compareCases(baseFeature, headFeature, changes) {
  const headById = new Map(headFeature.caseDetails.map((c) => [c.id, c]));
  const baseIds = new Set(baseFeature.caseDetails.map((c) => c.id));
  const newAtHead = headFeature.caseDetails.filter((c) => !baseIds.has(c.id));
  const feature = headFeature.id;

  for (const baseCase of baseFeature.caseDetails) {
    const headCase = headById.get(baseCase.id);
    if (headCase) {
      const versions = { base: caseVersion(baseFeature, baseCase), head: caseVersion(headFeature, headCase) };
      if (normalize(headCase.assertions) !== normalize(baseCase.assertions)) {
        changes.push(change('assertion-changed', { feature, case: baseCase.id, ...versions }));
      } else if (normalize(headCase.driving) !== normalize(baseCase.driving)) {
        changes.push(change('driving-changed', { feature, case: baseCase.id, ...versions }));
      }
      continue;
    }
    const renamedTo = newAtHead.findIndex((c) => normalize(c.assertions) === normalize(baseCase.assertions));
    if (renamedTo !== -1) {
      const [renamed] = newAtHead.splice(renamedTo, 1);
      changes.push(change('case-renamed', { feature, case: renamed.id, from: baseCase.id, to: renamed.id }));
      continue;
    }
    changes.push(change('case-removed', { feature, case: baseCase.id, base: caseVersion(baseFeature, baseCase) }));
  }
  for (const added of newAtHead) changes.push(change('case-added', { feature, case: added.id }));
}

/**
 * Compares the base and HEAD map snapshots (each `{ status, dir, features }`).
 * Returns `{ baseline, reason, changes, headIdByBaseId }`, where `baseline` is `compared`, `none`
 * (no base map: a first-time pack has no baseline) or `gap` (the base map could not be read), and
 * `headIdByBaseId` maps each base feature ID to its HEAD feature ID, or null when HEAD dropped it.
 */
export function compareMaps(base, head) {
  const headIdByBaseId = new Map();
  if (base.status === 'unreadable') {
    return { baseline: 'gap', reason: base.reason, changes: [], headIdByBaseId };
  }
  if (base.status !== 'ready') {
    const reason = head.status === 'ready' ? `no baseline: pack is new at HEAD (${base.reason})` : base.reason;
    return { baseline: 'none', reason, changes: [], headIdByBaseId };
  }

  const changes = [];
  if (head.status !== 'ready') {
    changes.push(change(head.status === 'none' ? 'pointer-disabled' : 'map-unreadable', { detail: head.reason ?? null }));
    for (const f of base.features) headIdByBaseId.set(f.id, null);
    return { baseline: 'compared', reason: null, changes, headIdByBaseId };
  }

  if (base.dir !== head.dir) changes.push(change('pack-moved', { from: base.dir, to: head.dir }));

  const headById = new Map(head.features.map((f) => [f.id, f]));
  const baseIds = new Set(base.features.map((f) => f.id));
  const newAtHead = head.features.filter((f) => !baseIds.has(f.id));

  for (const baseFeature of base.features) {
    let headFeature = headById.get(baseFeature.id);
    if (!headFeature) {
      const idx = newAtHead.findIndex((f) => looksRenamed(baseFeature, f));
      if (idx !== -1) {
        [headFeature] = newAtHead.splice(idx, 1);
        changes.push(change('feature-renamed', { feature: headFeature.id, from: baseFeature.id, to: headFeature.id }));
      }
    }
    if (!headFeature) {
      headIdByBaseId.set(baseFeature.id, null);
      changes.push(change('feature-removed', { feature: baseFeature.id, base: { file: baseFeature.file, cases: baseFeature.cases } }));
      continue;
    }
    headIdByBaseId.set(baseFeature.id, headFeature.id);
    if (headFeature.file !== baseFeature.file) {
      changes.push(change('file-moved', { feature: headFeature.id, from: baseFeature.file, to: headFeature.file }));
    }
    compareCases(baseFeature, headFeature, changes);
  }
  for (const added of newAtHead) changes.push(change('feature-added', { feature: added.id }));

  return { baseline: 'compared', reason: null, changes, headIdByBaseId };
}
