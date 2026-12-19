import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const EXECUTION_SEMANTICS_FILES = new Set(['eval/runner.js', 'eval/workspace.js']);
const SHARED_HARNESS_FILES = new Set(['eval/cli.js', 'eval/selector.js', 'eval/cache.js', 'eval/policy.js']);
const GRADER_FILES = new Set(['eval/assertions.js', 'eval/interview-grader.js', 'eval/scenarios.js']);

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

/**
 * Reads the `dependencies:` entries of an APM lockfile into `repo_url -> fingerprint` for upstream
 * packages only (repository, version, resolved commit or ref, content hash). Local entries, their
 * deployed-file hashes and the `deployments:` section are left out: the `src/skills` changes behind
 * them are analysed directly. Returns null when the text has no readable `dependencies:` section.
 */
export function upstreamLockEntries(text) {
  if (typeof text !== 'string') return null;
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^dependencies:\s*$/.test(line));
  if (start === -1) return null;
  const entries = [];
  let current = null;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line) && !line.startsWith('- ')) break;
    const head = /^- ([a-z_]+):\s*(.*)$/.exec(line);
    const field = /^ {2}([a-z_]+):\s*(.*)$/.exec(line);
    if (head) {
      current = { [head[1]]: head[2].trim() };
      entries.push(current);
    } else if (field && current) {
      current[field[1]] = field[2].trim();
    }
  }
  const upstream = new Map();
  for (const entry of entries) {
    const repo = entry.repo_url ?? '';
    if (!repo || repo.startsWith('_local/') || entry.source === 'local') continue;
    const print = ['repo_url', 'host', 'version', 'resolved_commit', 'resolved_ref', 'resolved_tag', 'content_hash']
      .map((key) => `${key}=${entry[key] ?? ''}`)
      .join(' ');
    upstream.set(repo, upstream.has(repo) ? `${upstream.get(repo)} | ${print}` : print);
  }
  return upstream;
}

/** Upstream packages whose lockfile entry differs between `baseRef` and the working tree, or null when unreadable. */
function changedUpstreamPackages({ repoRoot, baseRef, file }) {
  const fullPath = resolve(repoRoot, file);
  const before = upstreamLockEntries(readBaseFile(repoRoot, baseRef, file));
  const after = existsSync(fullPath) ? upstreamLockEntries(readFileSync(fullPath, 'utf8')) : null;
  if (!before || !after) return null;
  const changed = [];
  for (const repo of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(repo) !== after.get(repo)) changed.push(repo);
  }
  return changed.sort();
}

function matchesDependency(changedFile, dependency) {
  const dep = normalizePath(dependency).replace(/\/+$/, '');
  if (!dep) return false;
  return changedFile === dep || changedFile.startsWith(`${dep}/`);
}

/** Resolve deployed skills and private grading inputs from the same scenario declarations. */
export function scenarioInputs(scenario, repoRoot, imports = new Map()) {
  const paths = new Set([...(scenario.dependencies ?? []), ...(scenario.fixtures ?? [])].map(normalizePath));
  const skills = new Map();
  for (const name of new Set([scenario.skill, ...(scenario.skills ?? [])].filter(Boolean))) {
    const candidates = ['sdlc/atomic/', 'sdlc/flows/', 'sdlc/adapters/', 'sdlc/utilities/', '']
      .map(prefix => `src/skills/${prefix}${name}`);
    const dir = candidates.find(path => repoRoot && existsSync(join(repoRoot, path, 'SKILL.md')))
      ?? candidates.find(path => [...paths].some(dep => matchesDependency(dep, path))) ?? candidates[0];
    skills.set(name, dir);
    paths.add(dir);
    paths.add(`${dir}/SKILL.md`);
  }
  // Follow helper imports transitively. A module can close over any of its bindings.
  for (const file of paths) {
    if (!repoRoot || !/\.m?js$/.test(file) || EXECUTION_SEMANTICS_FILES.has(file)) continue;
    if (!imports.has(file)) {
      const path = resolve(repoRoot, file);
      imports.set(file, existsSync(path) ? scenarioImports(file, readFileSync(path, 'utf8')) : []);
    }
    for (const dep of imports.get(file)) paths.add(dep);
  }
  return { skills, paths: [...paths], upstream: scenario.upstreamDependencies ?? [] };
}

