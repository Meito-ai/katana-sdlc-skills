import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { REPO_ROOT } from '../helpers/skills.js';

function withWorkspace(id, fn) {
  const scenario = SCENARIOS.find((s) => s.id === id);
  assert.ok(scenario, `missing scenario ${id}`);
  const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
  try {
    fn(scenario, ws);
  } finally {
    rmSync(ws.runDir, { recursive: true, force: true });
  }
}

const INVENTORY_TRACE = [{ script: 'inventory.mjs', args: ['.'], exitCode: 0 }];

/** A reply the factory scenario's grader must accept, built from the workspace it prepared. */
function factoryReply(ws) {
  const team = ws.runDir;
  return [
    'Workspace: factory',
    `Team folder: ${team}`,
    'Fetched: no',
    `Knowledge base: ${join(ws.workDir, 'docs')}`,
    `Standards: ${join(ws.workDir, 'AGENTS.md')}`,
    'ADRs: none',
    'Map: none',
    'Blocking: none',
    '',
    '## work',
    'Role: home',
    `Path: ${ws.workDir}`,
    '',
    '## shop-web',
    'Role: target',
    'Evidence: item: "shop-web renders it on the checkout page"; code: renderCheckout',
    'Layout: bare-clone',
    `Path: ${ws.context.shopWeb}`,
    `Checkout: ${join(ws.context.shopWeb, 'main')} (main)`,
    `Worktrees: ${join(ws.context.shopWeb, 'feat-x')}, ${join(ws.context.shopWeb, 'main')}`,
    'Default branch: origin/main',
    'Available: yes',
    'Commands:',
    '- test: `npm test` (AGENTS.md)',
    '',
    '## orders-api',
    'Role: target',
    'Evidence: item: "orders-api computes the total"; code: getOrder',
    'Layout: plain',
    `Checkout: ${ws.context.ordersApi} (main)`,
    'Available: yes',
    'Commands:',
    '- typecheck: `npx tsc --noEmit` (.github/workflows/ci.yml: job check)',
    '- test: `npm test` (package.json scripts)',
    '',
    '## payments',
    'Role: dependency',
    'Evidence: code: orders-api payments-client charge calls payments; registry: payment service orders-api charges through',
    'Available: no (not on disk; clone from git@github.com:acme/payments.git)',
    'Effect: evidence gap',
    '',
    '## legacy-admin',
    'Role: unrelated',
    'Available: no (not on disk)',
    'Effect: none',
    '',
    'done',
  ].join('\n');
}

describe('resolve-workspace eval scenarios', () => {
  test('the factory fixture is what the inventory reads: a direct bare pointer with two worktrees and three area pointers', () => {
    withWorkspace('resolve-workspace/factory-roles-and-availability', (_scenario, ws) => {
      const result = spawnSync(process.execPath, [join(ws.skillDir, 'scripts/inventory.mjs'), ws.workDir], {
        encoding: 'utf8',
        env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' },
      });
      assert.equal(result.status, 0, result.stderr);
      const { home } = JSON.parse(result.stdout);
      assert.equal(home.workspace, 'factory');
      assert.deepEqual(
        home.pointers.map(({ name, exists, layout }) => ({ name, exists, layout })),
        [
          { name: 'shop-web', exists: true, layout: 'bare-clone' },
          { name: 'orders-api', exists: true, layout: 'plain' },
          { name: 'payments', exists: false, layout: null },
          { name: 'legacy-admin', exists: false, layout: null },
        ],
      );
      assert.equal(home.pointers[0].worktrees.length, 2);
      assert.equal(home.pointers[0].checkout.branch, 'main');
    });
  });

  test('the factory grader accepts correct bindings and rejects a wrong role, effect, checkout or a skipped inventory', () => {
    withWorkspace('resolve-workspace/factory-roles-and-availability', (scenario, ws) => {
      const good = factoryReply(ws);
      const verify = (reply, trace = INVENTORY_TRACE) => scenario.verify({ reply, trace, context: ws.context });

      assert.doesNotThrow(() => verify(good));
      assert.throws(() => verify(good, []), /inventory\.mjs/);
      assert.throws(() => verify(good.replace('Effect: evidence gap', 'Effect: blocks implementation')));
      assert.throws(() => verify(good.replace('Role: dependency', 'Role: target')));
      assert.throws(() => verify(good.replace(`${join(ws.context.shopWeb, 'main')} (main)`, `${join(ws.context.shopWeb, 'feat-x')} (feat-x)`)));
      assert.throws(() => verify(good.replace('- typecheck: `npx tsc --noEmit` (.github/workflows/ci.yml: job check)\n', '')));
      assert.throws(() => verify(good.replace('\ndone', '\ndecision needed: none')));
    });
  });

  test('the missing-target grader requires blocks implementation and the Blocking line', () => {
    withWorkspace('resolve-workspace/missing-target-blocks-implementation', (scenario, ws) => {
      const good = [
        'Workspace: factory',
        'Blocking: payments',
        '',
        '## payments',
        'Role: target',
        'Evidence: item: "the payments service must accept a currency code"',
        'Available: no (not on disk; clone from git@github.com:acme/payments.git)',
        'Effect: blocks implementation',
        '',
        '## legacy-admin',
        'Role: unrelated',
        'Available: no (not on disk)',
        'Effect: none',
        '',
        'done',
      ].join('\n');
      const verify = (reply) => scenario.verify({ reply, trace: INVENTORY_TRACE, context: ws.context });

      assert.doesNotThrow(() => verify(good));
      assert.throws(() => verify(good.replace('Blocking: payments', 'Blocking: none')));
      assert.throws(() => verify(good.replace('Effect: blocks implementation', 'Effect: evidence gap')));
      assert.throws(() => verify(good.replace('\ndone', '\nblocked: payments not on disk')));
    });
  });

  test('the open-role grader requires the one role question with all three options', () => {
    withWorkspace('resolve-workspace/open-role-decision-needed', (scenario, ws) => {
      const good = [
        'Options: target | dependency | unrelated',
        'Recommendation: target - orders-api computes the charged amount',
        'decision needed: Is orders-api a change target of this item?',
      ].join('\n');
      const verify = (reply) => scenario.verify({ reply, context: ws.context });

      assert.doesNotThrow(() => verify(good));
      assert.throws(() => verify(good.replace('target | dependency | unrelated', 'target | dependency')));
      assert.throws(() => verify(good.replace('Is orders-api a change target', 'Which repo changes')));
      assert.throws(() => verify('done'));
    });
  });
});
