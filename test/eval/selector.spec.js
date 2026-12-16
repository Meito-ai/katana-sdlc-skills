import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, test } from 'node:test';

import {
  isVersionOnlyManifestChange,
  loadScenariosAt,
  scenariosEditedInSource,
  selectScenariosForChangedFiles,
} from '../../eval/selector.js';
import { initTempGitRepo } from '../../eval/workspace.js';

const SAMPLE_SCENARIOS = [
  {
    id: 'triage-request/answer-inline',
    skill: 'triage-request',
    suite: 'mandatory',
    risk: 'standard',
    smoke: true,
    dependencies: ['src/skills/sdlc/atomic/triage-request'],
  },
  {
    id: 'draft-design/explicit-draft',
    skill: 'draft-design',
    suite: 'mandatory',
    risk: 'high',
    smoke: false,
    dependencies: [
      'src/skills/sdlc/atomic/draft-design',
      'src/skills/sdlc/atomic/draft-spec/ears.md',
    ],
  },
  {
    id: 'draft-spec/routine-design',
    skill: 'draft-spec',
    suite: 'mandatory',
    risk: 'high',
    smoke: false,
    dependencies: [
      'src/skills/sdlc/atomic/draft-spec',
      'src/skills/sdlc/atomic/draft-design',
    ],
  },
  {
    id: 'verify-change/features-only-selected',
    skill: 'verify-change',
    suite: 'mandatory',
    risk: 'critical',
    smoke: true,
    dependencies: [
      'src/skills/sdlc/atomic/verify-change',
      'test/helpers/verification-fixture.js',
    ],
  },
  {
    id: 'verify-change/weakened-expectation-unapproved',
    skill: 'verify-change',
    suite: 'mandatory',
    risk: 'critical',
    smoke: false,
    dependencies: [
      'src/skills/sdlc/atomic/verify-change',
      'test/helpers/verification-fixture.js',
    ],
  },
  {
    id: 'diagnostic/ablation-sample',
    skill: 'triage-request',
    suite: 'diagnostic',
    risk: 'standard',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/triage-request'],
  },
];