/** Whether a change to `file` can add or edit a scenario definition, so the base registry is worth loading. */
export function isScenarioDefinitionFile(file) {
  const path = normalizePath(file);
  return GRADER_FILES.has(path) || path.startsWith('eval/scenarios/');
}

function isUnrelatedDocOrAsset(file) {
  if (ALWAYS_IGNORED_EXACT.has(file)) return true;
  return ALWAYS_IGNORED_PREFIXES.some((prefix) => file.startsWith(prefix));
}

const BASE_REGISTRY_PATHS = ['package.json', 'eval', 'test/helpers', 'src/skills'];

/**
 * Loads the scenario registry (`eval/scenarios.js` `SCENARIOS`) as it stood at `ref`, from a
 * `git archive` extracted into a temporary directory that is removed afterwards. Returns null when the
 * ref has no registry or it cannot be loaded, so the caller falls back to the file-level rule.
 */
export async function loadScenariosAt(repoRoot, ref) {
  const dir = mkdtempSync(join(tmpdir(), 'katana-base-scenarios-'));
  try {
    const paths = BASE_REGISTRY_PATHS.filter((path) => {
      try {
        execFileSync('git', ['cat-file', '-e', `${ref}:${path}`], { cwd: repoRoot, stdio: 'ignore' });
        return true;
      } catch {
        return false;
      }
    });
    if (!paths.includes('eval')) return null;
    const archive = execFileSync('git', ['archive', '--format=tar', ref, ...paths], {
      cwd: repoRoot,
      maxBuffer: 1024 * 1024 * 1024,
    });
    execFileSync('tar', ['-x', '-C', dir], { input: archive, stdio: ['pipe', 'ignore', 'ignore'] });
    const registry = await import(pathToFileURL(join(dir, 'eval', 'scenarios.js')).href);
    return Array.isArray(registry.SCENARIOS) ? registry.SCENARIOS : null;
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Serializes a scenario definition, function sources included, so an edit to it changes the result. */
export function scenarioFingerprint(scenario) {
  const seen = new WeakSet();
  const walk = (value) => {
    if (typeof value === 'function' || value instanceof RegExp) return `<${value.toString()}>`;
    if (value === null || typeof value !== 'object') return value;
    if (seen.has(value)) return '<cycle>';
    seen.add(value);
    if (Array.isArray(value)) return value.map(walk);
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, walk(value[key])]));
  };
  return stableJson(walk(scenario));
}

const isScenarioModule = (file) => file === 'eval/scenarios.js' || /^eval\/scenarios\/[^/]+\.js$/.test(file);

// A static `import … from './x.js'` or `export … from './x.js'` statement starting a line, its clause up to `from`.
const RELATIVE_IMPORT = /^[ \t]*(?:import|export)\s+([^;'"`]*?)\s*from\s*(['"])(\.\.?\/[^'"]+)\2/gm;

/**
 * The scenario modules `source` (the module at `file`) takes a binding from, other than the scenario lists
 * `lists` names (`file -> Set<export>`): an import of a module's scenario list only lists scenarios its own
 * module accounts for. A default, namespace or `export *` binding counts, since the scan cannot name it.
 */
function scenarioImports(file, source, lists) {
  const imports = new Set();
  for (const [, clause, , specifier] of source.matchAll(RELATIVE_IMPORT)) {
    const target = posix.normalize(posix.join(posix.dirname(file), specifier));
    if ((lists && !lists.has(target)) || target === file) continue;
    const braces = /\{([^}]*)\}/.exec(clause);
    const named = (braces?.[1] ?? '').split(',').map((part) => part.trim().split(/\s+as\s+/)[0]).filter(Boolean);
    const unnamed = clause.replace(/\{[^}]*\}/, '').replace(/,/g, '').trim() !== '';
    const isList = name => lists ? lists.get(target).has(name) : isScenarioModule(target) && name.endsWith('_SCENARIOS');
    if (unnamed || !named.length || named.some(name => !isList(name))) imports.add(target);
  }
  return imports;
}

