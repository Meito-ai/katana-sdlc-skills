import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, test } from 'node:test';

import {
  isVersionOnlyManifestChange,
  loadScenariosAt,
  scenarioModules,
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

// One registry shaped like eval/scenarios.js: literal and factory elements, id sets read by a decorator, a
// module of positional-id factory scenarios, one of spread multi-id elements and template-literal
// arguments, and a chain of modules importing a constant and a helper from one another. A scenario is added
// or edited by its fingerprint; an edit no fingerprint sees (a value a scenario closes over) selects every
// scenario of its file, and a changed module selects every scenario of the modules importing it, directly or
// transitively. No edited scenario is ever left out.
describe('MEI-320: scenario edits by fingerprint, with a per-file fallback', () => {
  const CORE = `import { ASSESS_PR_SCENARIOS } from './scenarios/assess-pr.js';
import { INTEGRATED_SCENARIOS } from './scenarios/integrated.js';
import { INTERVIEW_SCENARIOS } from './scenarios/interviews.js';
import { NESTED_SCENARIOS } from './scenarios/nested.js';
import { SHOP_SCENARIOS } from './scenarios/shop.js';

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
  ...INTERVIEW_SCENARIOS,
  ...SHOP_SCENARIOS,
  ...INTEGRATED_SCENARIOS,
  ...NESTED_SCENARIOS,
];
`;
  const ASSESS_PR_LIST = `export const ASSESS_PR_SCENARIOS = [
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

${ASSESS_PR_LIST}`;
  // Shaped like eval/scenarios/interviews.js: a spread of several ids whose data only a closure reads,
  // and a factory taking a multi-line template-literal argument.
  const INTERVIEWS = `const interview = (id, { prompt }) => ({
  id: \`draft-spec/\${id}\`,
  skill: 'draft-spec',
  suite: 'mandatory',
  dependencies: ['eval/scenarios/interviews.js'],
  setup: () => prompt,
});

export const INTERVIEW_SCENARIOS = [
  ...[
    { id: 'late-reentry', decisions: 'Q1 -> yes' },
    { id: 'external-intervention', decisions: 'Q1 -> no' },
  ].map(({ id, decisions }) => ({
    id: \`draft-spec/\${id}\`,
    skill: 'draft-spec',
    suite: 'mandatory',
    dependencies: ['eval/scenarios/interviews.js'],
    setup: () => decisions,
  })),
  interview('alpha', {
    prompt: \`Draft the spec.
{
done
\`,
  }),
];
`;
  // Shaped like eval/scenarios/product-map.js and integrated-verification.js: a module whose scenarios close
  // over another module's constant, and a third whose scenario uses the second's helper.
  const SHOP = `export const SHOP_CLI = 'prints totals';

export const SHOP_SCENARIOS = [
  {
    id: 'verify-change/shop-map',
    skill: 'verify-change',
    suite: 'mandatory',
    setup: () => SHOP_CLI,
  },
];
`;
  const INTEGRATED = `import { SHOP_CLI, SHOP_SCENARIOS } from './shop.js';

export const regressedCli = () => SHOP_CLI.toUpperCase();

export const INTEGRATED_SCENARIOS = [
  {
    id: 'verify-change/integrated-regression',
    skill: 'verify-change',
    suite: 'mandatory',
    setup: () => SHOP_CLI,
  },
  {
    id: 'verify-change/integrated-gap',
    skill: 'verify-change',
    suite: 'mandatory',
    setup: () => SHOP_SCENARIOS.length,
  },
];
`;
  const NESTED = `import {
  regressedCli as cli,
} from './integrated.js';

export const NESTED_SCENARIOS = [
  {
    id: 'verify-change/nested',
    skill: 'verify-change',
    suite: 'mandatory',
    setup: () => cli(),
  },
];
`;
  const CORE_IDS = ['check-ready/blocked', 'check-ready/ready', 'open-pr/refresh', 'open-pr/visual', 'triage-request/answer-inline', 'wsjf/rank'];
  const ASSESS_IDS = ['assess-pr/bot-provenance', 'assess-pr/merged-overrides-failure', 'assess-pr/stale-ci'];
  const INTERVIEW_IDS = ['draft-spec/alpha', 'draft-spec/external-intervention', 'draft-spec/late-reentry'];
  const SMOKE = ['triage-request/answer-inline', 'wsjf/rank'];
  const INTEGRATED_IDS = ['verify-change/integrated-gap', 'verify-change/integrated-regression'];
  const CORE_FILE = 'eval/scenarios.js';
  const ASSESS_FILE = 'eval/scenarios/assess-pr.js';
  const INTERVIEW_FILE = 'eval/scenarios/interviews.js';
  const SHOP_FILE = 'eval/scenarios/shop.js';
  const INTEGRATED_FILE = 'eval/scenarios/integrated.js';
  const NESTED_FILE = 'eval/scenarios/nested.js';
  const FILES = {
    'package.json': '{ "type": "module" }\n',
    [CORE_FILE]: CORE,
    [ASSESS_FILE]: ASSESS_PR,
    [INTERVIEW_FILE]: INTERVIEWS,
    [SHOP_FILE]: SHOP,
    [INTEGRATED_FILE]: INTEGRATED,
    [NESTED_FILE]: NESTED,
  };

  // Commits the base and the edited registry, loads both and the head's module map as the CLI does, and
  // returns the build tier, the scenarios marked added or edited, those the file fallback selects and those an
  // import of a changed module selects.
  const selectAfter = async (t, edit) => {
    const repoDir = mkdtempSync(join(tmpdir(), 'katana-selector-neighbours-'));
    t.after(() => rmSync(repoDir, { recursive: true, force: true }));
    const base = FILES;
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
      scenarioModules: await scenarioModules(join(repoDir, 'eval'), SCENARIOS),
    });
    const ids = (predicate) => analysis.selected.filter(predicate).map((s) => s.scenario.id).sort();
    const because = (pattern) => ids((s) => s.reasons.some((reason) => pattern.test(reason)));
    return {
      build: ids((s) => s.tier === 'build'),
      edited: because(/scenario (added|edited) on this branch/),
      fallback: because(/edit not attributable by fingerprint/),
      importer: because(/imports changed scenario module/),
    };
  };
  const attributed = (ids) => ({ build: ids, edited: ids, fallback: [], importer: [] });
  const wholeFile = (ids) => ({ build: ids, edited: [], fallback: ids, importer: [] });

  test('reads which scenarios each module defines from its exports, the rest belonging to eval/scenarios.js, and which modules it imports a value from', async (t) => {
    const repoDir = mkdtempSync(join(tmpdir(), 'katana-selector-modules-'));
    t.after(() => rmSync(repoDir, { recursive: true, force: true }));
    for (const [file, text] of Object.entries(FILES)) {
      mkdirSync(join(repoDir, file, '..'), { recursive: true });
      writeFileSync(join(repoDir, file), text);
    }
    const { SCENARIOS } = await import(pathToFileURL(join(repoDir, CORE_FILE)).href);
    const modules = await scenarioModules(join(repoDir, 'eval'), SCENARIOS);
    assert.deepEqual(
      Object.fromEntries([...modules].map(([file, { ids, imports }]) => [file, { ids: [...ids].sort(), imports: [...imports] }])),
      {
        [ASSESS_FILE]: { ids: ASSESS_IDS, imports: [] },
        [INTEGRATED_FILE]: { ids: INTEGRATED_IDS, imports: [SHOP_FILE] },
        [INTERVIEW_FILE]: { ids: INTERVIEW_IDS, imports: [] },
        [NESTED_FILE]: { ids: ['verify-change/nested'], imports: [INTEGRATED_FILE] },
        [SHOP_FILE]: { ids: ['verify-change/shop-map'], imports: [] },
        // Importing only the modules' scenario arrays lists those scenarios; it closes over no value.
        [CORE_FILE]: { ids: CORE_IDS, imports: [] },
      },
    );
  });

  test('R11: an added scenario is the only one selected', async (t) => {
    const result = await selectAfter(t, {
      [CORE_FILE]: ["  {\n    id: 'open-pr/refresh',", "  {\n    id: 'check-ready/new',\n    skill: 'check-ready',\n  },\n  {\n    id: 'open-pr/refresh',"],
    });
    assert.deepEqual(result, attributed(['check-ready/new']));
  });

  test('R1: a scenario edited in its own literal is the only one selected', async (t) => {
    const result = await selectAfter(t, {
      [CORE_FILE]: ["id: 'open-pr/refresh',\n    skill: 'open-pr',", "id: 'open-pr/refresh',\n    skill: 'open-pr',\n    description: 'refreshes a moved head',"],
    });
    assert.deepEqual(result, attributed(['open-pr/refresh']));
  });

  test('R1: an edit through a shared constant or a factory argument selects every scenario of its file', async (t) => {
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ["const ISSUE = 'one seam'", "const ISSUE = 'two seams'"] }), wholeFile(CORE_IDS));
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ["'decisions is malformed'", "'decisions is broken'"] }), wholeFile(CORE_IDS));
    assert.deepEqual(await selectAfter(t, { [ASSESS_FILE]: ["const OLD = 'b'", "const OLD = 'c'"] }), wholeFile(ASSESS_IDS));
  });

  test('R1: an edit inside a multi-id spread or a template-literal argument selects every scenario of its file', async (t) => {
    assert.deepEqual(await selectAfter(t, { [INTERVIEW_FILE]: ["decisions: 'Q1 -> no'", "decisions: 'Q1 -> maybe'"] }), wholeFile(INTERVIEW_IDS));
    for (const [from, to] of [['Draft the spec.\n', 'Draft the whole spec.\n'], ['{\ndone\n', '{\nfinished\n']]) {
      assert.deepEqual(await selectAfter(t, { [INTERVIEW_FILE]: [from, to] }), wholeFile(INTERVIEW_IDS));
    }
  });

  test('a comment-only edit is not attributable and selects every scenario of its file', async (t) => {
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ['const ISSUE', '// the issue text\nconst ISSUE'] }), wholeFile(CORE_IDS));
  });

  test('a fingerprint edit in one file leaves another changed file to its own fallback', async (t) => {
    const result = await selectAfter(t, {
      [CORE_FILE]: ["id: 'open-pr/refresh',\n    skill: 'open-pr',", "id: 'open-pr/refresh',\n    skill: 'open-pr',\n    description: 'refreshes a moved head',"],
      [ASSESS_FILE]: ["const OLD = 'b'", "const OLD = 'c'"],
    });
    assert.deepEqual(result, { build: [...ASSESS_IDS, 'open-pr/refresh'], edited: ['open-pr/refresh'], fallback: ASSESS_IDS, importer: [] });
  });

  test('a deletion selects the scenarios left in its file, and the smoke set when none is left', async (t) => {
    const middle = "  {\n    id: 'open-pr/refresh',\n    skill: 'open-pr',\n  },\n";
    const last = "  {\n    id: 'open-pr/visual',\n    skill: 'open-pr',\n  },\n";
    const positional = "  scenario(\n    'merged-overrides-failure',\n    'standard',\n    () => [{ id: 'check-2', revision: 'head' }],\n  ),\n";
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: [middle, ''] }), wholeFile(CORE_IDS.filter((id) => id !== 'open-pr/refresh')));
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: [last, ''] }), wholeFile(CORE_IDS.filter((id) => id !== 'open-pr/visual')));
    assert.deepEqual(
      await selectAfter(t, { [ASSESS_FILE]: [positional, ''] }),
      wholeFile(ASSESS_IDS.filter((id) => id !== 'assess-pr/merged-overrides-failure')),
    );
    const emptied = await selectAfter(t, { [ASSESS_FILE]: [ASSESS_PR_LIST, 'export const ASSESS_PR_SCENARIOS = [];\n'] });
    assert.deepEqual(emptied, { build: SMOKE, edited: [], fallback: [], importer: [] });
  });

  test('R11: a renamed scenario is selected as added and its neighbours are not', async (t) => {
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ["id: 'open-pr/refresh'", "id: 'open-pr/refresh-moved-head'"] }), attributed(['open-pr/refresh-moved-head']));
    assert.deepEqual(await selectAfter(t, { [ASSESS_FILE]: ["'merged-overrides-failure'", "'merged-wins'"] }), attributed(['assess-pr/merged-wins']));
  });

  test('R1: an id removed from an id set edits only the scenario it names', async (t) => {
    assert.deepEqual(
      await selectAfter(t, { [CORE_FILE]: ["  'triage-request/answer-inline',\n  'check-ready/ready',\n", "  'triage-request/answer-inline',\n"] }),
      attributed(['check-ready/ready']),
    );
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ["  'open-pr/refresh',\n  'open-pr/visual',\n", "  'open-pr/refresh',\n"] }), attributed(['open-pr/visual']));
    assert.deepEqual(await selectAfter(t, { [CORE_FILE]: ["  'triage-request/answer-inline',\n  'wsjf/rank',\n", "  'triage-request/answer-inline',\n"] }), attributed(['wsjf/rank']));
  });

  test('R1: an edited positional-id scenario is the only one selected', async (t) => {
    assert.deepEqual(await selectAfter(t, { [ASSESS_FILE]: ["'critical'", "'high'"] }), attributed(['assess-pr/bot-provenance']));
  });

  test('R1: a changed constant selects the scenarios of every module importing it, directly or transitively', async (t) => {
    const importers = [...INTEGRATED_IDS, 'verify-change/nested'];
    assert.deepEqual(await selectAfter(t, { [SHOP_FILE]: ["'prints totals'", "'prints a total'"] }), {
      build: [...importers, 'verify-change/shop-map'],
      edited: [],
      fallback: ['verify-change/shop-map'],
      importer: importers,
    });
    // An edit a fingerprint does see in the imported module still selects its importers: the same commit
    // may change a value they close over.
    assert.deepEqual(
      await selectAfter(t, { [SHOP_FILE]: ["suite: 'mandatory',\n    setup", "suite: 'mandatory',\n    description: 'maps the shop',\n    setup"] }),
      { build: [...importers, 'verify-change/shop-map'], edited: ['verify-change/shop-map'], fallback: [], importer: importers },
    );
    assert.deepEqual(await selectAfter(t, { [INTEGRATED_FILE]: ['SHOP_CLI.toUpperCase()', 'SHOP_CLI.toLowerCase()'] }), {
      build: ['verify-change/integrated-gap', 'verify-change/integrated-regression', 'verify-change/nested'],
      edited: [],
      fallback: INTEGRATED_IDS,
      importer: ['verify-change/nested'],
    });
  });
});

