#!/usr/bin/env node

// Deterministic preflight, pack resolution, feature selection, affected-journey detection,
// recheck planning, and post-run cleanliness checks for `verify-change`.

import { execFileSync, spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { checkPackIndex, linesOutsideFences, parsePackIndex, stripTicks, toPosix } from './check-pack-index.mjs';

const USAGE = `usage:
  feature-plan.mjs plan --mode <mode> --output <path> [--base <ref>] [--evidence <dir>] [--verification-map <dir>] [--features <ids|all>] [--criteria <text|path>] [--checks-report <path>] [--previous-evidence <path>]
  feature-plan.mjs confirm --head <sha> --output <path> [--evidence <dir>]`;

const OPTIONS = [
  'mode',
  'base',
  'output',
  'evidence',
  'verification-map',
  'features',
  'criteria',
  'checks-report',
  'previous-evidence',
  'head',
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
 */
export function inspectVerificationMapConfig(repoRoot, explicitMap) {
  if (explicitMap !== undefined && explicitMap !== null) {
    return resolveConfiguredPack(repoRoot, explicitMap);
  }

  for (const file of ['AGENTS.md', 'CLAUDE.md']) {
    const text = readTextOrNull(join(repoRoot, file));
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
  let inCases = false;
  const cases = [];

  for (const { line } of linesOutsideFences(featureMarkdown)) {
    if (!inCases) {
      if (/^##\s+Cases[ \t]*$/i.test(line)) inCases = true;
      continue;
    }
    if (/^#{1,2}\s+/.test(line)) break;
    const m = /^###\s+(.+?)\s*#*$/.exec(line);
    if (m) {
      const id = stripTicks(m[1]);
      if (id) cases.push(id);
    }
  }
  return cases;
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
      for (const token of entryPointPathTokens(ep)) {
        if (pathMatchesChanged(token, changed)) {
          add(`entry point ${changed} changed`);
        }
      }
    }
  }

  return reasons;
}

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
  if (options.criteria && existsSync(options.criteria) && statSync(options.criteria).isFile()) {
    inputPaths.push(['criteria', options.criteria]);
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

function planRecheck({ repoRoot, head, previousPath, features, affected, packRelDir, packStatus }) {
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

  const changedSincePrevious = gitDiffFiles(repoRoot, parsed.commit, head);
  const externalPack = packStatus === 'ready' && packRelDir === null;
  const packReadmePath = packRelDir ? toPosix(join(packRelDir, 'README.md')) : null;
  const packScriptsPrefix = packRelDir ? `${toPosix(packRelDir)}/scripts/` : null;
  const runbookChanged = changedSincePrevious.some(
    (f) => f === packReadmePath || (packScriptsPrefix && f.startsWith(packScriptsPrefix)),
  );
  const envChanged = changedSincePrevious.some((f) => ENV_FILE_PATTERNS.some((re) => re.test(f)));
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
      const unchanged = changedSincePrevious.length === 0;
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
      const changeReasons = matchFeatureAgainstDiff(feature, changedSincePrevious, packRelDir);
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

    if (changedSincePrevious.length > 0) {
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

function runFeaturesOnlyPlan(options, repoRoot) {
  if (options.criteria !== undefined || options['checks-report'] !== undefined || options['previous-evidence'] !== undefined) {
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
  };
}

function runIssuePlan(options, repoRoot, mode) {
  if (options.features !== undefined) {
    throw new Error('blocked: invalid mode');
  }
  if (options['previous-evidence'] !== undefined && (!options.evidence || !options.evidence.trim())) {
    throw new Error('blocked: invalid mode');
  }
  if (mode === 'e2e-only' && (!options.evidence || !options.evidence.trim())) {
    throw new Error('blocked: invalid mode');
  }

  const packConfig = inspectVerificationMapConfig(repoRoot, options['verification-map']);
  const collision = checkPortCollisions(options, packConfig.path);
  if (collision) {
    throw new Error(`blocked: ${collision}`);
  }

  if (dirtyFilesOutsidePorts(repoRoot, [options.output, options.evidence]).length > 0) {
    throw new Error('blocked: uncommitted changes');
  }

  const head = gitHead(repoRoot);
  const { baseRef, baseSha } = resolveBase(repoRoot, options.base);
  const changedFiles = gitDiffFiles(repoRoot, baseSha, head);

  let pack = {
    status: 'none',
    path: null,
    configured: packConfig.configured,
    reason: null,
  };
  let features = [];
  let affected = [];
  let packRelDir = null;

  if (packConfig.path) {
    const canonicalPack = canonicalPath(packConfig.path);
    let checked;
    try {
      checked = checkPackIndex(packConfig.path);
    } catch (err) {
      checked = { findings: [`unreadable pack: ${err.code ?? err.message}`], features: [] };
    }
    const { findings, features: indexed } = checked;
    if (findings.length > 0) {
      pack = {
        status: 'unreadable',
        path: canonicalPack,
        configured: packConfig.configured,
        reason: findings.join('; '),
      };
    } else {
      const loaded = [];
      let readErr = null;
      for (const f of indexed) {
        const text = readTextOrNull(f.absFile);
        if (text === null) {
          readErr = `unreadable feature file: ${f.file}`;
          break;
        }
        const meta = extractFeatureMetadata(text);
        loaded.push({
          id: f.id,
          surface: f.surface,
          summary: f.summary,
          file: f.file,
          entryPoints: meta.entryPoints,
          sourcePaths: meta.sourcePaths,
          sharedDependencies: meta.sharedDependencies,
          cases: extractCaseIds(text),
        });
      }
      if (readErr) {
        pack = {
          status: 'unreadable',
          path: canonicalPack,
          configured: packConfig.configured,
          reason: readErr,
        };
      } else {
        pack = {
          status: 'ready',
          path: canonicalPack,
          configured: packConfig.configured,
          reason: null,
        };
        features = loaded;
        const rel = toPosix(relative(repoRoot, canonicalPack));
        packRelDir = rel.startsWith('..') ? null : rel;
        for (const f of features) {
          const reasons = matchFeatureAgainstDiff(f, changedFiles, packRelDir);
          if (reasons.length > 0) {
            affected.push({
              id: f.id,
              surface: f.surface,
              file: f.file,
              cases: f.cases,
              reasons,
            });
          }
        }
      }
    }
  }

  const recheck = options['previous-evidence']
    ? planRecheck({
        repoRoot,
        head,
        previousPath: options['previous-evidence'],
        features,
        affected,
        packRelDir,
        packStatus: pack.status,
      })
    : null;

  return {
    mode,
    head,
    baseRef,
    baseSha,
    changedFiles,
    pack,
    features,
    affected,
    recheck,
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
  return `ok: clean at ${currentHead}`;
}

function main() {
  const { values: options, positionals } = parseArgs({
    allowPositionals: true,
    options: Object.fromEntries(OPTIONS.map((name) => [name, { type: 'string' }])),
  });
  const command = positionals[0];
  try {
    if (command === 'plan') {
      console.log(JSON.stringify(runPlan(options, process.cwd()), null, 2));
    } else if (command === 'confirm') {
      console.log(runConfirm(options, process.cwd()));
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