/**
 * Each scenario module as `file -> { ids, imports }`, read from the loaded modules rather than their source.
 * `ids` are the scenarios it defines: a module under `<evalDir>/scenarios/` defines the `registry` ids found in
 * the arrays it exports, and `eval/scenarios.js` defines the rest of the registry. `imports` are the scenario
 * modules it takes a binding from other than a scenario list (an exported array holding only `registry`
 * scenarios, or none), such as a constant or a helper its scenarios may close over. They are found by a scan
 * of its static relative `import`/`export … from` lines; a dynamic `import()` is not seen.
 */
export async function scenarioModules(evalDir, registry) {
  const known = new Set(registry.map((scenario) => scenario.id));
  const dir = join(evalDir, 'scenarios');
  const names = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.js')).sort() : [];
  const paths = new Map(names.map((name) => [`eval/scenarios/${name}`, join(dir, name)]));
  if (existsSync(join(evalDir, 'scenarios.js'))) paths.set('eval/scenarios.js', join(evalDir, 'scenarios.js'));
  const defines = new Map();
  const exportsOf = new Map([['eval/scenarios.js', new Set()]]);
  for (const [file, path] of paths) {
    const exported = await import(pathToFileURL(path).href);
    const arrays = Object.entries(exported).filter(([, value]) => Array.isArray(value));
    defines.set(file, new Set(arrays.flatMap(([, value]) => value.map((item) => item?.id)).filter((id) => known.has(id))));
    exportsOf.set(file, new Set(arrays.filter(([, value]) => value.every((item) => known.has(item?.id))).map(([name]) => name)));
  }
  const owned = new Set();
  const modules = new Map();
  for (const [file, ids] of defines) {
    if (file === 'eval/scenarios.js') continue;
    for (const id of ids) owned.add(id);
    modules.set(file, { ids, imports: scenarioImports(file, readFileSync(paths.get(file), 'utf8'), exportsOf) });
  }
  modules.set('eval/scenarios.js', {
    ids: new Set([...known].filter((id) => !owned.has(id))),
    imports: paths.has('eval/scenarios.js')
      ? scenarioImports('eval/scenarios.js', readFileSync(paths.get('eval/scenarios.js'), 'utf8'), exportsOf)
      : new Set(),
  });
  return modules;
}

/** The scenario modules that import `file`, directly or through other scenario modules. */
function importersOf(file, modules) {
  const found = new Set();
  const queue = [file];
  while (queue.length > 0) {
    const current = queue.shift();
    for (const [importer, { imports }] of modules) {
      if (importer === file || found.has(importer) || !imports.has(current)) continue;
      found.add(importer);
      queue.push(importer);
    }
  }
  return found;
}

/** Whether `file` lies inside the folder of the skill named `skill` (`src/skills/**\/<skill>/`). */
function isOwnSkillFile(file, skill) {
  return Boolean(skill) && file.startsWith('src/skills/') && file.includes(`/${skill}/`);
}

/**
 * Dependency-aware selector mapping changed repository files to behavioral scenarios. Each selected
 * scenario carries its reasons and a tier: `build` for what the change itself must run (a scenario
 * added or edited on the branch, a file of the scenario's own skill, an upstream package it declares,
 * the smoke set for a harness change) and `regression` for what only an epic-end or on-request run
 * covers (shared dependencies, secondary journey skills, fixtures, the full set on an
 * execution-semantics change). `baseScenarios` is the registry at the base; without it, scenario
 * files fall back to the file-level rule at build tier. A scenario is added when its id is not in the base
 * registry and edited when its fingerprint differs from the base's. `scenarioModules` (see
 * `scenarioModules()`) names the scenarios each scenario module defines and the scenario modules it imports.
 * Since a fingerprint cannot see a value a scenario closes over, a changed module none of whose scenarios, in
 * any suite, was added or edited selects all of its eligible ones at build tier, and the smoke set when it defines none; and a changed
 * module selects at build tier every scenario of the modules that import it, directly or transitively.
 */