describe('eval selector: dependency graph and change classification', () => {
  test('skips version-only package.json and apm.yml bumps while preserving dependency or behavior edits', (t) => {
    const repoDir = mkdtempSync(join(tmpdir(), 'katana-selector-ver-'));
    t.after(() => rmSync(repoDir, { recursive: true, force: true }));

    const [baseSha] = initTempGitRepo(repoDir, [
      {
        message: 'chore: base manifests',
        files: {
          'package.json': JSON.stringify({ name: 'katana', version: '0.16.3', type: 'module' }, null, 2) + '\n',
          'apm.yml': 'name: katana\nversion: 0.16.3\ndevDependencies:\n  apm:\n    - ./src/skills/sdlc/atomic/draft-design\n',
          'src/skills/sdlc/atomic/draft-design/apm.yml':
            'name: draft-design\nversion: 0.16.3\ndependencies:\n  apm:\n    - git: mattpocock/skills\n      ref: "^1.3.2"\n',
          'README.md': '# v0.16.3\n',
          'docs/diagrams/map.svg': '<svg>v1</svg>\n',
        },
      },
      {
        message: 'release: version bump only',
        files: {
          'package.json': JSON.stringify({ name: 'katana', version: '0.16.4', type: 'module' }, null, 2) + '\n',
          'apm.yml': 'name: katana\nversion: 0.16.4\ndevDependencies:\n  apm:\n    - ./src/skills/sdlc/atomic/draft-design\n',
          'src/skills/sdlc/atomic/draft-design/apm.yml':
            'name: draft-design\nversion: 0.16.4\ndependencies:\n  apm:\n    - git: mattpocock/skills\n      ref: "^1.3.2"\n',
          'README.md': '# v0.16.4\n',
          'docs/diagrams/map.svg': '<svg>v2</svg>\n',
        },
      },
    ]);

    assert.equal(isVersionOnlyManifestChange({ repoRoot: repoDir, baseRef: baseSha, file: 'package.json' }), true);
    assert.equal(
      isVersionOnlyManifestChange({ repoRoot: repoDir, baseRef: baseSha, file: 'src/skills/sdlc/atomic/draft-design/apm.yml' }),
      true,
    );

    const versionOnlySelection = selectScenariosForChangedFiles(
      SAMPLE_SCENARIOS,
      [
        'package.json',
        'apm.yml',
        'src/skills/sdlc/atomic/draft-design/apm.yml',
        'README.md',
        'docs/diagrams/map.svg',
        '.claude-plugin/marketplace.json',
        'CHANGELOG.md',
        '.changeset/release.md',
      ],
      { repoRoot: repoDir, baseRef: baseSha },
    );
    assert.deepEqual(versionOnlySelection.selected, []);

    // Now change a dependency ref in draft-design/apm.yml (non-version change)
    writeFileSync(
      join(repoDir, 'src/skills/sdlc/atomic/draft-design/apm.yml'),
      'name: draft-design\nversion: 0.16.4\ndependencies:\n  apm:\n    - git: mattpocock/skills\n      ref: "^2.0.0"\n',
      'utf8',
    );
    assert.equal(
      isVersionOnlyManifestChange({ repoRoot: repoDir, baseRef: baseSha, file: 'src/skills/sdlc/atomic/draft-design/apm.yml' }),
      false,
    );

    const depChanged = selectScenariosForChangedFiles(
      SAMPLE_SCENARIOS,
      ['src/skills/sdlc/atomic/draft-design/apm.yml'],
      { repoRoot: repoDir, baseRef: baseSha },
    );
    assert.deepEqual(
      depChanged.selected.map((s) => s.scenario.id).sort(),
      ['draft-design/explicit-draft', 'draft-spec/routine-design'],
    );
  });

  test('follows shared dependencies across skills and fixtures and excludes diagnostic suite by default', () => {
    const earsChange = selectScenariosForChangedFiles(SAMPLE_SCENARIOS, [
      'src/skills/sdlc/atomic/draft-spec/ears.md',
    ]);
    assert.deepEqual(
      earsChange.selected.map((s) => s.scenario.id).sort(),
      ['draft-design/explicit-draft', 'draft-spec/routine-design'],
    );

    const draftDesignChange = selectScenariosForChangedFiles(SAMPLE_SCENARIOS, [
      'src/skills/sdlc/atomic/draft-design/SKILL.md',
    ]);
    assert.deepEqual(
      draftDesignChange.selected.map((s) => s.scenario.id).sort(),
      ['draft-design/explicit-draft', 'draft-spec/routine-design'],
    );

    const fixtureChange = selectScenariosForChangedFiles(SAMPLE_SCENARIOS, [
      'test/helpers/verification-fixture.js',
    ]);
    assert.deepEqual(
      fixtureChange.selected.map((s) => s.scenario.id).sort(),
      ['verify-change/features-only-selected', 'verify-change/weakened-expectation-unapproved'],
    );
  });

  test('distinguishes grader edits, shared harness edits (smoke), and execution-semantics edits (broad)', () => {
    const sharedHarness = selectScenariosForChangedFiles(SAMPLE_SCENARIOS, ['eval/selector.js']);
    assert.deepEqual(
      sharedHarness.selected.map((s) => s.scenario.id).sort(),
      ['triage-request/answer-inline', 'verify-change/features-only-selected'],
    );
    assert.equal(sharedHarness.scope, 'routine-pr');

    const semantics = selectScenariosForChangedFiles(SAMPLE_SCENARIOS, ['eval/runner.js']);
    assert.equal(semantics.selected.length, 5); // all mandatory scenarios
    assert.equal(semantics.scope, 'significant');

    const grader = selectScenariosForChangedFiles(SAMPLE_SCENARIOS, ['eval/assertions.js']);
    assert.equal(grader.offlineTestsRequired, true);
    assert.ok(grader.selected.length > 0);
  });
});

// MEI-320: the selector picks what the build must run (build tier) apart from what an epic-end run
// covers (regression tier), and a lockfile change selects only through upstream dependency entries.

