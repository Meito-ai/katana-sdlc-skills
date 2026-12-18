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
 * Registers one test per scenario of shard `index` (scenarios whose catalog position modulo
 * WORKSPACE_SHARDS equals it): the workspace prepares cleanly and verify() rejects a malformed reply.
 * Preparing the 100-odd workspaces is mostly sequential git work, so one file was the suite's long pole.
 */
export function registerWorkspaceShard(index) {
  SCENARIOS.forEach((scenario, position) => {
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