export function selectScenariosForChangedFiles(
  scenarios,
  changedFiles,
  { repoRoot, baseRef, suite = 'mandatory', baseScenarios, scenarioModules: moduleIds } = {},
) {
  const eligible =
    suite === 'all'
      ? scenarios
      : scenarios.filter((scenario) => (scenario.suite ?? 'mandatory') === suite);

  const gaps = [];
  const imports = new Map();
  const inputs = new Map(eligible.map(s => [s, scenarioInputs(s, repoRoot, imports)]));
  const selectedReasons = new Map();
  const addSelection = (scenario, reason, tier) => {
    let entry = selectedReasons.get(scenario.id);
    if (!entry) {
      entry = { reasons: new Set(), tier };
      selectedReasons.set(scenario.id, entry);
    }
    entry.reasons.add(reason);
    if (tier === 'build') entry.tier = 'build';
  };

  const ignoredFiles = [];
  let offlineTestsRequired = false;
  let executionSemanticsChanged = false;
  let sharedHarnessChanged = false;
  let directSkillOrDepChanged = false;

  const scenarioById = new Map(eligible.map((s) => [s.id, s]));
  const smokeScenarios = eligible.filter((s) => s.smoke);
  const fallbackSmoke = smokeScenarios.length > 0 ? smokeScenarios : eligible.slice(0, Math.min(5, eligible.length));
  const normalizedChanges = (changedFiles ?? []).map(normalizePath).filter(Boolean);

  // Scenarios added or edited on the branch, in any suite, by comparing definitions with the base registry;
  // only the eligible ones are selected.
  const changedAnySuite = new Map();
  const scenarioFileChanged = normalizedChanges.some(isScenarioDefinitionFile);
  if (Array.isArray(baseScenarios) && scenarioFileChanged) {
    const basePrints = new Map(baseScenarios.map((s) => [s.id, scenarioFingerprint(s)]));
    for (const scenario of scenarios) {
      if (!basePrints.has(scenario.id)) changedAnySuite.set(scenario.id, 'scenario added on this branch');
      else if (basePrints.get(scenario.id) !== scenarioFingerprint(scenario)) {
        changedAnySuite.set(scenario.id, 'scenario edited on this branch');
      }
    }
  }
  const addedOrEdited = new Map([...changedAnySuite].filter(([id]) => scenarioById.has(id)));
  for (const [id, reason] of addedOrEdited) addSelection(scenarioById.get(id), reason, 'build');

  for (const file of normalizedChanges) {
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
          addSelection(scenario, `non-version manifest change (${file})`, 'build');
        }
        sharedHarnessChanged = true;
        continue;
      }
    }

    if (file === 'apm.lock.yaml') {
      if (!repoRoot || !baseRef) {
        ignoredFiles.push({ file, reason: 'lockfile without git diff context' });
        continue;
      }
      const upstream = changedUpstreamPackages({ repoRoot, baseRef, file });
      if (upstream === null) {
        for (const scenario of fallbackSmoke) {
          addSelection(scenario, `lockfile unreadable (${file}; smoke suite)`, 'build');
        }
        sharedHarnessChanged = true;
        continue;
      }
      if (upstream.length === 0) {
        ignoredFiles.push({ file, reason: 'local deployed-file hashes only; no upstream dependency entry changed' });
        continue;
      }
      let matchedUpstream = false;
      for (const scenario of eligible) {
        const hits = upstream.filter((repo) => inputs.get(scenario).upstream.includes(repo));
        if (hits.length > 0) {
          addSelection(scenario, `upstream dependency changed (${hits.join(', ')} in ${file})`, 'build');
          matchedUpstream = true;
          directSkillOrDepChanged = true;
        }
      }
      if (!matchedUpstream) {
        ignoredFiles.push({ file, reason: `upstream ${upstream.join(', ')} changed; no scenario declares it` });
      }
      continue;
    }

    // 2. Execution semantics harness changes -> smoke now, broad validation in the regression run
    if (EXECUTION_SEMANTICS_FILES.has(file)) {
      executionSemanticsChanged = true;
      offlineTestsRequired = true;
      for (const scenario of fallbackSmoke) {
        addSelection(scenario, `execution semantics changed (${file}; smoke suite)`, 'build');
      }
      for (const scenario of eligible) {
        addSelection(scenario, `execution semantics changed (${file})`, 'regression');
      }
      continue;
    }

    // 3. Shared harness changes -> representative smoke suite
    if (SHARED_HARNESS_FILES.has(file)) {
      sharedHarnessChanged = true;
      offlineTestsRequired = true;
      for (const scenario of fallbackSmoke) {
        addSelection(scenario, `shared harness changed (${file}; smoke suite)`, 'build');
      }
      continue;
    }

    // 4. Grader or scenario definition edits -> added/edited scenarios now, other dependents later
    if (GRADER_FILES.has(file) || file.startsWith('eval/scenarios/')) {
      offlineTestsRequired = true;
      const knowsEdits = Array.isArray(baseScenarios);
      let matched = false;
      for (const scenario of eligible) {
        if (inputs.get(scenario).paths.some((dep) => matchesDependency(file, dep))) {
          addSelection(scenario, `grader/scenario file changed (${file})`, !knowsEdits || addedOrEdited.has(scenario.id) ? 'build' : 'regression');
          matched = true;
        }
      }
      if (knowsEdits && moduleIds && isScenarioModule(file)) {
        for (const importer of importersOf(file, moduleIds)) {
          for (const scenario of eligible.filter((s) => moduleIds.get(importer).ids.has(s.id))) {
            addSelection(scenario, `imports changed scenario module (${file})`, 'build');
          }
        }
        const defined = moduleIds.get(file)?.ids ?? new Set();
        if ([...defined].some((id) => changedAnySuite.has(id))) continue;
        const remaining = eligible.filter((scenario) => defined.has(scenario.id));
        for (const scenario of remaining) {
          addSelection(scenario, `scenario file changed (${file}); edit not attributable by fingerprint`, 'build');
        }
        if (remaining.length === 0) {
          for (const scenario of fallbackSmoke) {
            addSelection(scenario, `scenario file changed (${file}); it defines no scenario (smoke suite)`, 'build');
          }
        }
        continue;
      }
      if (!matched || (knowsEdits && addedOrEdited.size === 0)) {
        for (const scenario of fallbackSmoke) {
          addSelection(scenario, `grader edited (${file}; offline grader tests + affected smoke)`, 'build');
        }
      }
      continue;
    }

    // 5. Explicit dependencies (skills, scripts, shared references, fixtures)
    let matchedExplicit = false;
    for (const scenario of eligible) {
      const deps = inputs.get(scenario).paths;
      const hit = deps.find((dep) => matchesDependency(file, dep));
      if (hit) {
        if (isOwnSkillFile(file, scenario.skill)) {
          addSelection(scenario, `skill file changed (${file})`, 'build');
        } else {
          addSelection(scenario, `shared dependency changed (${file} via ${hit})`, 'regression');
        }
        matchedExplicit = true;
        directSkillOrDepChanged = true;
      }
    }

    if (matchedExplicit) continue;
    if (file.startsWith('src/skills/')) gaps.push(file);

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

  const selected = [...selectedReasons.entries()].map(([id, entry]) => ({
    scenario: scenarioById.get(id),
    reasons: [...entry.reasons],
    tier: entry.tier,
  }));

  return {
    selected,
    ignoredFiles,
    gaps,
    invalidated: (sharedHarnessChanged || normalizedChanges.includes('eval/scenarios.js'))
      ? eligible.map(s => s.id) : selected.map(e => e.scenario.id),
    offlineTestsRequired,
    executionSemanticsChanged,
    sharedHarnessChanged,
    directSkillOrDepChanged,
    scope: selectionScope(selected, { executionSemanticsChanged }),
  };
}

/** The budget scope of a set of selected entries: `significant` for a broad run, else `routine-pr`. */
export function selectionScope(entries, { executionSemanticsChanged = false } = {}) {
  const touchedSkills = new Set(entries.map((entry) => entry.scenario.skill).filter(Boolean));
  return executionSemanticsChanged || touchedSkills.size >= 4 || entries.length >= 12 ? 'significant' : 'routine-pr';
}
