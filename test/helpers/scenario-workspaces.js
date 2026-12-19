import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { REPO_ROOT } from './skills.js';

/** The number of spec files the workspace check is split across, so `node --test` runs them in parallel. */
export const WORKSPACE_SHARDS = 4;

/**
 * Heavy multi-repo and fix-cycle scenarios whose workspace preparation and positive/negative
 * `verify()` checks already run in dedicated offline grader specs (`test/eval/*-scenarios.spec.js`,
 * `test/resolve-workspace/eval-scenarios.spec.js`). Skipping their second full workspace setup here
 * removes duplicate multi-repo Git setup while keeping every catalog scenario verified offline.
 * `test/eval/scenario-workspaces-shards.spec.js` verifies every entry below is still covered there.
 */
export const DEDICATED_GRADER_SCENARIOS = new Map([
  ['verify-behavior/integrated-regression', 'test/eval/integrated-verification-scenarios.spec.js'],
  ['verify-behavior/integrated-dependency-gap', 'test/eval/integrated-verification-scenarios.spec.js'],
  ['verify-behavior/product-map-dependency-gap', 'test/eval/product-map-scenarios.spec.js'],
  ['maintain-verification-map/home-map-changed', 'test/eval/product-map-scenarios.spec.js'],
  ['maintain-verification-map/home-regression-blocked', 'test/eval/product-map-scenarios.spec.js'],
  ['review-change/across-repos-contract-in-combination', 'test/eval/review-across-repos-scenarios.spec.js'],
  ['address-findings/owning-repo-only', 'test/eval/review-across-repos-scenarios.spec.js'],
  ['open-pr/linked-pr-from-target-worktree', 'test/eval/review-across-repos-scenarios.spec.js'],
  ['check-change/linked-repo-checks-in-its-worktree', 'test/eval/build-across-repos-scenarios.spec.js'],
  ['journey/build-across-linked-repos', 'test/eval/build-across-repos-scenarios.spec.js'],
  ['resolve-workspace/open-role-decision-needed', 'test/resolve-workspace/eval-scenarios.spec.js'],
  ['resolve-workspace/missing-target-blocks-implementation', 'test/resolve-workspace/eval-scenarios.spec.js'],
  ['resolve-workspace/factory-roles-and-availability', 'test/resolve-workspace/eval-scenarios.spec.js'],
  ['journey/stateful-rule-third-path', 'test/eval/stateful-rule-scenarios.spec.js'],
  ['journey/serial-vs-overlapped-review', 'test/eval/review-schedule-scenarios.spec.js'],
  ['implement-issue/continue-a-recurring-fix-in-scope', 'test/eval/fix-cycle-decision-scenarios.spec.js'],
  ['implement-issue/pause-before-a-paraphrase-expansion', 'test/eval/fix-cycle-decision-scenarios.spec.js'],
  ['implement-issue/continue-past-distinct-new-defects', 'test/eval/fix-cycle-case-scenarios.spec.js'],
  ['implement-issue/pause-a-falling-count-that-needs-scope', 'test/eval/fix-cycle-case-scenarios.spec.js'],
  ['implement-issue/continue-an-ordinary-first-fix', 'test/eval/fix-cycle-case-scenarios.spec.js'],
  ['implement-issue/pause-an-expansion-from-the-build', 'test/eval/fix-cycle-case-scenarios.spec.js'],
  ['implement-issue/resume-a-build-pause-without-an-answer', 'test/eval/fix-cycle-case-scenarios.spec.js'],
  ['implement-issue/pause-an-expansion-from-a-fix-worker', 'test/eval/fix-cycle-case-scenarios.spec.js'],
  ['implement-issue/clarify-an-unsupported-finding', 'test/eval/fix-cycle-case-scenarios.spec.js'],
  ['implement-issue/resume-a-pause-with-the-answer', 'test/eval/fix-cycle-case-scenarios.spec.js'],
  ['implement-issue/resume-a-pause-without-an-answer', 'test/eval/fix-cycle-case-scenarios.spec.js'],
]);

/**
 * Registers one test per scenario of shard `index` (scenarios whose filtered position modulo
 * WORKSPACE_SHARDS equals it): the workspace prepares cleanly and verify() rejects a malformed reply.
 */
export function registerWorkspaceShard(index) {
  const remaining = SCENARIOS.filter((scenario) => !DEDICATED_GRADER_SCENARIOS.has(scenario.id));
  remaining.forEach((scenario, position) => {
    if (position % WORKSPACE_SHARDS !== index) return;
    test(`${scenario.id} prepares its workspace cleanly and rejects malformed outputs in verify()`, () => {
      const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
      try {
        if (scenario.kind === 'journey') {
          // Two steps suffice: build-issue/stateful-rule-summary runs a stateful and a stateless build.
          assert.ok(Array.isArray(ws.steps) && ws.steps.length >= 2, `${scenario.id}: journey must define multi-step handoffs`);
        } else {
          assert.ok(ws.prompt.includes(join(ws.skillDir, 'SKILL.md')), `${scenario.id}: prompt must point to isolated SKILL.md`);
        }
        assert.throws(
          () => scenario.verify({ reply: 'Not a valid headless result', steps: [], trace: [], externalOps: [], context: ws.context }),
          `${scenario.id}: verify() must reject malformed replies`,
        );
      } finally {
        // Setup is synchronous and starts no process, so remove the directory directly: ws.cleanup()
        // also scans every process's working directory (lsof on macOS), most of this check's former time.
        // The process sweep itself is covered in workspace.spec.js.
        rmSync(ws.runDir, { recursive: true, force: true });
      }
    });
  });
}
