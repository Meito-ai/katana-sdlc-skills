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

const DECLARATION = /^(export\s+)?(?:async\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*)|^\s+\*(?:\s|\/|$)/;
const ID_LITERAL = /\bid:\s*(['"`])([^'"`]+)\1/g;
const POSITIONAL_ID = /^\s*[A-Za-z_$][\w$.]*\s*\(\s*(['"`])([^'"`]+)\1/;
const ELEMENT_START = /^\s*(?:[{[('"`]|\.\.\.|[A-Za-z_$][\w$.]*\s*(?:\(|,?\s*$))/;
const indentOf = (line) => /^\s*/.exec(line)[0].length;
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The one scenario id a list element defines, or null: for a factory call whose first argument is a
 * string, the known id equal to it or ending in `/<literal>` when exactly one does; otherwise its first
 * `id:` literal that is a known id (any `id:` literal without known ids). A bare string, a spread or an
 * element matching several ids defines none.
 */
function elementId(text, knownIds) {
  const positional = POSITIONAL_ID.exec(text)?.[2];
  if (positional) {
    const exact = knownIds.has(positional) ? [positional] : [...knownIds].filter((id) => id.endsWith(`/${positional}`));
    if (exact.length === 1) return exact[0];
    if (exact.length > 1) return null;
  }
  for (const match of text.matchAll(ID_LITERAL)) {
    if (knownIds.size === 0 || knownIds.has(match[2])) return match[2];
  }
  return null;
}

/**
 * Splits a scenario module's source into its top-level declarations, and each scenario list (an array
 * literal whose elements define scenario ids) into its elements. An element starts at the list's element
 * indent with a token that can open an expression; deeper lines and closing brackets continue it, and the
 * list's own closing line belongs to no element, so adding, deleting or renaming one element never changes
 * another's text. Blank and comment lines are dropped, so a comment edit changes nothing.
 */
function moduleUnits(text, knownIds) {
  const chunks = [];
  let current = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!line.trim() || COMMENT_LINE.test(line)) continue;
    const declaration = DECLARATION.exec(line);
    if (declaration || /^(?:import|export)\b/.test(line)) {
      current = { name: declaration?.[2] ?? null, exported: Boolean(declaration?.[1]), lines: [] };
      chunks.push(current);
    }
    current?.lines.push(line);
  }
  const declarations = [];
  const elements = [];
  for (const chunk of chunks) {
    const parts = [];
    if (/\[\s*$/.test(chunk.lines[0]) && chunk.lines.length > 1) {
      const indent = indentOf(chunk.lines[1]);
      for (const line of chunk.lines.slice(1)) {
        if (indentOf(line) < indent) continue;
        const starts = indentOf(line) === indent && ELEMENT_START.test(line) && !/^\s*[}\])]/.test(line);
        if (starts || parts.length === 0) parts.push([]);
        parts.at(-1).push(line);
      }
    }
    const listed = parts.map((lines) => {
      const text = lines.join('\n').replace(/,\s*$/, '');
      return { text, id: elementId(text, knownIds) };
    });
    if (listed.some((element) => element.id)) elements.push(...listed);
    else if (chunk.name) declarations.push({ ...chunk, text: chunk.lines.join('\n') });
  }
  return { declarations, elements };
}

/**
 * Compares two versions of the scenario modules (`file -> text` maps) one scenario at a time. A scenario
 * is edited when its own list element's text differs from the base's element for that id, or names a top-level
 * declaration of its module, or an export of another, that changed, directly or through another
 * declaration: a fingerprint cannot see a factory argument at the call site or a module constant a scenario
 * closes over. `knownIds`, the scenario ids of the head and base registries, keys each element (a
 * factory's positional id included). A changed list element that defines no single known scenario cannot
 * be attributed; its module is returned in `unattributed` rather than guessed.
 */
export function scenariosEditedInSource(baseSources, headSources, knownIds = []) {
  const ids = new Set(knownIds);
  const modules = [...headSources].map(([file, text]) => ({
    file,
    head: moduleUnits(text, ids),
    base: moduleUnits(baseSources.get(file) ?? '', ids),
    affected: new Set(),
  }));
  const exported = new Set();
  const mark = (module, declaration) => {
    module.affected.add(declaration.name);
    if (declaration.exported) exported.add(declaration.name);
  };
  const names = (module) => [...module.affected, ...exported];
  const references = (text, list) => list.some((name) => new RegExp(`(?<![\\w$])${escapeRegex(name)}(?![\\w$])`).test(text));

  for (const module of modules) {
    const before = new Map(module.base.declarations.map((d) => [d.name, d.text]));
    for (const declaration of module.head.declarations) {
      if (before.get(declaration.name) !== declaration.text) mark(module, declaration);
    }
  }
  for (let grew = true; grew; ) {
    grew = false;
    for (const module of modules) {
      for (const declaration of module.head.declarations) {
        if (module.affected.has(declaration.name) || !references(declaration.text, names(module))) continue;
        mark(module, declaration);
        grew = true;
      }
    }
  }

  const edited = new Set();
  const unattributed = new Set();
  for (const module of modules) {
    const before = new Set(module.base.elements.map((element) => `${element.id}\n${element.text}`));
    for (const element of module.head.elements) {
      if (!references(element.text, names(module)) && before.has(`${element.id}\n${element.text}`)) continue;
      if (element.id) edited.add(element.id);
      else unattributed.add(module.file);
    }
  }
  return { edited, unattributed: [...unattributed] };
}

const isScenarioModule = (file) => file === 'eval/scenarios.js' || /^eval\/scenarios\/[^/]+\.js$/.test(file);

/** The scenario modules' source at `baseRef` and in the working tree, as `file -> text` maps. */
function scenarioSources(repoRoot, baseRef) {
  const dir = join(repoRoot, 'eval', 'scenarios');
  const files = [
    'eval/scenarios.js',
    ...(existsSync(dir) ? readdirSync(dir).map((name) => `eval/scenarios/${name}`) : []),
  ].filter((file) => isScenarioModule(file) && existsSync(join(repoRoot, file)));
  const head = new Map(files.map((file) => [file, readFileSync(join(repoRoot, file), 'utf8')]));
  const base = new Map(files.map((file) => [file, readBaseFile(repoRoot, baseRef, file) ?? '']));
  return { base, head };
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
 * files fall back to the file-level rule at build tier.
 */
export function selectScenariosForChangedFiles(
  scenarios,
  changedFiles,
  { repoRoot, baseRef, suite = 'mandatory', baseScenarios } = {},
) {
  const eligible =
    suite === 'all'
      ? scenarios
      : scenarios.filter((scenario) => (scenario.suite ?? 'mandatory') === suite);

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

  // Scenarios added or edited on the branch, by comparing definitions with the base registry.
  const addedOrEdited = new Map();
  const scenarioFileChanged = normalizedChanges.some(isScenarioDefinitionFile);
  if (Array.isArray(baseScenarios) && scenarioFileChanged) {
    const basePrints = new Map(baseScenarios.map((s) => [s.id, scenarioFingerprint(s)]));
    for (const scenario of eligible) {
      if (!basePrints.has(scenario.id)) addedOrEdited.set(scenario.id, 'scenario added on this branch');
      else if (basePrints.get(scenario.id) !== scenarioFingerprint(scenario)) {
        addedOrEdited.set(scenario.id, 'scenario edited on this branch');
      }
    }
    if (repoRoot && baseRef) {
      const { base, head } = scenarioSources(repoRoot, baseRef);
      const knownIds = [...scenarios, ...baseScenarios].map((s) => s.id);
      const { edited, unattributed } = scenariosEditedInSource(base, head, knownIds);
      for (const id of edited) {
        if (scenarioById.has(id) && !addedOrEdited.has(id)) addedOrEdited.set(id, 'scenario edited on this branch');
      }
      for (const file of unattributed) {
        for (const scenario of fallbackSmoke) {
          addSelection(scenario, `scenario list changed outside a known scenario (${file}; smoke suite)`, 'build');
        }
      }
    }
    for (const [id, reason] of addedOrEdited) addSelection(scenarioById.get(id), reason, 'build');
  }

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
        const hits = upstream.filter((repo) => (scenario.upstreamDependencies ?? []).includes(repo));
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
      let matchedEdit = false;
      for (const scenario of eligible) {
        if ((scenario.dependencies ?? []).some((dep) => matchesDependency(file, dep))) {
          const edited = addedOrEdited.has(scenario.id);
          matchedEdit ||= edited;
          addSelection(scenario, `grader/scenario file changed (${file})`, !knowsEdits || edited ? 'build' : 'regression');
          matched = true;
        }
      }
      if (!matched || (knowsEdits && !matchedEdit && addedOrEdited.size === 0)) {
        for (const scenario of fallbackSmoke) {
          addSelection(scenario, `grader edited (${file}; offline grader tests + affected smoke)`, 'build');
        }
      }
      continue;
    }

    // 5. Explicit dependencies (skills, scripts, shared references, fixtures)
    let matchedExplicit = false;
    for (const scenario of eligible) {
      const deps = scenarioDependencies(scenario);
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