const lockfile = ({ localHash, localContent, deployHash, upstreamCommit, upstreamVersion }) => `lockfile_version: '4'
apm_version: 0.39.4
dependencies:
- repo_url: _local/draft-design
  name: draft-design
  version: unknown
  package_type: claude_skill
  deployed_files:
  - .claude/skills/draft-design
  - .claude/skills/draft-design/SKILL.md
  deployed_file_hashes:
    .claude/skills/draft-design/SKILL.md: sha256:${localHash}
  source: local
  local_path: ./src/skills/sdlc/atomic/draft-design
  content_hash: sha256:${localContent}
  is_dev: true
- repo_url: mattpocock/skills
  name: mattpocock-skills
  host: github.com
  resolved_commit: ${upstreamCommit}
  resolved_ref: v${upstreamVersion}
  version: ${upstreamVersion}
  package_type: marketplace_plugin
  deployed_files:
  - .claude/skills/tdd
  content_hash: sha256:up-${upstreamCommit}
- repo_url: other/skills
  name: other-skills
  host: github.com
  resolved_commit: 0000
  version: 1.0.0
deployments:
- kind: project-relative
  target: claude
  value: .claude/skills/draft-design/SKILL.md
  owners:
  - ./src/skills/sdlc/atomic/draft-design
  active_owner: ./src/skills/sdlc/atomic/draft-design
  content_hash: sha256:${deployHash}
`;

const UPSTREAM_SCENARIOS = [
  ...SAMPLE_SCENARIOS,
  {
    id: 'draft-design/upstream-tdd',
    skill: 'draft-design',
    suite: 'mandatory',
    dependencies: ['src/skills/sdlc/atomic/draft-design'],
    upstreamDependencies: ['mattpocock/skills'],
  },
  {
    id: 'build-issue/upstream-other',
    skill: 'build-issue',
    suite: 'mandatory',
    dependencies: ['src/skills/sdlc/atomic/build-issue'],
    upstreamDependencies: ['vendor/unrelated'],
  },
];

function lockRepo(t, before, after) {
  const repoDir = mkdtempSync(join(tmpdir(), 'katana-selector-lock-'));
  t.after(() => rmSync(repoDir, { recursive: true, force: true }));
  const [baseSha] = initTempGitRepo(repoDir, [
    { message: 'base lockfile', files: { 'apm.lock.yaml': lockfile(before) } },
    { message: 'head lockfile', files: { 'apm.lock.yaml': lockfile(after) } },
  ]);
  return { repoRoot: repoDir, baseRef: baseSha };
}

const BASE_LOCK = { localHash: 'aaa', localContent: 'bbb', deployHash: 'ccc', upstreamCommit: 'd147', upstreamVersion: '1.3.2' };
const ids = (analysis) => analysis.selected.map((s) => s.scenario.id).sort();
const tierOf = (analysis, id) => analysis.selected.find((s) => s.scenario.id === id)?.tier;

describe('MEI-320: lockfile changes select through upstream dependency entries only', () => {
  test('R8: a lockfile diff that only changes local deployed-file hashes selects nothing from the lockfile rule', (t) => {
    const ctx = lockRepo(t, BASE_LOCK, { ...BASE_LOCK, localHash: 'a2', localContent: 'b2', deployHash: 'c2' });
    const analysis = selectScenariosForChangedFiles(UPSTREAM_SCENARIOS, ['apm.lock.yaml'], ctx);
    assert.deepEqual(analysis.selected, []);
    assert.deepEqual(analysis.ignoredFiles.map((f) => f.file), ['apm.lock.yaml']);
    assert.match(analysis.ignoredFiles[0].reason, /local/);
  });

  test('R9: an upstream version and commit change selects only the scenarios that declare that package', (t) => {
    const ctx = lockRepo(t, BASE_LOCK, { ...BASE_LOCK, localHash: 'a2', upstreamCommit: 'e9f0', upstreamVersion: '1.4.0' });
    const analysis = selectScenariosForChangedFiles(UPSTREAM_SCENARIOS, ['apm.lock.yaml'], ctx);
    assert.deepEqual(ids(analysis), ['draft-design/upstream-tdd']);
    assert.equal(tierOf(analysis, 'draft-design/upstream-tdd'), 'build');
    assert.match(analysis.selected[0].reasons.join('; '), /mattpocock\/skills/);
  });
});

