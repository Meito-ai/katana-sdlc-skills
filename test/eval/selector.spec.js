import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  isVersionOnlyManifestChange,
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
