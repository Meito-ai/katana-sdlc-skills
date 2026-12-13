import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';

const ATOMIC_SKILL_PATH = /^src\/skills\/sdlc\/atomic\/([^/]+)\//;

const EXECUTION_SEMANTICS_FILES = new Set(['eval/runner.js', 'eval/workspace.js']);
const SHARED_HARNESS_FILES = new Set(['eval/cli.js', 'eval/selector.js', 'eval/cache.js', 'eval/policy.js']);
const GRADER_FILES = new Set(['eval/assertions.js', 'eval/scenarios.js']);

const ALWAYS_IGNORED_PREFIXES = [
  'docs/',
  '.changeset/',
  '.claude-plugin/',
  '.github/',
];

const ALWAYS_IGNORED_EXACT = new Set([
  'README.md',
  'CHANGELOG.md',
  'AGENTS.md',
  'CLAUDE.md',
  'LICENSE',
]);

function normalizePath(raw) {
  return String(raw ?? '').trim().replaceAll('\\', '/').replace(/^\.\//, '');
}

function stableJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`)
    .join(',')}}`;
}

function stripVersionFromPackageJson(text) {
  const parsed = JSON.parse(text);
  delete parsed.version;
  if (parsed.packages && typeof parsed.packages === 'object' && parsed.packages['']) {
    const rootPkg = { ...parsed.packages[''] };
    delete rootPkg.version;
    parsed.packages = { ...parsed.packages, '': rootPkg };
  }
  return stableJson(parsed);
}

function stripVersionFromApmYml(text) {
  return text.replace(/^version:\s*[^\r\n]*\r?\n?/m, '');
}

