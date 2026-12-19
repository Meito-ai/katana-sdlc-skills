import { scenarioFingerprint, scenarioInputs, upstreamLockEntries } from './selector.js';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';

export const DEFAULT_HARNESS_FILES = Object.freeze([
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

  const { paths, upstream } = scenarioInputs(scenario ?? {}, repoRoot);
  const rawPaths = [...paths, ...(harnessFiles ?? [])];
  const pins = {};
  if (upstream.length) {
    const lock = repoRoot && resolve(repoRoot, 'apm.lock.yaml');
    const entries = lock && existsSync(lock) && upstreamLockEntries(readFileSync(lock, 'utf8'));
    for (const name of upstream) {
      const pin = entries && entries.get(name);
      if (!pin || !/(resolved_commit|content_hash)=\S+/.test(pin)) unknownInputs.push(`apm.lock.yaml:${name}`);
      else pins[name] = pin;
    }
  }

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
    version: 2,
    pins,
    definition: createHash('sha256').update(scenarioFingerprint(scenario)).digest('hex'),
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
export function lookupCachedEvidence({ cacheDir, fingerprint, requiredTrials = 1, expected, allowReuse = true } = {}) {
  if (!allowReuse || !cacheDir || !fingerprint) return null;
  const filePath = recordPath(cacheDir, fingerprint);
  if (!existsSync(filePath)) return null;

  let record;
  try {
    record = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }

  if (!expected || record?.fingerprint !== fingerprint || record.status !== 'pass') return null;
  const { digest, ...content } = record;
  if (digest !== createHash('sha256').update(JSON.stringify(content)).digest('hex')) return null;
  if (!/^[a-f0-9]{40}$|^[a-f0-9]{64}$/.test(record.originalCommit) || typeof record.recordedAt !== 'string' ||
      !Number.isFinite(Date.parse(record.recordedAt)) || new Date(record.recordedAt).toISOString() !== record.recordedAt) return null;
  for (const field of ['scenarioId', 'runner', 'model', 'cliVersion', 'isolation', 'runnerConfig', 'riskPolicy']) {
    if (!expected[field] || !isDeepStrictEqual(record[field], expected[field])) return null;
  }
  if (record.resolvedModel !== expected.model || requiredTrials !== expected.riskPolicy.trials) return null;
  if (!Array.isArray(record.trials) || record.trials.length !== requiredTrials) return null;
  for (const [index, trial] of record.trials.entries()) {
    if (trial?.trial !== index + 1 || trial.status !== 'pass' || trial.error) return null;
    const attempts = trial.attempts;
    if (!Array.isArray(attempts) || ![1, 2].includes(attempts.length)) return null;
    if (attempts.length === 2 && (attempts[0]?.attempt !== 1 || attempts[0].status !== 'provider-error' || !attempts[0].retryable)) return null;
    const last = attempts.at(-1);
    if (last?.attempt !== attempts.length || last.status !== 'pass' || last.error || last.resolvedModel !== expected.model) return null;
    const { steps, trace, externalOps } = last.observation ?? {};
    if (!Array.isArray(trace) || trace.length !== last.traceCount ||
        !Array.isArray(externalOps) || externalOps.length !== last.externalOpsCount ||
        !Array.isArray(steps) || steps.length !== (expected.stepCount ?? 1) ||
        steps.some(step => !step?.skill || typeof step.reply !== 'string' || step.resolvedModel !== expected.model)) return null;
  }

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
  const digest = createHash('sha256').update(JSON.stringify(record)).digest('hex');
  const tmp = filePath + '.tmp';
  writeFileSync(tmp, JSON.stringify({ ...record, digest }) + '\n', { mode: 0o600 });
  renameSync(tmp, filePath);
  return filePath;
}
