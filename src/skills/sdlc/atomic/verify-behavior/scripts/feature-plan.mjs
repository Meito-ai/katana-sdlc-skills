#!/usr/bin/env node

// Deterministic preflight, pack resolution, feature selection, affected-journey detection,
// recheck planning, participant pinning for a product map, integrated plans from a build handoff
// across repos, and post-run cleanliness checks for `verify-behavior`.

import { execFileSync, spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import {
  checkPackIndex,
  linesOutsideFences,
  parsePackIndex,
  parseParticipants,
  parseRepositories,
  resolveParticipant,
  splitQualified,
  stripTicks,
  toPosix,
} from './check-pack-index.mjs';
import { parseHandoff } from './handoff.mjs';
import { compareMaps, extractCases, gitObjectExists, gitReader, loadMapSnapshot, surfaceSections } from './map-diff.mjs';

const USAGE = `usage:
  feature-plan.mjs plan --mode <mode> --output <path> [--base <ref>] [--evidence <dir>] [--verification-map <dir>] [--features <ids|all>] [--handoff <path>] [--participants <text|path>] [--criteria <text|path>] [--approvals <text|path>]... [--checks-report <path>] [--previous-evidence <path>]
  feature-plan.mjs pin --participants <text|path>
  feature-plan.mjs release --pins <dir>
  feature-plan.mjs confirm --head <sha> --output <path> [--evidence <dir>] [--pins <dir>]`;

const OPTIONS = [
  'mode',
  'base',
  'output',
  'evidence',
  'verification-map',
  'features',
  'criteria',
  'approvals',
  'checks-report',
  'previous-evidence',
  'head',
  'participants',
  'pins',
  'handoff',
];

const VALID_MODES = new Set(['combined', 'e2e-only', 'features-only']);
const FULL_SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i;
const ENV_FILE_PATTERNS = [
  /(?:^|\/)(?:package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/i,
  /(?:^|\/)(?:requirements.*\.txt|pyproject\.toml|poetry\.lock|go\.mod|go\.sum|Cargo\.toml|Cargo\.lock|Gemfile(?:\.lock)?)$/i,
  /(?:^|\/)(?:Dockerfile(?:\.[^/]+)?|docker-compose[^/]*\.ya?ml|compose[^/]*\.ya?ml)$/i,
  /(?:^|\/)\.env(?:\.[^/]+)?$/i,
  /^(?:AGENTS|CLAUDE)\.md$/,
];

/** Resolves symlinks even when the leaf path does not exist yet (e.g., macOS /var -> /private/var). */
function canonicalPath(filePath) {
  const abs = resolve(filePath);
  const missing = [];
  let cur = abs;
  while (!existsSync(cur)) {
    const parent = dirname(cur);
    if (parent === cur) return abs;
    missing.unshift(basename(cur));
    cur = parent;
  }
  try {
    return join(realpathSync(cur), ...missing);
  } catch {
    return abs;
  }
}

/** True when `child` equals `parent` or sits beneath `parent`. */
function isInside(parent, child) {
  if (parent === child) return true;
  const rel = relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep);
}

function pathsOverlap(a, b) {
  const ca = canonicalPath(a);
  const cb = canonicalPath(b);
  return isInside(ca, cb) || isInside(cb, ca);
}

function readTextOrNull(filePath) {
  try {
    if (!existsSync(filePath) || !statSync(filePath).isFile()) return null;
    return readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function extractKatanaImplementation(markdown) {
  const text = markdown.replaceAll('\r\n', '\n');
  const start = text.indexOf('<!-- katana-skills:start -->');
  const end = text.indexOf('<!-- katana-skills:end -->');
  if (start === -1 || end === -1 || end < start) return null;
  const lines = text.slice(start, end).split('\n');
  let inside = false;
  const section = [];
  for (const line of lines) {
    if (/^###\s+Implementation[ \t]*$/.test(line)) {
      inside = true;
      continue;
    }
    if (inside && /^#{1,3}\s+/.test(line)) break;
    if (inside) section.push(line);
  }
  return inside ? section.join('\n') : null;
}

function resolveConfiguredPack(repoRoot, rawValue) {
  const trimmed = String(rawValue ?? '').trim();
  if (!trimmed) return { configured: null, path: null };
  if (/^none$/i.test(trimmed)) return { configured: 'none', path: null };
  return { configured: trimmed, path: resolve(repoRoot, trimmed) };
}

/**
 * Inspects verification pack configuration:
 * 1. Explicit `explicitMap` wins.
 * 2. Otherwise `Verification:` under `### Implementation` in the katana block of `AGENTS.md`, then `CLAUDE.md`.
 * 3. Absent yields `{ configured: null, path: null }`; `none` yields `{ configured: 'none', path: null }`.
 * `readRootFile(name)` reads a root file (the working tree by default, or a git revision).
 */
export function inspectVerificationMapConfig(repoRoot, explicitMap, readRootFile = (f) => readTextOrNull(join(repoRoot, f))) {
  if (explicitMap !== undefined && explicitMap !== null) {
    return resolveConfiguredPack(repoRoot, explicitMap);
  }

  for (const file of ['AGENTS.md', 'CLAUDE.md']) {
    const text = readRootFile(file);
    if (text === null) continue;
    const impl = extractKatanaImplementation(text);
    if (!impl) continue;
    const match = /^Verification:[ \t]*(.+)$/m.exec(impl);
    if (!match) continue;
    return resolveConfiguredPack(repoRoot, stripTicks(match[1].trim().replace(/\.$/, '').trim()));
  }
  return { configured: null, path: null };
}

/**
 * Resolves the verification pack path:
 * 1. Explicit `explicitMap` wins.
 * 2. Otherwise `Verification:` under `### Implementation` in the katana block of `AGENTS.md`, then `CLAUDE.md`.
 * 3. Absent or `none` yields `null`.
 */
export function resolveVerificationMap(repoRoot, explicitMap) {
  return inspectVerificationMapConfig(repoRoot, explicitMap).path;
}

/** Extracts stable `### <case-id>` headings from the `## Cases` section of a feature file. */
export function extractCaseIds(featureMarkdown) {
  return extractCases(featureMarkdown).map((c) => c.id);
}

function splitMetadataItems(raw) {
  const items = [];
  const ticks = [...raw.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()).filter(Boolean);
  if (ticks.length > 0) return ticks;
  for (const part of raw.split(',')) {
    const cleaned = part.replace(/\([^)]*\)/g, '').trim();
    if (cleaned && !/^none$/i.test(cleaned)) items.push(cleaned);
  }
  return items;
}

/**
 * Extracts `entryPoints`, `sourcePaths`, and `sharedDependencies` metadata from a feature file
 * above `## Cases`.
 */
export function extractFeatureMetadata(featureMarkdown) {
  const fields = {
    entryPoints: [],
    sourcePaths: [],
    sharedDependencies: [],
  };
  let activeField = null;

  for (const { line } of linesOutsideFences(featureMarkdown)) {
    if (/^##\s+/.test(line)) break;
    const bullet = /^[-*]\s+(?:\*\*)?(Entry points|Source paths|Shared dependencies)(?:\*\*)?:\s*(.*)$/i.exec(line);
    if (bullet) {
      const label = bullet[1].toLowerCase();
      activeField =
        label === 'entry points'
          ? 'entryPoints'
          : label === 'source paths'
            ? 'sourcePaths'
            : 'sharedDependencies';
      fields[activeField].push(...splitMetadataItems(bullet[2]));
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      activeField = null;
      continue;
    }
    if (activeField && /^\s+[-*]\s+/.test(line)) {
      const sub = line.replace(/^\s+[-*]\s+/, '').trim();
      fields[activeField].push(...splitMetadataItems(sub));
    }
  }

  return {
    entryPoints: [...new Set(fields.entryPoints)],
    sourcePaths: [...new Set(fields.sourcePaths)],
    sharedDependencies: [...new Set(fields.sharedDependencies)],
  };
}

function globToRegex(pattern) {
  let out = '^';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '*' && pattern[i + 1] === '*') {
      if (pattern[i + 2] === '/') {
        out += '(?:.*/)?';
        i += 2;
      } else {
        out += '.*';
        i += 1;
      }
    } else if (ch === '*') {
      out += '[^/]*';
    } else if (ch === '?') {
      out += '[^/]';
    } else {
      out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  return new RegExp(`${out}$`);
}

function normalizePathPattern(raw) {
  return raw
    .trim()
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
}

function pathMatchesChanged(pattern, changedFile) {
  const norm = normalizePathPattern(pattern);
  if (!norm) return false;
  if (/[*?]/.test(norm)) {
    return globToRegex(norm).test(changedFile);
  }
  if (changedFile === norm) return true;
  if (changedFile.startsWith(`${norm}/`)) return true;
  return false;
}

function entryPointPathTokens(entryPoint) {
  const tokens = [];
  for (const raw of entryPoint.split(/\s+/)) {
    const token = raw.replace(/^['"]|['"]$/g, '').trim();
    if (!token || token.startsWith('-') || token.startsWith('<') || token.startsWith('/')) continue;
    if (/^https?:\/\//i.test(token)) continue;
    if (token.includes('/') || /\.[a-z0-9]{1,8}$/i.test(token)) {
      tokens.push(token);
    }
  }
  return tokens;
}

/**
 * Returns matched selection reasons for a single feature against `changedFiles`, or `[]` if untouched.
 */
export function matchFeatureAgainstDiff(feature, changedFiles, packRelDir) {
  const reasons = [];
  const seen = new Set();
  const add = (reason) => {
    if (!seen.has(reason)) {
      seen.add(reason);
      reasons.push(reason);
    }
  };

  const featureRepoPath = packRelDir ? toPosix(join(packRelDir, feature.file)) : toPosix(feature.file);

  for (const changed of changedFiles) {
    if (changed === featureRepoPath) {
      add(`feature file ${feature.file} changed`);
    }
    for (const sp of feature.sourcePaths ?? []) {
      if (pathMatchesChanged(sp, changed)) {
        add(`source path ${changed} changed`);
      }
    }
    for (const dep of feature.sharedDependencies ?? []) {
      if (pathMatchesChanged(dep, changed)) {
        add(`shared dependency ${changed} changed`);
      }
    }
    for (const ep of feature.entryPoints ?? []) {
      const { repo, rest } = splitQualified(ep);
      for (const token of entryPointPathTokens(rest)) {
        if (pathMatchesChanged(repo ? `${repo}:${token}` : token, changed)) {
          add(`entry point ${changed} changed`);
        }
      }
    }
  }

  return reasons;
}

/** The repositories a product map feature names through its qualified references. */
function featureRepos(feature) {
  const refs = [...(feature.entryPoints ?? []), ...(feature.sourcePaths ?? []), ...(feature.sharedDependencies ?? [])];
  return new Set(refs.map((ref) => splitQualified(ref).repo).filter(Boolean));
}

/** True when a changed file, repo-qualified or not, configures the environment or dependencies. */
const isEnvFile = (file) => ENV_FILE_PATTERNS.some((re) => re.test(splitQualified(file).rest));

function repoRootOf(cwd) {
  return realpathSync(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' }).trim());
}

function gitHead(repoRoot) {
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
}

function gitOk(repoRoot, args) {
  const res = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : null;
}

function resolveBase(repoRoot, explicitBase) {
  if (explicitBase && explicitBase.trim()) {
    const ref = explicitBase.trim();
    const sha = gitOk(repoRoot, ['merge-base', ref, 'HEAD']);
    if (!sha) throw new Error(`blocked: invalid base ${ref}`);
    return { baseRef: ref, baseSha: sha };
  }

  const originHead = gitOk(repoRoot, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const candidates = [originHead, 'main', 'master', 'HEAD'].filter(Boolean);
  for (const ref of candidates) {
    const sha = gitOk(repoRoot, ['merge-base', ref, 'HEAD']);
    if (sha) return { baseRef: ref, baseSha: sha };
  }
  const head = gitHead(repoRoot);
  return { baseRef: 'HEAD', baseSha: head };
}

function gitDiffFiles(repoRoot, fromSha, toSha = 'HEAD') {
  if (!fromSha || fromSha === toSha) return [];
  const out = execFileSync('git', ['diff', '--name-only', fromSha, toSha], { cwd: repoRoot, encoding: 'utf8' });
  return out
    .split('\n')
    .map((line) => toPosix(line.trim()))
    .filter(Boolean);
}

function dirtyFilesOutsidePorts(repoRoot, ports) {
  const output = execFileSync('git', ['status', '--porcelain', '-uall'], { cwd: repoRoot, encoding: 'utf8' });
  const allowed = ports.filter(Boolean).map((p) => canonicalPath(p));
  const dirty = [];

  for (const line of output.split('\n')) {
    if (!line.trim()) continue;
    const rawPath = line.slice(3).trim();
    const filePath = rawPath.includes(' -> ') ? rawPath.split(' -> ').at(-1) : rawPath;
    const unquoted = filePath.replace(/^"|"$/g, '');
    const absFile = canonicalPath(join(repoRoot, unquoted));
    if (!allowed.some((port) => isInside(port, absFile))) {
      dirty.push(toPosix(unquoted));
    }
  }
  return dirty;
}

function checkPortCollisions(options, packDir) {
  const ports = [options.output, options.evidence].filter(Boolean);
  if (options.evidence && pathsOverlap(options.output, options.evidence)) {
    return 'output overwrites evidence';
  }
  const inputPaths = [
    ['verification-map', packDir],
    ['checks-report', options['checks-report']],
    ['previous-evidence', options['previous-evidence']],
  ];
  for (const [name, values] of [['criteria', [options.criteria]], ['approvals', options.approvals ?? []]]) {
    for (const value of values) {
      if (value && existsSync(value) && statSync(value).isFile()) inputPaths.push([name, value]);
    }
  }
  for (const port of ports) {
    for (const [name, target] of inputPaths) {
      if (target && pathsOverlap(port, target)) {
        return `output overwrites ${name}`;
      }
    }
  }
  return null;
}

function parsePreviousEvidence(markdown) {
  const text = markdown.replaceAll('\r\n', '\n');
  const header = text.split(/^## /m, 1)[0];
  const stamps = [...header.matchAll(/^Commit:[ \t]*(\S+)[ \t]*$/gm)];
  const sha = stamps.length === 1 && FULL_SHA.test(stamps[0][1]) ? stamps[0][1].toLowerCase() : null;

  const sections = text.split(/^## /m).filter((part) => part.startsWith('Evidence\n'));
  const rows = [];
  let evidenceDir = null;
  if (sections.length === 1) {
    for (const rawLine of sections[0].split('\n').slice(1)) {
      const line = rawLine.trim();
      const evLine = /^Evidence:[ \t]*(.+)$/i.exec(line);
      if (evLine && !/^off$/i.test(evLine[1].trim())) {
        evidenceDir = stripTicks(evLine[1].trim());
        continue;
      }
      if (!line.startsWith('|') || !line.endsWith('|')) continue;
      const cells = line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((c) => c.trim().replaceAll('\\|', '|'));
      if (cells.length !== 3) continue;
      if (cells.join('|') === 'Criterion|Result|Where' || cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
      rows.push({ criterion: cells[0], result: cells[1], where: cells[2] });
    }
  }
  return { commit: sha, evidenceDir, rows };
}

function extractReadableArtifact(where, repoRoot, evidenceDir) {
  const canonicalRepo = canonicalPath(repoRoot);
  const canonicalEv = evidenceDir ? canonicalPath(resolve(repoRoot, evidenceDir)) : null;
  const candidates = [];
  for (const m of where.matchAll(/`([^`]+)`/g)) {
    candidates.push(m[1].trim());
  }
  for (const candidate of candidates) {
    if (!candidate || /\s/.test(candidate)) continue;
    const abs = resolve(repoRoot, candidate);
    const canon = canonicalPath(abs);
    if (canonicalEv) {
      if (!isInside(canonicalEv, canon)) continue;
    } else if (isInside(canonicalRepo, canon)) {
      continue;
    }
    try {
      if (existsSync(abs) && statSync(abs).isFile()) {
        accessSync(abs, constants.R_OK);
        return candidate;
      }
    } catch {
      // unreadable
    }
  }
  return null;
}

function findReferencedFeatureId(row, featuresById) {
  const featureRow = /^Feature:\s*([a-z0-9][a-z0-9-]*)\/([a-z0-9][a-z0-9-]*)/i.exec(row.criterion);
  if (featureRow) return { featureId: featureRow[1], caseId: featureRow[2] };
  const inWhere = /(?:^|[\s·,(])([a-z0-9][a-z0-9-]*)\/([a-z0-9][a-z0-9-]*)(?=[\s·,)]|$)/i.exec(row.where);
  if (inWhere && featuresById.has(inWhere[1])) return { featureId: inWhere[1], caseId: inWhere[2] };
  return null;
}

function makeRecheckCase(criterion, previousResult, action, originalCommit, artifact, reason) {
  return { criterion, previousResult, action, originalCommit, artifact, reason };
}

function appendMissingAffected(cases, affectedRows, prefix = 'newly selected: ') {
  const seen = new Set(cases.map((c) => c.criterion));
  for (const { key, reasons } of affectedRows) {
    if (seen.has(key)) continue;
    cases.push(makeRecheckCase(key, null, 'rerun', null, null, `${prefix}${reasons.join('; ')}`));
  }
}

function extractCarriedForwardSha(where, fallbackSha) {
  const match = /\bcarried forward from ([0-9a-f]{40}|[0-9a-f]{64})\b/i.exec(where);
  return match ? match[1].toLowerCase() : fallbackSha;
}

/** The `## Participants` rows of a previous report, by repository: its revision cell. */
function previousParticipants(markdown) {
  const section = markdown.replaceAll('\r\n', '\n').split(/^## /m).find((part) => part.startsWith('Participants\n'));
  if (section === undefined) return null;
  const rows = new Map();
  let revision = 1;
  for (const line of section.split('\n')) {
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    if (!line.trim().startsWith('|') || cells.length < 2 || /^-+$/.test(cells[0])) continue;
    if (cells[0] === 'Repository') revision = Math.max(cells.indexOf('Revision'), 1);
    else rows.set(cells[0], cells[revision]);
  }
  return rows;
}

/**
 * What changed in the participating code repos since a previous integrated report: the qualified
 * files between each repo's previous and current revision, and each repo that cannot be compared.
 */
function participantDelta(previousText, participants) {
  const delta = { files: [], unconfirmed: new Map() };
  if (!participants) return delta;
  const before = previousParticipants(previousText);
  const all = [...participants.pinned.map((p) => p.name), ...participants.unpinned.map((p) => p.name)];
  if (!before) {
    for (const name of all) delta.unconfirmed.set(name, 'previous report lists no participants');
    return delta;
  }
  for (const p of participants.pinned) {
    const previous = before.get(p.name);
    if (previous === undefined) delta.unconfirmed.set(p.name, 'not in the previous report');
    else if (!FULL_SHA.test(previous)) delta.unconfirmed.set(p.name, `${previous} before`);
    else if (previous.toLowerCase() !== p.revision) {
      const out = gitOk(p.repo, ['diff', '--name-only', previous, p.revision]);
      if (out === null) delta.unconfirmed.set(p.name, `revision ${previous} not found`);
      else delta.files.push(...out.split('\n').filter(Boolean).map((f) => `${p.name}:${toPosix(f)}`));
    }
  }
  for (const p of participants.unpinned) {
    if (FULL_SHA.test(before.get(p.name) ?? '')) delta.unconfirmed.set(p.name, `unavailable now (${p.reason})`);
  }
  return delta;
}

function planRecheck({ repoRoot, head, previousPath, features, affected, packRelDir, packStatus, participants }) {
  const text = readTextOrNull(previousPath);
  const affectedRows = affected.flatMap((f) =>
    f.cases.map((c) => ({ key: `Feature: ${f.id}/${c}`, reasons: f.reasons })),
  );

  if (text === null) {
    const cases = [];
    appendMissingAffected(cases, affectedRows, 'previous evidence unreadable; ');
    return {
      previousCommit: null,
      canConfirm: false,
      cannotConfirmReason: 'previous-evidence file is missing or unreadable',
      changedSincePrevious: [],
      cases,
    };
  }

  const parsed = parsePreviousEvidence(text);
  const commitExists = parsed.commit !== null && gitOk(repoRoot, ['cat-file', '-e', `${parsed.commit}^{commit}`]) !== null;

  if (!parsed.commit || !commitExists) {
    const why = !parsed.commit
      ? 'previous-evidence lacks a valid single full Commit stamp'
      : `previous commit ${parsed.commit} not found in git history`;
    const cases = parsed.rows.map((row) => makeRecheckCase(row.criterion, row.result, 'rerun', parsed.commit, null, why));
    appendMissingAffected(cases, affectedRows, `${why}; `);
    return {
      previousCommit: parsed.commit,
      canConfirm: false,
      cannotConfirmReason: why,
      changedSincePrevious: [],
      cases,
    };
  }

  const delta = participantDelta(text, participants);
  const changedSincePrevious = [...gitDiffFiles(repoRoot, parsed.commit, head), ...delta.files];
  const externalPack = packStatus === 'ready' && packRelDir === null;
  const packReadmePath = packRelDir ? toPosix(join(packRelDir, 'README.md')) : null;
  const packScriptsPrefix = packRelDir ? `${toPosix(packRelDir)}/scripts/` : null;
  const runbookChanged = changedSincePrevious.some(
    (f) => f === packReadmePath || (packScriptsPrefix && f.startsWith(packScriptsPrefix)),
  );
  const envChanged = changedSincePrevious.some(isEnvFile);
  const featuresById = new Map(features.map((f) => [f.id, f]));

  const cases = [];
  for (const row of parsed.rows) {
    const originalCommit = extractCarriedForwardSha(row.where, parsed.commit);

    if (row.result === 'fail') {
      cases.push(makeRecheckCase(row.criterion, row.result, 'rerun', originalCommit, null, 'prior failure must be rerun'));
      continue;
    }
    if (row.result === 'gap') {
      cases.push(makeRecheckCase(row.criterion, row.result, 'rerun', originalCommit, null, 'prior gap must be rerun'));
      continue;
    }
    if (row.result === 'not user-visible') {
      const unchanged = changedSincePrevious.length === 0 && delta.unconfirmed.size === 0;
      cases.push(
        makeRecheckCase(
          row.criterion,
          row.result,
          unchanged ? 'carry-forward' : 'rerun',
          originalCommit,
          null,
          unchanged
            ? `unchanged since ${originalCommit}`
            : `code changed since ${parsed.commit}; confirm criterion remains internal-only`,
        ),
      );
      continue;
    }
    if (row.result !== 'evidence') {
      cases.push(
        makeRecheckCase(row.criterion, row.result, 'rerun', originalCommit, null, `unrecognized prior result "${row.result}"`),
      );
      continue;
    }

    const artifact = extractReadableArtifact(row.where, repoRoot, parsed.evidenceDir);
    if (!artifact) {
      cases.push(makeRecheckCase(row.criterion, row.result, 'rerun', originalCommit, null, 'cited evidence artifact is missing or unreadable'));
      continue;
    }
    if (externalPack) {
      cases.push(
        makeRecheckCase(
          row.criterion,
          row.result,
          'rerun',
          originalCommit,
          artifact,
          'verification pack is outside repository history; cannot confirm unchanged expectation or recipe',
        ),
      );
      continue;
    }
    if (runbookChanged) {
      cases.push(makeRecheckCase(row.criterion, row.result, 'rerun', originalCommit, artifact, 'verification pack runbook or helper recipe changed'));
      continue;
    }
    if (envChanged) {
      cases.push(makeRecheckCase(row.criterion, row.result, 'rerun', originalCommit, artifact, 'environment or dependency configuration changed'));
      continue;
    }

    const ref = findReferencedFeatureId(row, featuresById);
    if (ref) {
      const feature = featuresById.get(ref.featureId);
      if (!feature) {
        cases.push(
          makeRecheckCase(row.criterion, row.result, 'rerun', originalCommit, artifact, `feature ${ref.featureId} cannot be confirmed in current pack`),
        );
        continue;
      }
      const repos = featureRepos(feature);
      const changeReasons = [
        ...matchFeatureAgainstDiff(feature, changedSincePrevious, packRelDir),
        ...[...delta.unconfirmed].filter(([name]) => repos.has(name)).map(([name, why]) => `participant ${name} cannot be confirmed: ${why}`),
      ];
      if (changeReasons.length > 0) {
        cases.push(makeRecheckCase(row.criterion, row.result, 'rerun', originalCommit, artifact, changeReasons.join('; ')));
        continue;
      }
      cases.push(
        makeRecheckCase(
          row.criterion,
          row.result,
          'carry-forward',
          originalCommit,
          artifact,
          `expectation, recipe, source paths, shared dependencies, environment, and artifact unchanged since ${originalCommit}`,
        ),
      );
      continue;
    }

    if (changedSincePrevious.length > 0 || delta.unconfirmed.size > 0) {
      cases.push(
        makeRecheckCase(
          row.criterion,
          row.result,
          'rerun',
          originalCommit,
          artifact,
          `cannot confirm unmapped criterion unaffected by changes since ${parsed.commit}`,
        ),
      );
    } else {
      cases.push(
        makeRecheckCase(
          row.criterion,
          row.result,
          'carry-forward',
          originalCommit,
          artifact,
          `no repository changes since ${originalCommit} and artifact readable`,
        ),
      );
    }
  }

  appendMissingAffected(cases, affectedRows);

  return {
    previousCommit: parsed.commit,
    canConfirm: true,
    cannotConfirmReason: null,
    changedSincePrevious,
    cases,
  };
}

/** Repo-relative POSIX path of `absPath` (`''` for the root), or null when it lies outside the repo. */
function repoRelative(repoRoot, absPath) {
  const rel = toPosix(relative(repoRoot, canonicalPath(absPath)));
  return rel.startsWith('..') || posix.isAbsolute(rel) ? null : rel;
}

/** Loads the HEAD map from the working tree, applying the full index checks. */
function loadHeadMap(repoRoot, packConfig) {
  if (!packConfig.path) {
    const reason = packConfig.configured === 'none' ? 'Verification: none' : 'no Verification pointer';
    return { status: 'none', path: null, dir: null, reason };
  }
  const path = canonicalPath(packConfig.path);
  const dir = repoRelative(repoRoot, packConfig.path);
  let findings;
  try {
    ({ findings } = checkPackIndex(packConfig.path));
  } catch (err) {
    findings = [`unreadable pack: ${err.code ?? err.message}`];
  }
  if (findings.length > 0) return { status: 'unreadable', path, dir, reason: findings.join('; ') };
  const snapshot = loadMapSnapshot({
    read: (p) => readTextOrNull(join(packConfig.path, p)),
    dir,
    extractMeta: extractFeatureMetadata,
  });
  return { ...snapshot, path };
}

/** The pack directory `dir` had at `fromSha`, when git detects its README as renamed since then. */
function packRenamedFrom(repoRoot, fromSha, toSha, dir) {
  const readme = dir ? `${dir}/README.md` : 'README.md';
  const out = gitOk(repoRoot, ['diff', '--name-status', '-M', fromSha, toSha]) ?? '';
  for (const line of out.split('\n')) {
    const [status, from, to] = line.split('\t');
    if (status?.startsWith('R') && to === readme) {
      const origin = posix.dirname(from);
      return [origin === '.' ? '' : origin];
    }
  }
  return [];
}

/**
 * Loads the map as it stood at `baseSha`, resolving the `Verification:` pointer from `AGENTS.md` /
 * `CLAUDE.md` at that revision. Without a base pointer it falls back to the explicit
 * `verification-map` path, or the directory git shows that path was renamed from. A pack absent
 * at base means no baseline exists.
 */
function loadBaseMap(repoRoot, baseSha, headSha, explicitMap) {
  const read = gitReader(repoRoot, baseSha);
  if (gitOk(repoRoot, ['cat-file', '-e', `${baseSha}^{commit}`]) === null) {
    return { status: 'unreadable', dir: null, reason: `base commit ${baseSha} is not available` };
  }
  const outsideRepo = (configured) => ({
    status: 'unreadable',
    dir: null,
    configured,
    reason: `pack ${configured} is outside the repository, so its base version cannot be read`,
  });

  let explicitDir = null;
  if (explicitMap !== undefined && explicitMap !== null) {
    const explicit = resolveConfiguredPack(repoRoot, explicitMap);
    if (!explicit.path) return { status: 'none', dir: null, configured: explicit.configured, reason: 'verification-map is none' };
    explicitDir = repoRelative(repoRoot, explicit.path);
    if (explicitDir === null) return outsideRepo(explicit.configured);
  }

  const atBase = inspectVerificationMapConfig(repoRoot, undefined, read);
  if (atBase.configured === 'none') {
    return { status: 'none', dir: null, configured: 'none', reason: 'Verification: none at base' };
  }
  const candidates = [];
  if (atBase.path) {
    const rel = repoRelative(repoRoot, atBase.path);
    if (rel === null) return outsideRepo(atBase.configured);
    candidates.push(rel);
  } else if (explicitDir !== null) {
    candidates.push(explicitDir, ...packRenamedFrom(repoRoot, baseSha, headSha, explicitDir));
  }
  if (candidates.length === 0) {
    return { status: 'none', dir: null, configured: null, reason: 'no Verification pointer at base' };
  }

  const inPack = (dir) => (p) => read(dir ? posix.join(dir, p) : p);
  for (const dir of new Set(candidates)) {
    if (inPack(dir)('README.md') === null) continue;
    const snapshot = loadMapSnapshot({ read: inPack(dir), dir, extractMeta: extractFeatureMetadata });
    return { ...snapshot, configured: dir || '.' };
  }
  const existing = candidates.find((dir) => dir && gitObjectExists(repoRoot, baseSha, dir));
  if (existing !== undefined) {
    return { status: 'unreadable', dir: existing, reason: `README.md missing from pack ${existing} at base` };
  }
  return { status: 'none', dir: null, configured: candidates[0], reason: `pack ${candidates[0] || '.'} absent at base` };
}

/**
 * Where the diff's impact on mapped features is uncertain, returns the wider selections it needs:
 * `{ scope: 'map' }` for every feature, or `{ scope: 'surface', surface }` for one surface.
 */
function uncertainImpact({ head, base, baseCompared, comparison, changedFiles }) {
  const widened = [];
  const envFiles = changedFiles.filter(isEnvFile);
  const homeEnv = envFiles.find((f) => !splitQualified(f).repo);
  if (homeEnv) widened.push({ scope: 'map', reason: `uncertain impact: ${homeEnv} changed (environment or dependency configuration)` });
  for (const file of envFiles) {
    const { repo } = splitQualified(file);
    if (repo && !widened.some((w) => w.repo === repo)) {
      widened.push({ scope: 'repo', repo, reason: `uncertain impact: ${file} changed (environment or dependency configuration)` });
    }
  }
  const packDirs = [...new Set([head.dir, baseCompared ? base.dir : null].filter(Boolean))];
  const helper = changedFiles.find((f) => packDirs.some((dir) => f.startsWith(`${dir}/scripts/`)));
  if (helper) widened.push({ scope: 'map', reason: `uncertain impact: pack helper ${helper} changed` });
  if (head.status === 'ready' && baseCompared) {
    const headSections = surfaceSections(head.readme);
    for (const [surface, text] of surfaceSections(base.readme)) {
      if (headSections.get(surface) !== text) {
        widened.push({ scope: 'surface', surface, reason: `uncertain impact: runbook for surface ${surface} changed` });
      }
    }
  }
  const mapGone = comparison.changes.find((c) => c.kind === 'pointer-disabled' || c.kind === 'map-unreadable');
  if (mapGone) {
    const how = mapGone.kind === 'pointer-disabled' ? 'disabled' : 'unreadable';
    widened.push({ scope: 'map', reason: `HEAD map ${how}; base expectations retained` });
  }
  return widened;
}

/**
 * Selects regression features from the union of both maps: entry points, source paths, shared
 * dependencies and feature files touched by the diff, every feature whose expectation HEAD
 * changed, and wider selections where the diff's impact on mapped features is uncertain.
 */
function selectAffected({ head, base, comparison, changedFiles }) {
  const entries = new Map();
  const headFeatures = head.status === 'ready' ? head.features : [];
  const baseFeatures = base.status === 'ready' && comparison.baseline === 'compared' ? base.features : [];
  const keyOfBase = (id) => comparison.headIdByBaseId.get(id) ?? id;

  const repos = new Map();
  for (const f of headFeatures) {
    entries.set(f.id, { id: f.id, surface: f.surface, file: f.file, baseFile: null, cases: [...f.cases], reasons: [] });
    repos.set(f.id, featureRepos(f));
  }
  for (const f of baseFeatures) {
    const key = keyOfBase(f.id);
    const entry = entries.get(key);
    if (entry) entry.baseFile = f.file;
    else entries.set(key, { id: key, surface: f.surface, file: null, baseFile: f.file, cases: [...f.cases], reasons: [] });
    repos.set(key, new Set([...(repos.get(key) ?? []), ...featureRepos(f)]));
  }
  for (const change of comparison.changes) {
    if (change.kind === 'case-removed') {
      const entry = entries.get(change.feature);
      if (entry && !entry.cases.includes(change.case)) entry.cases.push(change.case);
    }
  }
  if (entries.size === 0) return { affected: [], widened: [] };

  const addReason = (key, reason) => {
    const entry = entries.get(key);
    if (entry && !entry.reasons.includes(reason)) entry.reasons.push(reason);
  };
  const headReasons = new Map();
  for (const f of headFeatures) {
    const reasons = matchFeatureAgainstDiff(f, changedFiles, head.dir);
    headReasons.set(f.id, new Set(reasons));
    for (const r of reasons) addReason(f.id, r);
  }
  for (const f of baseFeatures) {
    const key = keyOfBase(f.id);
    const seen = headReasons.get(key) ?? new Set();
    for (const r of matchFeatureAgainstDiff(f, changedFiles, base.dir)) {
      if (!seen.has(r)) addReason(key, `${r} (base map)`);
    }
  }
  for (const change of comparison.changes) {
    if (change.requiresAuthorization && change.feature) {
      addReason(change.feature, `expectation changed: ${change.kind}${change.case ? ` ${change.case}` : ''}`);
    }
  }

  const widened = uncertainImpact({ head, base, baseCompared: baseFeatures.length > 0, comparison, changedFiles });
  for (const w of widened) {
    for (const entry of entries.values()) {
      const hit = w.scope === 'map' || (w.scope === 'surface' && entry.surface === w.surface) || (w.scope === 'repo' && repos.get(entry.id)?.has(w.repo));
      if (hit) addReason(entry.id, w.reason);
    }
  }

  const affected = [...entries.values()].filter((e) => e.reasons.length > 0);
  return { affected, widened };
}

// ── participants ────────────────────────────────────────────────────────────

/**
 * The participants of a product map run: each line pinned or unpinned with its reason, and every
 * repository the map lists without a line unpinned too. Null for a pack without repositories and no
 * participants input.
 */
function planParticipants(raw, readmeText) {
  const repositories = parseRepositories(readmeText);
  if (raw === undefined && !repositories.found) return null;
  const lines = raw === undefined ? [] : parseParticipants(raw);
  const unknown = lines.find((p) => !repositories.names.includes(p.name));
  if (unknown) throw new Error(`blocked: unknown participant ${unknown.name}`);
  const resolved = lines.map(resolveParticipant);
  return {
    pinned: resolved.filter((p) => p.revision),
    unpinned: [
      ...resolved.filter((p) => !p.revision),
      ...repositories.names.filter((name) => !lines.some((p) => p.name === name)).map((name) => ({ name, reason: 'no participants line' })),
    ],
  };
}

/**
 * Opens one clean detached worktree per resolvable participant in a fresh directory outside every
 * checkout. On a failure it removes what it opened, so nothing is left to release.
 */
function runPin(options) {
  if (!options.participants) throw new Error(USAGE);
  const resolved = parseParticipants(options.participants).map(resolveParticipant);
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'katana-participants-')));
  const pins = [];
  try {
    for (const p of resolved.filter((r) => r.revision)) {
      const worktree = join(dir, p.name);
      execFileSync('git', ['worktree', 'add', '--quiet', '--detach', worktree, p.revision], { cwd: p.repo, stdio: 'ignore' });
      pins.push({ name: p.name, repo: p.repo, revision: p.revision, worktree });
    }
  } catch (error) {
    removePins(dir, pins);
    throw new Error(`pin failed, nothing pinned: ${error.message}`);
  }
  writeFileSync(join(dir, 'pins.json'), `${JSON.stringify(pins, null, 2)}\n`, 'utf8');
  return { dir, pins, unpinned: resolved.filter((r) => !r.revision) };
}

/** Removes each pinned worktree and then `dir`; returns the worktrees git could not remove. */
function removePins(dir, pins) {
  const failed = pins.filter((pin) => spawnSync('git', ['worktree', 'remove', '--force', pin.worktree], { cwd: pin.repo }).status !== 0);
  rmSync(dir, { recursive: true, force: true });
  for (const pin of pins) spawnSync('git', ['worktree', 'prune'], { cwd: pin.repo });
  return failed.map((pin) => pin.worktree);
}

function readPins(dir) {
  const text = readTextOrNull(join(dir, 'pins.json'));
  if (text === null) throw new Error(`unreadable pins: ${join(dir, 'pins.json')}`);
  return JSON.parse(text);
}

/** Removes the pinned worktrees and their directory; the participants' own checkouts are untouched. */
function runRelease(options) {
  if (!options.pins) throw new Error(USAGE);
  const pins = readPins(options.pins);
  const failed = removePins(options.pins, pins);
  if (failed.length > 0) throw new Error(`release incomplete: ${failed.join(', ')}`);
  return `released: ${pins.length}`;
}

/** Each pinned worktree still at its revision with no changes. */
function changedPins(dir) {
  return readPins(dir)
    .filter((pin) => gitOk(pin.worktree, ['rev-parse', 'HEAD']) !== pin.revision || gitOk(pin.worktree, ['status', '--porcelain']) !== '')
    .map((pin) => `participant ${pin.name} changed: ${pin.worktree}`);
}

// ── integrated plan from a build handoff ────────────────────────────────────

function readHandoff(path) {
  const text = readTextOrNull(path);
  if (text === null) throw new Error('blocked: missing handoff');
  try {
    return parseHandoff(text);
  } catch (error) {
    throw new Error(`blocked: handoff mismatch: ${error.message}`);
  }
}

/**
 * Pins every repo of a handoff from `participants`: each changed repo exactly at its head and each
 * unchanged one at its revision, or unpinned with a reason (an unavailable dependency becomes gaps);
 * a map repository the handoff does not name is unpinned too. Also returns each changed repo's
 * diff as repo-qualified files.
 */
function planHandoffParticipants(raw, handoff, readmeText) {
  const lines = raw === undefined ? [] : parseParticipants(raw);
  const named = [...handoff.changed.map((r) => r.repo), ...handoff.unchanged.map((r) => r.repo)];
  const unknown = lines.find((p) => !named.includes(p.name));
  if (unknown) throw new Error(`blocked: unknown participant ${unknown.name}`);
  const mismatch = (why) => new Error(`blocked: handoff mismatch: ${why}`);
  const byName = new Map(lines.map((p) => [p.name, resolveParticipant(p)]));
  const pinned = [];
  const unpinned = [];
  const changedFiles = [];

  for (const repo of handoff.changed) {
    const p = byName.get(repo.repo);
    if (!p) throw mismatch(`${repo.repo} not pinned`);
    if (!p.revision) throw mismatch(`${repo.repo} not pinned (${p.reason})`);
    if (p.revision !== repo.head) throw mismatch(`${repo.repo} pinned at ${p.revision}, handoff head ${repo.head}`);
    const out = gitOk(p.repo, ['diff', '--name-only', repo.base, repo.head]);
    if (out === null) throw mismatch(`${repo.repo} base ${repo.base} not in ${p.repo}`);
    changedFiles.push(...out.split('\n').filter(Boolean).map((f) => `${repo.repo}:${toPosix(f)}`));
  }
  for (const repo of handoff.unchanged) {
    const p = byName.get(repo.repo);
    const handed = /^unavailable: (.+)$/.exec(repo.revision);
    if (handed) {
      // The build worker had no revision to hand off, so nothing here can stand in for it.
      byName.delete(repo.repo);
      unpinned.push({ name: repo.repo, reason: handed[1] });
    } else if (!p) unpinned.push({ name: repo.repo, reason: 'no participants line' });
    else if (!p.revision) unpinned.push({ name: repo.repo, reason: p.reason });
    else if (p.revision !== repo.revision) throw mismatch(`${repo.repo} pinned at ${p.revision}, handoff revision ${repo.revision}`);
  }
  for (const line of lines) {
    const p = byName.get(line.name);
    if (p?.revision) pinned.push(p);
  }
  const listed = readmeText === null ? [] : parseRepositories(readmeText).names;
  for (const name of listed.filter((n) => !named.includes(n))) unpinned.push({ name, reason: 'not in the handoff' });
  return { participants: { pinned, unpinned }, changedFiles };
}

function runFeaturesOnlyPlan(options, repoRoot) {
  if (
    options.criteria !== undefined ||
    options.approvals !== undefined ||
    options['checks-report'] !== undefined ||
    options['previous-evidence'] !== undefined ||
    options.handoff !== undefined
  ) {
    throw new Error('blocked: invalid mode');
  }
  if (!options.evidence || !options.evidence.trim()) {
    throw new Error('blocked: invalid mode');
  }
  if (options.features === undefined || !options.features.trim()) {
    throw new Error('blocked: invalid mode');
  }

  const packDir = resolveVerificationMap(repoRoot, options['verification-map']);
  if (!packDir) {
    throw new Error('blocked: invalid mode');
  }
  const readmeText = readTextOrNull(join(packDir, 'README.md'));
  if (readmeText === null) {
    throw new Error('blocked: invalid mode');
  }

  const collision = checkPortCollisions(options, packDir);
  if (collision) {
    throw new Error(`blocked: ${collision}`);
  }

  if (dirtyFilesOutsidePorts(repoRoot, [options.output, options.evidence]).length > 0) {
    throw new Error('blocked: uncommitted changes');
  }

  const parsed = parsePackIndex(readmeText);
  if (!parsed.found) {
    throw new Error('blocked: invalid mode');
  }
  const participants = planParticipants(options.participants, readmeText);

  const byId = new Map();
  const ordered = [];
  for (const entry of parsed.entries) {
    if (byId.has(entry.id)) continue;
    const [pathPart] = entry.target.split('#');
    const absFile = resolve(packDir, pathPart);
    const feature = {
      id: entry.id,
      surface: entry.surface,
      summary: entry.summary,
      file: toPosix(relative(packDir, absFile)),
      absFile,
    };
    byId.set(entry.id, feature);
    ordered.push(feature);
  }

  const rawSelection = options.features.trim();
  let selected;
  if (rawSelection === 'all') {
    if (ordered.length === 0) throw new Error('blocked: invalid mode');
    selected = ordered;
  } else {
    const tokens = rawSelection.split(',').map((t) => t.trim());
    if (tokens.length === 0 || tokens.some((t) => !t)) {
      throw new Error('blocked: invalid mode');
    }
    const seen = new Set();
    selected = [];
    for (const id of tokens) {
      if (seen.has(id)) continue;
      seen.add(id);
      const feature = byId.get(id);
      if (!feature) {
        throw new Error(`blocked: unknown feature ${id}`);
      }
      selected.push(feature);
    }
  }

  const plannedFeatures = selected.map((f) => {
    const featureText = readTextOrNull(f.absFile);
    if (featureText === null) {
      throw new Error('blocked: invalid mode');
    }
    return {
      id: f.id,
      surface: f.surface,
      summary: f.summary,
      file: f.file,
      cases: extractCaseIds(featureText),
    };
  });

  return {
    head: gitHead(repoRoot),
    pack: canonicalPath(packDir),
    features: plannedFeatures,
    ...(participants ? { participants } : {}),
  };
}

function runIssuePlan(options, repoRoot, mode) {
  const integrated = options.handoff !== undefined;
  if (options.features !== undefined || (options.participants !== undefined && !integrated)) {
    throw new Error('blocked: invalid mode');
  }
  if (integrated && (mode !== 'e2e-only' || options.base !== undefined)) {
    throw new Error('blocked: invalid mode');
  }
  if (options['previous-evidence'] !== undefined && (!options.evidence || !options.evidence.trim())) {
    throw new Error('blocked: invalid mode');
  }
  if (mode === 'e2e-only' && (!options.evidence || !options.evidence.trim())) {
    throw new Error('blocked: invalid mode');
  }

  const handoff = integrated ? readHandoff(options.handoff) : null;
  const explicitMap = options['verification-map'] ?? handoff?.map?.path;
  const packConfig = inspectVerificationMapConfig(repoRoot, explicitMap);
  const collision = checkPortCollisions(options, packConfig.path);
  if (collision) {
    throw new Error(`blocked: ${collision}`);
  }

  if (dirtyFilesOutsidePorts(repoRoot, [options.output, options.evidence]).length > 0) {
    throw new Error('blocked: uncommitted changes');
  }

  const head = gitHead(repoRoot);
  let baseRef;
  let baseSha;
  if (handoff?.map) {
    if (head !== handoff.map.candidate) {
      throw new Error(`blocked: handoff mismatch: ${handoff.map.repo} at ${head}, map candidate ${handoff.map.candidate}`);
    }
    if (gitOk(repoRoot, ['cat-file', '-e', `${handoff.map.base}^{commit}`]) === null) {
      throw new Error(`blocked: handoff mismatch: map base ${handoff.map.base} not in this checkout`);
    }
    [baseRef, baseSha] = [handoff.map.base, handoff.map.base];
  } else if (handoff) {
    [baseRef, baseSha] = ['HEAD', head];
  } else {
    ({ baseRef, baseSha } = resolveBase(repoRoot, options.base));
  }
  const changedFiles = gitDiffFiles(repoRoot, baseSha, head);
  let participants = null;
  if (handoff) {
    const readme = packConfig.path ? readTextOrNull(join(packConfig.path, 'README.md')) : null;
    const planned = planHandoffParticipants(options.participants, handoff, readme);
    participants = planned.participants;
    changedFiles.push(...planned.changedFiles);
  }

  const headMap = loadHeadMap(repoRoot, packConfig);
  const pack = { status: headMap.status, path: headMap.path, configured: packConfig.configured, reason: headMap.reason ?? null };
  const features = headMap.status === 'ready' ? headMap.features.map(({ caseDetails, ...f }) => f) : [];
  const packRelDir = headMap.status === 'ready' ? headMap.dir : null;

  const baseMap = loadBaseMap(repoRoot, baseSha, head, explicitMap);
  const comparison = compareMaps(baseMap, headMap);
  const { affected, widened } = selectAffected({ head: headMap, base: baseMap, comparison, changedFiles });

  const recheck = options['previous-evidence']
    ? planRecheck({
        repoRoot,
        head,
        previousPath: options['previous-evidence'],
        features,
        affected,
        packRelDir,
        packStatus: pack.status,
        participants,
      })
    : null;

  return {
    mode,
    head,
    baseRef,
    baseSha,
    changedFiles,
    pack,
    baseMap: { status: baseMap.status, path: baseMap.dir ?? null, configured: baseMap.configured ?? null, reason: baseMap.reason ?? null },
    mapComparison: { baseline: comparison.baseline, reason: comparison.reason, changes: comparison.changes },
    widened,
    features,
    affected,
    recheck,
    ...(handoff
      ? {
          handoff: { map: handoff.map, changed: handoff.changed.map(({ repo, base, head: h }) => ({ repo, base, head: h })), unchanged: handoff.unchanged },
          participants,
        }
      : {}),
  };
}

function runPlan(options, cwd) {
  if (!options.output || !options.output.trim()) {
    throw new Error('blocked: missing output');
  }
  const mode = (options.mode ?? 'combined').trim();
  if (!VALID_MODES.has(mode)) {
    throw new Error('blocked: invalid mode');
  }
  const repoRoot = repoRootOf(cwd);
  if (mode === 'features-only') {
    return runFeaturesOnlyPlan(options, repoRoot);
  }
  return runIssuePlan(options, repoRoot, mode);
}

function runConfirm(options, cwd) {
  if (!options.head || !options.output) {
    throw new Error(USAGE);
  }
  const repoRoot = repoRootOf(cwd);
  const currentHead = gitHead(repoRoot);
  if (currentHead !== options.head.trim()) {
    throw new Error('blocked: uncommitted changes');
  }
  if (dirtyFilesOutsidePorts(repoRoot, [options.output, options.evidence]).length > 0) {
    throw new Error('blocked: uncommitted changes');
  }
  const pins = options.pins ? changedPins(options.pins) : [];
  if (pins.length > 0) {
    throw new Error(['blocked: uncommitted changes', ...pins].join('\n'));
  }
  return `ok: clean at ${currentHead}`;
}

function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(OPTIONS.map((name) => [name, { type: 'string', multiple: name === 'approvals' }])),
  });
  const command = positionals[0];
  try {
    if (command === 'plan') {
      console.log(JSON.stringify(runPlan(options, process.cwd()), null, 2));
    } else if (command === 'confirm') {
      console.log(runConfirm(options, process.cwd()));
    } else if (command === 'pin') {
      console.log(JSON.stringify(runPin(options), null, 2));
    } else if (command === 'release') {
      console.log(runRelease(options));
    } else {
      console.error(USAGE);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
