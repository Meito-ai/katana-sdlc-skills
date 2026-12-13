import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';

export const DEFAULT_HARNESS_FILES = Object.freeze([
  'eval/assertions.js',
  'eval/cache.js',
  'eval/cli.js',
  'eval/policy.js',
  'eval/runner.js',
  'eval/scenarios.js',
  'eval/selector.js',
  'eval/workspace.js',
]);

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

/** Strips only the version metadata from `package.json` or `apm.yml` so version-only releases keep identical fingerprints. */
function normalizeManifestContent(relPath, content) {
  const base = posix.basename(relPath);
  if (base === 'package.json') {
    try {
      const parsed = JSON.parse(content);
      delete parsed.version;
      return stableStringify(parsed);
    } catch {
      return content;
    }
  }
  if (base === 'apm.yml') {
    return content.replace(/^version:\s*[^\r\n]*\r?\n?/m, '');
  }
  return content;
}

function expandPath(repoRoot, relPath) {
  const normalized = String(relPath).replaceAll('\\', '/').replace(/\/+$/, '');
  const fullPath = resolve(repoRoot, normalized);
  if (!existsSync(fullPath)) return null;
  const stats = statSync(fullPath);
  if (stats.isFile()) return [normalized];
  if (!stats.isDirectory()) return null;

  const files = [];
  const walk = (dirRel) => {
    const entries = readdirSync(resolve(repoRoot, dirRel), { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      const childRel = posix.join(dirRel, entry.name);
      if (entry.isDirectory()) walk(childRel);
      else if (entry.isFile()) files.push(childRel);
    }
  };
  walk(normalized);
  return files;
}

/**
 * Computes a SHA-256 content fingerprint covering every scenario dependency,
 * harness file, isolation setting, risk policy, model, CLI version, and runner config.
 * Unknown or unreadable inputs invalidate reuse (`fingerprint: null`).
 */
export function computeScenarioFingerprint({
  scenario,
  repoRoot,
  runner,
  model,
  cliVersion,
  isolation,
  riskPolicy,
  runnerConfig = {},
  harnessFiles = DEFAULT_HARNESS_FILES,
} = {}) {
  const unknownInputs = [];
  if (!scenario?.id) unknownInputs.push('scenario.id');
  if (!repoRoot) unknownInputs.push('repoRoot');
  if (!runner || runner === 'unknown') unknownInputs.push('runner');
  if (!model || model === 'unknown') unknownInputs.push('model');
  if (!cliVersion || cliVersion === 'unknown') unknownInputs.push('cliVersion');
  if (!isolation || typeof isolation !== 'object' || !isolation.mode) unknownInputs.push('isolation');
  if (!riskPolicy || typeof riskPolicy !== 'object' || !riskPolicy.trials) unknownInputs.push('riskPolicy');

  const rawPaths = [
    ...(scenario?.dependencies ?? []),
    ...(scenario?.fixtures ?? []),
    ...(harnessFiles ?? []),
  ];

  const uniqueFiles = new Set();
  for (const rel of rawPaths) {
    if (!rel) continue;
    const expanded = repoRoot ? expandPath(repoRoot, rel) : null;
    if (!expanded || expanded.length === 0) {
      unknownInputs.push(`dependency:${rel}`);
      continue;
    }
    for (const file of expanded) uniqueFiles.add(file);
  }

  if (unknownInputs.length > 0) {
    return { fingerprint: null, unknownInputs: [...new Set(unknownInputs)].sort(), inputs: null };
  }

  const hash = createHash('sha256');
  const metadata = {
    version: 1,
    scenarioId: scenario.id,
    suite: scenario.suite ?? 'mandatory',
    risk: scenario.risk ?? 'standard',
    runner,
    model,
    cliVersion: String(cliVersion).trim(),
    isolation,
    riskPolicy,
    runnerConfig,
  };
  hash.update(`meta:${stableStringify(metadata)}\n`);

  const sortedFiles = [...uniqueFiles].sort();
  for (const rel of sortedFiles) {
    const raw = readFileSync(resolve(repoRoot, rel), 'utf8');
    const normalized = normalizeManifestContent(rel, raw);
    const fileHash = createHash('sha256').update(normalized).digest('hex');
    hash.update(`file:${rel}:${fileHash}\n`);
  }

  return {
    fingerprint: hash.digest('hex'),
    unknownInputs: [],
    inputs: {
      fileCount: sortedFiles.length,
      files: sortedFiles,
      metadata,
    },
  };
}

function recordPath(cacheDir, fingerprint) {
  return join(cacheDir, `${fingerprint}.json`);
}

/**
 * Looks up a complete passing evidence record for an exact content fingerprint.
 * Returns `null` if reuse is disabled, fingerprint is invalid, or the cached evidence is incomplete/failing.
 */
export function lookupCachedEvidence({ cacheDir, fingerprint, requiredTrials = 1, allowReuse = true } = {}) {
  if (!allowReuse || !cacheDir || !fingerprint) return null;
  const filePath = recordPath(cacheDir, fingerprint);
  if (!existsSync(filePath)) return null;

  let record;
  try {
    record = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }

  if (!record || record.fingerprint !== fingerprint) return null;
  if (record.status !== 'pass') return null;
  if (!record.originalCommit || !record.recordedAt || !record.cliVersion || !record.model) return null;
  if (!Array.isArray(record.trials) || record.trials.length < requiredTrials) return null;
  if (!record.trials.every((trial) => trial?.status === 'pass')) return null;

  return {
    ...record,
    reused: true,
    provenance: {
      originalCommit: record.originalCommit,
      recordedAt: record.recordedAt,
      fingerprint: record.fingerprint,
      cliVersion: record.cliVersion,
      model: record.model,
      resolvedModel: record.resolvedModel ?? record.model,
      trialCount: record.trials.length,
    },
  };
}

/** Persists an evidence record keyed by content fingerprint. Only complete passing records are reusable on lookup. */
export function writeCachedEvidence({ cacheDir, record } = {}) {
  if (!cacheDir || !record?.fingerprint) return null;
  mkdirSync(cacheDir, { recursive: true });
  const filePath = recordPath(cacheDir, record.fingerprint);
  writeFileSync(filePath, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  return filePath;
}