function readBaseFile(repoRoot, baseRef, file) {
  try {
    return execFileSync('git', ['show', `${baseRef}:${file}`], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    return null;
  }
}

/**
 * Returns true only when a `package.json`, `package-lock.json`, or `apm.yml` edit
 * changes nothing except the package version field. Fails closed (`false`) if diff cannot be verified.
 */
export function isVersionOnlyManifestChange({ repoRoot, baseRef, file } = {}) {
  const rel = normalizePath(file);
  const base = posix.basename(rel);
  if (base !== 'package.json' && base !== 'package-lock.json' && base !== 'apm.yml') return false;
  if (!repoRoot || !baseRef) return false;

  const fullPath = resolve(repoRoot, rel);
  if (!existsSync(fullPath)) return false;
  const before = readBaseFile(repoRoot, baseRef, rel);
  if (before === null) return false;
  const after = readFileSync(fullPath, 'utf8');

  try {
    if (base === 'apm.yml') {
      return stripVersionFromApmYml(before) === stripVersionFromApmYml(after) && before !== after;
    }
    return stripVersionFromPackageJson(before) === stripVersionFromPackageJson(after) && before !== after;
  } catch {
    return false;
  }
}

function isVersionOnlyApmLockChange({ repoRoot, baseRef, file }) {
  const rel = normalizePath(file);
  if (rel !== 'apm.lock.yaml') return false;
  if (!repoRoot || !baseRef) return false;
  const fullPath = resolve(repoRoot, rel);
  if (!existsSync(fullPath)) return false;
  const before = readBaseFile(repoRoot, baseRef, rel);
  if (before === null) return false;
  const after = readFileSync(fullPath, 'utf8');
  // Strip version/content_hash only inside local-path skill blocks; upstream tags, commits, and subsets remain compared.
  const normalizeLocalOnly = (text) => {
    let inLocal = false;
    return text
      .split(/\r?\n/)
      .map((line) => {
        if (/^\s*-\s+repo_url:\s*_local\b/.test(line) || /^\s*source:\s*\.\/src\/skills\//.test(line)) {
          inLocal = true;
          return line;
        }
        if (/^\s*-\s+/.test(line) && !/^\s*-\s+/.test(line.slice(2))) {
          inLocal = false;
        }
        if (inLocal && /^(\s*(?:version|content_hash):\s*).+$/.test(line)) {
          return line.replace(/^(\s*(?:version|content_hash):\s*).+$/, '$1<local>');
        }
        return line;
      })
      .join('\n');
  };
  return normalizeLocalOnly(before) === normalizeLocalOnly(after);
}

function matchesDependency(changedFile, dependency) {
  const dep = normalizePath(dependency).replace(/\/+$/, '');
  if (!dep) return false;
  return changedFile === dep || changedFile.startsWith(`${dep}/`);
}

function scenarioDependencies(scenario) {
  const deps = new Set();
  if (scenario.skill) {
    deps.add(`src/skills/sdlc/atomic/${scenario.skill}`);
  }
  for (const skill of scenario.skills ?? []) {
    deps.add(`src/skills/sdlc/atomic/${skill}`);
  }
  for (const dep of scenario.dependencies ?? []) deps.add(normalizePath(dep));
  for (const fixture of scenario.fixtures ?? []) deps.add(normalizePath(fixture));
  return [...deps];
}

function isUnrelatedDocOrAsset(file) {
  if (ALWAYS_IGNORED_EXACT.has(file)) return true;
  return ALWAYS_IGNORED_PREFIXES.some((prefix) => file.startsWith(prefix));
}

/**
 * Dependency-aware selector mapping changed repository files to required behavioral scenarios,
 * recording explicit selection reasons, ignored files, offline test requirement, and budget scope.
 */
export function selectScenariosForChangedFiles(
  scenarios,
  changedFiles,
  { repoRoot, baseRef, suite = 'mandatory' } = {},
) {
  const eligible =
    suite === 'all'
      ? scenarios
      : scenarios.filter((scenario) => (scenario.suite ?? 'mandatory') === suite);

  const selectedReasons = new Map();
  const addSelection = (scenario, reason) => {
    let reasons = selectedReasons.get(scenario.id);
    if (!reasons) {
      reasons = new Set();
      selectedReasons.set(scenario.id, reasons);
    }
    reasons.add(reason);
  };

  const ignoredFiles = [];
  let offlineTestsRequired = false;
  let executionSemanticsChanged = false;
  let sharedHarnessChanged = false;
  let directSkillOrDepChanged = false;

  const scenarioById = new Map(eligible.map((s) => [s.id, s]));
  const smokeScenarios = eligible.filter((s) => s.smoke);
  const fallbackSmoke = smokeScenarios.length > 0 ? smokeScenarios : eligible.slice(0, Math.min(5, eligible.length));

  for (const raw of changedFiles ?? []) {
    const file = normalizePath(raw);
    if (!file) continue;

    // 1. Check version-only package/manifest changes first (even inside src/skills/**/apm.yml)
    if (
      posix.basename(file) === 'package.json' ||
      posix.basename(file) === 'package-lock.json' ||
      posix.basename(file) === 'apm.yml'
    ) {
      if (isVersionOnlyManifestChange({ repoRoot, baseRef, file })) {
        ignoredFiles.push({ file, reason: 'version-only package/manifest change' });
        continue;
      }
      // Non-version change to root package.json or root apm.yml preserves evaluation!
      if (file === 'package.json' || file === 'package-lock.json' || file === 'apm.yml') {
        if (!repoRoot || !baseRef) {
          ignoredFiles.push({ file, reason: 'root package/manifest without git diff context' });
          continue;
        }
        for (const scenario of fallbackSmoke) {
          addSelection(scenario, `non-version manifest change (${file})`);
        }
        sharedHarnessChanged = true;
        continue;
      }
    }

    if (file === 'apm.lock.yaml') {
      if ((!repoRoot || !baseRef) || isVersionOnlyApmLockChange({ repoRoot, baseRef, file })) {
        ignoredFiles.push({ file, reason: 'version-only lockfile refresh' });
        continue;
      }
      // Upstream lockfile dependency change -> select scenarios depending on upstream skills
      let matchedUpstream = false;
      for (const scenario of eligible) {
        if ((scenario.upstreamDependencies ?? []).length > 0) {
          addSelection(scenario, `upstream lockfile changed (${file})`);
          matchedUpstream = true;
          directSkillOrDepChanged = true;
        }
      }
      if (!matchedUpstream) {
        for (const scenario of fallbackSmoke) {
          addSelection(scenario, `lockfile dependency resolution changed (${file})`);
        }
        sharedHarnessChanged = true;
      }
      continue;
    }

    // 2. Execution semantics harness changes -> broad validation
    if (EXECUTION_SEMANTICS_FILES.has(file)) {
      executionSemanticsChanged = true;
      offlineTestsRequired = true;
      for (const scenario of eligible) {
        addSelection(scenario, `execution semantics changed (${file})`);
      }
      continue;
    }

    // 3. Shared harness changes -> representative smoke suite
    if (SHARED_HARNESS_FILES.has(file)) {
      sharedHarnessChanged = true;
      offlineTestsRequired = true;
      for (const scenario of fallbackSmoke) {
        addSelection(scenario, `shared harness changed (${file}; smoke suite)`);
      }
      continue;
    }

    // 4. Grader or scenario definition edits -> offline grader tests + affected scenarios
    if (GRADER_FILES.has(file) || file.startsWith('eval/scenarios/')) {
      offlineTestsRequired = true;
      let matched = false;
      for (const scenario of eligible) {
        if ((scenario.dependencies ?? []).some((dep) => matchesDependency(file, dep))) {
          addSelection(scenario, `grader/scenario file changed (${file})`);
          matched = true;
        }
      }
      if (!matched) {
        for (const scenario of fallbackSmoke) {
          addSelection(scenario, `grader edited (${file}; offline grader tests + affected smoke)`);
        }
      }
      continue;
    }

    // 5. Explicit dependencies (skills, scripts, shared references, fixtures, upstream deps)
    let matchedExplicit = false;
    for (const scenario of eligible) {
      const deps = scenarioDependencies(scenario);
      const hit = deps.find((dep) => matchesDependency(file, dep));
      if (hit) {
        const skillMatch = ATOMIC_SKILL_PATH.exec(file);
        const label =
          skillMatch && skillMatch[1] === scenario.skill
            ? `skill file changed (${file})`
            : `shared dependency changed (${file} via ${hit})`;
        addSelection(scenario, label);
        matchedExplicit = true;
        directSkillOrDepChanged = true;
      }
    }

    if (matchedExplicit) continue;

    // 6. Unrelated docs, generated assets, or non-evaluated tooling
    if (isUnrelatedDocOrAsset(file)) {
      ignoredFiles.push({ file, reason: 'unrelated documentation or generated asset' });
    } else if (file.startsWith('test/eval/')) {
      offlineTestsRequired = true;
      ignoredFiles.push({ file, reason: 'offline eval unit test only' });
    } else {
      ignoredFiles.push({ file, reason: 'no dependent evaluation scenarios' });
    }
  }

  const selected = [...selectedReasons.entries()].map(([id, reasons]) => ({
    scenario: scenarioById.get(id),
    reasons: [...reasons],
  }));

  const touchedSkills = new Set(selected.map((entry) => entry.scenario.skill).filter(Boolean));
  const scope =
    executionSemanticsChanged || touchedSkills.size >= 4 || selected.length >= 12
      ? 'significant'
      : 'routine-pr';

  return {
    selected,
    ignoredFiles,
    offlineTestsRequired,
    executionSemanticsChanged,
    sharedHarnessChanged,
    directSkillOrDepChanged,
    scope,
  };
}