const scenario = (id, skill, extra = {}) => ({
  id,
  skill,
  suite: 'mandatory',
  dependencies: [`src/skills/sdlc/atomic/${skill}`, 'eval/scenarios.js'],
  prompt: `${id} prompt`,
  grade: () => true,
  ...extra,
});

describe('MEI-320: build tier and regression tier', () => {
  test('R11: a scenario the branch adds is always selected, at build tier, even with no dependency on the changed file', () => {
    const base = [scenario('check-ready/a', 'check-ready')];
    const head = [...base, scenario('check-ready/new', 'check-ready', { dependencies: ['src/skills/sdlc/atomic/check-ready'] })];
    const analysis = selectScenariosForChangedFiles(head, ['eval/scenarios.js'], { baseScenarios: base });
    assert.equal(tierOf(analysis, 'check-ready/new'), 'build');
    assert.match(analysis.selected.find((s) => s.scenario.id === 'check-ready/new').reasons.join(), /added/);
  });

  test('R1: an edited scenario is build tier and an untouched dependent of the same file is regression tier', () => {
    const base = [scenario('check-ready/a', 'check-ready'), scenario('wsjf/b', 'wsjf')];
    const head = [
      scenario('check-ready/a', 'check-ready', { grade: (out) => /ready/.test(out) }),
      scenario('wsjf/b', 'wsjf'),
    ];
    const analysis = selectScenariosForChangedFiles(head, ['eval/scenarios.js'], { baseScenarios: base });
    assert.equal(tierOf(analysis, 'check-ready/a'), 'build');
    assert.match(analysis.selected.find((s) => s.scenario.id === 'check-ready/a').reasons.join(), /edited/);
    assert.equal(tierOf(analysis, 'wsjf/b'), 'regression');
  });

  test('an interview-grader edit with no edited scenario runs the smoke set at build tier', () => {
    const interview = scenario('build-up-spec/interview', 'build-up-spec', { dependencies: ['eval/interview-grader.js'] });
    const smoke = scenario('triage-request/smoke', 'triage-request', { smoke: true });
    const analysis = selectScenariosForChangedFiles([interview, smoke], ['eval/interview-grader.js'], {
      baseScenarios: [interview, smoke],
    });
    assert.equal(tierOf(analysis, 'triage-request/smoke'), 'build');
    assert.equal(tierOf(analysis, 'build-up-spec/interview'), 'regression');
    assert.equal(analysis.offlineTestsRequired, true);
  });

  test('without a base registry, every dependent of a changed scenario file stays build tier', () => {
    const head = [scenario('check-ready/a', 'check-ready'), scenario('wsjf/b', 'wsjf')];
    const analysis = selectScenariosForChangedFiles(head, ['eval/scenarios.js'], {});
    assert.equal(tierOf(analysis, 'check-ready/a'), 'build');
    assert.equal(tierOf(analysis, 'wsjf/b'), 'build');
  });

  test('R2, R3: a skill file change is build tier for its own scenarios, regression tier for shared dependents and fixtures', () => {
    const ears = selectScenariosForChangedFiles(SAMPLE_SCENARIOS, ['src/skills/sdlc/atomic/draft-spec/ears.md']);
    assert.equal(tierOf(ears, 'draft-spec/routine-design'), 'build');
    assert.equal(tierOf(ears, 'draft-design/explicit-draft'), 'regression');

    const fixture = selectScenariosForChangedFiles(SAMPLE_SCENARIOS, ['test/helpers/verification-fixture.js']);
    assert.deepEqual([...new Set(fixture.selected.map((s) => s.tier))], ['regression']);
  });

  test('R3: a journey that names the changed skill only in its secondary skills is regression tier', () => {
    const journey = {
      id: 'journey/feature-ready',
      skill: 'triage-request',
      skills: ['triage-request', 'check-ready'],
      suite: 'mandatory',
      dependencies: ['src/skills/sdlc/atomic/triage-request', 'src/skills/sdlc/atomic/check-ready'],
    };
    const own = scenario('check-ready/a', 'check-ready');
    const analysis = selectScenariosForChangedFiles([journey, own], ['src/skills/sdlc/atomic/check-ready/SKILL.md']);
    assert.equal(tierOf(analysis, 'check-ready/a'), 'build');
    assert.equal(tierOf(analysis, 'journey/feature-ready'), 'regression');
  });

  test('a flow file change is build tier for scenarios whose skill is that flow', () => {
    const flowJourney = {
      id: 'journey/interview',
      skill: 'build-up-spec',
      suite: 'mandatory',
      dependencies: ['src/skills/sdlc/flows/build-up-spec'],
    };
    const analysis = selectScenariosForChangedFiles([flowJourney], ['src/skills/sdlc/flows/build-up-spec/interview.md']);
    assert.equal(tierOf(analysis, 'journey/interview'), 'build');
  });

  test('an execution-semantics change runs the smoke set at build tier and the rest at regression tier', () => {
    const analysis = selectScenariosForChangedFiles(SAMPLE_SCENARIOS, ['eval/runner.js']);
    assert.equal(analysis.selected.length, 5);
    assert.equal(tierOf(analysis, 'triage-request/answer-inline'), 'build');
    assert.equal(tierOf(analysis, 'draft-spec/routine-design'), 'regression');
  });
});

