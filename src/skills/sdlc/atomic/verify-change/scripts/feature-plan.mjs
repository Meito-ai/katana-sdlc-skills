#!/usr/bin/env node

// Deterministic preflight, pack resolution, feature selection, and post-run cleanliness
// checks for `verify-change` in `features-only` mode.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { linesOutsideFences, parsePackIndex, stripTicks, toPosix } from './check-pack-index.mjs';

const USAGE = `usage:
  feature-plan.mjs plan --mode <mode> --output <path> [--evidence <dir>] [--verification-map <dir>] [--features <ids|all>] [--criteria <text|path>] [--checks-report <path>] [--previous-evidence <path>]
  feature-plan.mjs confirm --head <sha> --output <path> [--evidence <dir>]`;

const OPTIONS = [
  'mode',
  'output',
  'evidence',
  'verification-map',
  'features',
  'criteria',
  'checks-report',
  'previous-evidence',
  'head',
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

/**
 * Resolves the verification pack path:
 * 1. Explicit `explicitMap` wins.
 * 2. Otherwise `Verification:` under `### Implementation` in the katana block of `AGENTS.md`, then `CLAUDE.md`.
 * 3. Absent or `none` yields `null`.
 */
export function resolveVerificationMap(repoRoot, explicitMap) {
  if (explicitMap !== undefined && explicitMap !== null) {
    const trimmed = String(explicitMap).trim();
    if (!trimmed || /^none$/i.test(trimmed)) return null;
    return resolve(repoRoot, trimmed);
  }

  for (const file of ['AGENTS.md', 'CLAUDE.md']) {
    const text = readTextOrNull(join(repoRoot, file));
    if (text === null) continue;
    const impl = extractKatanaImplementation(text);
    if (!impl) continue;
    const match = /^Verification:[ \t]*(.+)$/m.exec(impl);
    if (!match) continue;
    const raw = stripTicks(match[1].trim().replace(/\.$/, '').trim());
    if (!raw || /^none$/i.test(raw)) return null;
    return resolve(repoRoot, raw);
  }
  return null;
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

function repoRootOf(cwd) {
  return realpathSync(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8' }).trim());
}

function gitHead(repoRoot) {
  return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' }).trim();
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
  if (pathsOverlap(options.output, options.evidence)) {
    return 'output overwrites evidence';
  }
  for (const port of [options.output, options.evidence]) {
    if (pathsOverlap(port, packDir)) {
      return 'output overwrites verification-map';
    }
  }
  return null;
}

function runPlan(options, cwd) {
  if (!options.output || !options.output.trim()) {
    throw new Error('blocked: missing output');
  }
  const mode = (options.mode ?? 'combined').trim();
  if (mode !== 'features-only') {
    throw new Error('blocked: invalid mode');
  }
  if (options.criteria !== undefined || options['checks-report'] !== undefined || options['previous-evidence'] !== undefined) {
    throw new Error('blocked: invalid mode');
  }
  if (!options.evidence || !options.evidence.trim()) {
    throw new Error('blocked: invalid mode');
  }
  if (options.features === undefined || !options.features.trim()) {
    throw new Error('blocked: invalid mode');
  }

  const repoRoot = repoRootOf(cwd);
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