describe("MEI-320: this repo's scenario modules", () => {
  const EVAL_DIR = fileURLToPath(new URL('../../eval/', import.meta.url));

  test('R1: an edit to a product-map.js constant selects the integrated-verification scenarios that import it', async () => {
    const { SCENARIOS } = await import(pathToFileURL(join(EVAL_DIR, 'scenarios.js')).href);
    // The base registry equals the head's: an edit such as REGRESSED_SHOP_CLI changes no fingerprint.
    const analysis = selectScenariosForChangedFiles(SCENARIOS, ['eval/scenarios/product-map.js'], {
      baseScenarios: SCENARIOS,
      scenarioModules: await scenarioModules(EVAL_DIR, SCENARIOS),
    });
    for (const id of ['verify-behavior/integrated-regression', 'verify-behavior/integrated-dependency-gap']) {
      const entry = analysis.selected.find((s) => s.scenario.id === id);
      assert.equal(entry?.tier, 'build', id);
      assert.ok(entry.reasons.includes('imports changed scenario module (eval/scenarios/product-map.js)'), id);
    }
  });

  test('R1: an edit to a scenario outside the selected suite keeps its module from the per-file fallback', async () => {
    const { SCENARIOS } = await import(pathToFileURL(join(EVAL_DIR, 'scenarios.js')).href);
    const ablation = 'diagnostic/ablation-check-ready-placeholder-rule';
    const base = SCENARIOS.map((s) => (s.id === ablation ? { ...s, description: 'an earlier description' } : s));
    const modules = await scenarioModules(EVAL_DIR, SCENARIOS);
    const analysis = selectScenariosForChangedFiles(SCENARIOS, ['eval/scenarios/journeys.js'], {
      baseScenarios: base,
      scenarioModules: modules,
    });
    assert.deepEqual(analysis.selected.filter((s) => s.tier === 'build').map((s) => s.scenario.id), []);
    const diagnostic = selectScenariosForChangedFiles(SCENARIOS, ['eval/scenarios/journeys.js'], {
      suite: 'diagnostic',
      baseScenarios: base,
      scenarioModules: modules,
    });
    assert.deepEqual(diagnostic.selected.filter((s) => s.tier === 'build').map((s) => s.scenario.id), [ablation]);
  });
});

test('every published instruction change explains its tier or a gap, including secondary flow steps', async () => {
  const { SCENARIOS } = await import('../../eval/scenarios.js');
  const { discoverSkills, REPO_ROOT: repoRoot } = await import('../helpers/skills.js');
  const journey = SCENARIOS.find(s => s.id === 'journey/build-verify-review-address-pr');
  for (const { name, relPath } of discoverSkills()) {
    const file = 'src/skills/' + relPath + '/SKILL.md';
    const { selected, gaps } = selectScenariosForChangedFiles(SCENARIOS, [file], { repoRoot });
    if (journey.skills.includes(name)) {
      assert.equal(selected.find(e => e.scenario === journey)?.tier, name === 'build-issue' ? 'build' : 'regression', file);
    }
    if (name === 'repair-pr') assert.equal(selected.length, 0);
    if (!selected.length) assert.deepEqual(gaps, [file]);
    for (const entry of selected) assert.ok(entry.reasons.some(reason => reason.includes(file)));
  }
  const helpers = selectScenariosForChangedFiles(SCENARIOS, ['test/helpers/decisions.js'], { repoRoot });
  assert.ok(helpers.selected.some(e => e.scenario === journey && e.tier === 'regression'));
});