describe('MEI-320: the base scenario registry', () => {
  test('R11: loads the registry as it stood at the base ref, and null where the ref has none', async (t) => {
    const repoDir = mkdtempSync(join(tmpdir(), 'katana-selector-base-'));
    t.after(() => rmSync(repoDir, { recursive: true, force: true }));
    const registry = (ids) =>
      `export const SCENARIOS = ${JSON.stringify(ids.map((id) => ({ id, skill: 'wsjf' })))};\n`;
    const [docsOnly, baseSha] = initTempGitRepo(repoDir, [
      { message: 'docs only', files: { 'README.md': '# x\n' } },
      {
        message: 'base registry',
        files: { 'package.json': '{"type":"module"}\n', 'eval/scenarios.js': registry(['wsjf/a']) },
      },
      { message: 'add a scenario', files: { 'eval/scenarios.js': registry(['wsjf/a', 'wsjf/b']) } },
    ]);
    const base = await loadScenariosAt(repoDir, baseSha);
    assert.deepEqual(base.map((s) => s.id), ['wsjf/a']);
    assert.equal(await loadScenariosAt(repoDir, docsOnly), null);
  });
});

// A fingerprint serialises data and function source only; an edit to a value a scenario closes over
// (a factory argument at its call site, a module constant) is found in the scenario modules' source.
describe('MEI-320: edits a scenario closes over', () => {
  const source = ({ reason, issue }) => `const ISSUE = '${issue}';
function blockedScenario({ id, blockedReason }) {
  return { id, skill: 'check-ready', verify: ({ reply }) => reply.endsWith(blockedReason) };
}
export const SCENARIOS = [
  blockedScenario({
    id: 'check-ready/blocked',
    blockedReason: '${reason}',
  }),
  {
    id: 'check-ready/ready',
    skill: 'check-ready',
    setup: () => ISSUE,
  },
  {
    id: 'wsjf/rank',
    skill: 'wsjf',
  },
];
`;
  const registry = () => [scenario('check-ready/blocked', 'check-ready'), scenario('check-ready/ready', 'check-ready'), scenario('wsjf/rank', 'wsjf')];

  const selectAfter = (t, edit) => {
    const repoDir = mkdtempSync(join(tmpdir(), 'katana-selector-closure-'));
    t.after(() => rmSync(repoDir, { recursive: true, force: true }));
    const before = { reason: 'decisions is malformed', issue: 'one seam' };
    const [baseSha] = initTempGitRepo(repoDir, [
      { message: 'base', files: { 'eval/scenarios.js': source(before) } },
      { message: 'edit', files: { 'eval/scenarios.js': source({ ...before, ...edit }) } },
    ]);
    return selectScenariosForChangedFiles(registry(), ['eval/scenarios.js'], {
      repoRoot: repoDir,
      baseRef: baseSha,
      baseScenarios: registry(),
    });
  };

  test('R1: a changed factory argument makes that scenario build tier, and only that one', (t) => {
    const analysis = selectAfter(t, { reason: 'decisions is broken' });
    assert.equal(tierOf(analysis, 'check-ready/blocked'), 'build');
    assert.match(analysis.selected.find((s) => s.scenario.id === 'check-ready/blocked').reasons.join(), /edited/);
    assert.equal(tierOf(analysis, 'check-ready/ready'), 'regression');
    assert.equal(tierOf(analysis, 'wsjf/rank'), 'regression');
  });

  test('R1: a changed module constant makes the scenarios that use it build tier', (t) => {
    const analysis = selectAfter(t, { issue: 'two seams' });
    assert.equal(tierOf(analysis, 'check-ready/ready'), 'build');
    assert.equal(tierOf(analysis, 'check-ready/blocked'), 'regression');
  });

  // A factory that takes the id positionally, as eval/scenarios/assess-pr.js does: no `id:` literal
  // at the call site, and nested `id:` literals that name no scenario.
  const positional = ({ revision, risk }) => `const OLD = '${revision}';
const scenario = (id, risk, setup) => ({ id: \`assess-pr/\${id}\`, skill: 'assess-pr', risk, setup });
export const ASSESS_PR_SCENARIOS = [
  scenario(
    'stale-ci',
    '${risk}',
    () => [{ id: 'check-1', revision: OLD }],
  ),
  scenario(
    'clean',
    'standard',
    () => [{ id: 'check-2', revision: 'head' }],
  ),
];
`;
  const editedPositional = (edit) => {
    const before = { revision: 'b', risk: 'high' };
    const file = 'eval/scenarios/assess-pr.js';
    return [...scenariosEditedInSource(
      new Map([[file, positional(before)]]),
      new Map([[file, positional({ ...before, ...edit })]]),
      ['assess-pr/stale-ci', 'assess-pr/clean', 'wsjf/rank'],
    ).edited];
  };

  test('R1: a changed module constant edits the positional-id scenario that uses it', () => {
    assert.deepEqual(editedPositional({ revision: 'c' }), ['assess-pr/stale-ci']);
  });

  test('R1: a changed positional factory argument edits that scenario only', () => {
    assert.deepEqual(editedPositional({ risk: 'critical' }), ['assess-pr/stale-ci']);
  });

  test('a comment-only edit edits no scenario', () => {
    const text = source({ reason: 'r', issue: 'i' });
    const commented = text.replace('const ISSUE', '// the issue text\nconst ISSUE');
    assert.deepEqual([...scenariosEditedInSource(new Map([['eval/scenarios.js', text]]), new Map([['eval/scenarios.js', commented]])).edited], []);
  });
});

// One registry shaped like eval/scenarios.js: literal and factory elements, id sets read by a decorator,
// and a module of positional-id factory scenarios. Each edit selects exactly the scenarios it changes.
describe('MEI-320: per-scenario edit detection selects no unchanged neighbour', () => {
  const CORE = `import { ASSESS_PR_SCENARIOS } from './scenarios/assess-pr.js';

const ISSUE = 'one seam';

function blockedScenario({ id, blockedReason }) {
  return { id, skill: 'check-ready', verify: ({ reply }) => reply.endsWith(blockedReason) };
}

const CORE_SCENARIOS = [
  {
    id: 'triage-request/answer-inline',
    skill: 'triage-request',
  },
  {
    id: 'wsjf/rank',
    skill: 'wsjf',
  },
  blockedScenario({
    id: 'check-ready/blocked',
    blockedReason: 'decisions is malformed',
  }),
  {
    id: 'check-ready/ready',
    skill: 'check-ready',
    setup: () => ISSUE,
  },
  {
    id: 'open-pr/refresh',
    skill: 'open-pr',
  },
  {
    id: 'open-pr/visual',
    skill: 'open-pr',
  },
];

const PILOT_IDS = new Set([
  'triage-request/answer-inline',
  'check-ready/ready',
]);

const SMOKE_IDS = new Set([
  'triage-request/answer-inline',
  'wsjf/rank',
]);

const VERIFICATION_FIXTURE_IDS = new Set([
  'open-pr/refresh',
  'open-pr/visual',
]);

function decorate(scenario) {
  return {
    ...scenario,
    suite: 'mandatory',
    smoke: SMOKE_IDS.has(scenario.id),
    pilot: PILOT_IDS.has(scenario.id),
    dependencies: ['eval/scenarios.js', ...(VERIFICATION_FIXTURE_IDS.has(scenario.id) ? ['test/helpers/fixture.js'] : [])],
  };
}

export const SCENARIOS = [
  ...CORE_SCENARIOS.map(decorate),
  ...ASSESS_PR_SCENARIOS,
];
`;
  const ASSESS_PR = `const OLD = 'b';

const scenario = (id, risk, setup) => ({
  id: \`assess-pr/\${id}\`,
  skill: 'assess-pr',
  suite: 'mandatory',
  smoke: false,
  dependencies: ['eval/scenarios/assess-pr.js'],
  risk,
  setup,
});

export const ASSESS_PR_SCENARIOS = [
  scenario(
    'stale-ci',
    'high',
    () => [{ id: 'check-1', revision: OLD }],
  ),
  scenario(
    'merged-overrides-failure',
    'standard',
    () => [{ id: 'check-2', revision: 'head' }],
  ),
  scenario(
    'bot-provenance',
    'critical',
    () => [{ id: 'check-3', revision: 'head' }],
  ),
];
`;
  const SMOKE = ['triage-request/answer-inline', 'wsjf/rank'];
  const CORE_FILE = 'eval/scenarios.js';
  const ASSESS_FILE = 'eval/scenarios/assess-pr.js';

  // Commits the base and the edited registry, loads both as the CLI does, and returns the build tier and
  // the scenarios it marks added or edited.
  const selectAfter = async (t, edit) => {
    const repoDir = mkdtempSync(join(tmpdir(), 'katana-selector-neighbours-'));
    t.after(() => rmSync(repoDir, { recursive: true, force: true }));
    const base = { 'package.json': '{ "type": "module" }\n', [CORE_FILE]: CORE, [ASSESS_FILE]: ASSESS_PR };
    const head = { ...base };
    for (const [file, [from, to]] of Object.entries(edit)) {
      assert.ok(head[file].includes(from), `fixture edit must apply: ${from}`);
      head[file] = head[file].replace(from, to);
    }
    const [baseSha] = initTempGitRepo(repoDir, [
      { message: 'base', files: base },
      { message: 'edit', files: head },
    ]);
    const changed = execFileSync('git', ['diff', '--name-only', baseSha, 'HEAD'], { cwd: repoDir, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
    const { SCENARIOS } = await import(pathToFileURL(join(repoDir, CORE_FILE)).href);
    const analysis = selectScenariosForChangedFiles(SCENARIOS, changed, {
      repoRoot: repoDir,
      baseRef: baseSha,
      baseScenarios: await loadScenariosAt(repoDir, baseSha),
    });
    const ids = (predicate) => analysis.selected.filter(predicate).map((s) => s.scenario.id).sort();
    return {
      build: ids((s) => s.tier === 'build'),
      edited: ids((s) => s.reasons.some((reason) => /scenario (added|edited) on this branch/.test(reason))),
    };
  };

  test('R11: an added scenario is the only one selected', async (t) => {
    const result = await selectAfter(t, {
      [CORE_FILE]: ["  {\n    id: 'open-pr/refresh',", "  {\n    id: 'check-ready/new',\n    skill: 'check-ready',\n  },\n  {\n    id: 'open-pr/refresh',"],
    });
    assert.deepEqual(result, { build: ['check-ready/new'], edited: ['check-ready/new'] });
  });

  test('R1: a scenario edited in its own literal is the only one selected', async (t) => {
    const result = await selectAfter(t, {
      [CORE_FILE]: ["id: 'open-pr/refresh',\n    skill: 'open-pr',", "id: 'open-pr/refresh',\n    skill: 'open-pr',\n    description: 'refreshes a moved head',"],
    });
    assert.deepEqual(result, { build: ['open-pr/refresh'], edited: ['open-pr/refresh'] });
  });

  test('R1: an edit through a shared constant or a factory argument selects only the scenario that uses it', async (t) => {
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ["const ISSUE = 'one seam'", "const ISSUE = 'two seams'"] }), {
      build: ['check-ready/ready'],
      edited: ['check-ready/ready'],
    });
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ["'decisions is malformed'", "'decisions is broken'"] }), {
      build: ['check-ready/blocked'],
      edited: ['check-ready/blocked'],
    });
  });

  test('a deleted scenario edits no neighbour and keeps the smoke-set fallback', async (t) => {
    const middle = "  {\n    id: 'open-pr/refresh',\n    skill: 'open-pr',\n  },\n";
    const last = "  {\n    id: 'open-pr/visual',\n    skill: 'open-pr',\n  },\n";
    const positional = "  scenario(\n    'merged-overrides-failure',\n    'standard',\n    () => [{ id: 'check-2', revision: 'head' }],\n  ),\n";
    for (const edit of [{ [CORE_FILE]: [middle, ''] }, { [CORE_FILE]: [last, ''] }, { [ASSESS_FILE]: [positional, ''] }]) {
      assert.deepEqual(await selectAfter(t, edit), { build: SMOKE, edited: [] });
    }
  });

  test('R11: a renamed scenario is selected as added and its neighbours are not', async (t) => {
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ["id: 'open-pr/refresh'", "id: 'open-pr/refresh-moved-head'"] }), {
      build: ['open-pr/refresh-moved-head'],
      edited: ['open-pr/refresh-moved-head'],
    });
    assert.deepEqual(await selectAfter(t, { [ASSESS_FILE]: ["'merged-overrides-failure'", "'merged-wins'"] }), {
      build: ['assess-pr/merged-wins'],
      edited: ['assess-pr/merged-wins'],
    });
  });

  test('R1: an id removed from an id set edits only the scenario it names', async (t) => {
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ["  'triage-request/answer-inline',\n  'check-ready/ready',\n", "  'triage-request/answer-inline',\n"] }), {
      build: ['check-ready/ready'],
      edited: ['check-ready/ready'],
    });
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ["  'open-pr/refresh',\n  'open-pr/visual',\n", "  'open-pr/refresh',\n"] }), {
      build: ['open-pr/visual'],
      edited: ['open-pr/visual'],
    });
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ["  'triage-request/answer-inline',\n  'wsjf/rank',\n", "  'triage-request/answer-inline',\n"] }), {
      build: ['wsjf/rank'],
      edited: ['wsjf/rank'],
    });
  });

  test('R1: an edited positional-id scenario is the only one selected', async (t) => {
    assert.deepEqual(await selectAfter(t, { [ASSESS_FILE]: ["'critical'", "'high'"] }), {
      build: ['assess-pr/bot-provenance'],
      edited: ['assess-pr/bot-provenance'],
    });
    assert.deepEqual(await selectAfter(t, { [ASSESS_FILE]: ["const OLD = 'b'", "const OLD = 'c'"] }), {
      build: ['assess-pr/stale-ci'],
      edited: ['assess-pr/stale-ci'],
    });
  });

  test('a changed list element that names no single known scenario is unattributed, not guessed', () => {
    const list = (risk) => `const scenario = (id, risk) => ({ id, risk });
export const LIST = [
  scenario(
    'unique',
    'standard',
  ),
  scenario(
    'shared-name',
    '${risk}',
  ),
];
`;
    const file = 'eval/scenarios/twins.js';
    const result = scenariosEditedInSource(new Map([[file, list('high')]]), new Map([[file, list('critical')]]), ['a/unique', 'a/shared-name', 'b/shared-name']);
    assert.deepEqual([...result.edited], []);
    assert.deepEqual(result.unattributed, [file]);
  });
});
