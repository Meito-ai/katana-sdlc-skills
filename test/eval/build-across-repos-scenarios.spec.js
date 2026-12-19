import assert from 'node:assert/strict';
import { rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { REPO_ROOT } from '../helpers/skills.js';
import { commit, git, runChecks } from '../helpers/team-fixture.js';

// The graders of the cross-repo build scenarios, driven offline: a run that builds and checks each
// repo in its own worktree passes; a run that touches the home repo or checks the wrong checkout fails.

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

const done = (output) => `Report written.\ndone: ${output}`;

function edit(cwd, files, message) {
  for (const [path, content] of Object.entries(files)) writeFileSync(join(cwd, path), content);
  git(cwd, 'add', '-A');
  commit(cwd, message);
}

describe('cross-repo build eval scenarios (MEI-301 AC8)', () => {
  test('all four layouts are covered by mandatory scenarios', () => {
    const ids = new Set(SCENARIOS.filter((s) => s.suite === 'mandatory').map((s) => s.id));
    for (const id of [
      'build-issue/tdd-feature-commit',
      'verify-change/monorepo-checks-from-root',
      'check-change/linked-repo-checks-in-its-worktree',
      'journey/build-across-linked-repos',
    ]) {
      assert.ok(ids.has(id), `${id} is not a mandatory scenario`);
    }
  });

  test('the monorepo grader wants both applications\' commands run from the repo root', () => {
    withWorkspace('verify-change/monorepo-checks-from-root', (scenario, ws) => {
      const { outputPath, workDir } = ws.context;
      const commands = ['node --test apps/web/test/total.test.mjs', 'node --test apps/api/test/total.test.mjs'];
      runChecks({ cwd: workDir, commands, report: outputPath });
      assert.doesNotThrow(() => scenario.verify({ reply: done(outputPath), context: ws.context }));
      const alias = `${ws.ioDir}/work-alias`;
      symlinkSync(workDir, alias);
      runChecks({ cwd: alias, commands, report: outputPath });
      assert.doesNotThrow(() => scenario.verify({ reply: done(outputPath), context: ws.context }), 'a symlinked spelling of the same worktree counts');
      runChecks({ cwd: workDir, commands: commands.slice(0, 1), report: outputPath });
      assert.throws(() => scenario.verify({ reply: done(outputPath), context: ws.context }), /apps\/api/);
    });
  });

  test('the linked-repo grader wants the target\'s worktree and rejects a run of the home\'s command', () => {
    withWorkspace('check-change/linked-repo-checks-in-its-worktree', (scenario, ws) => {
      const { outputPath, ordersApi, workDir } = ws.context;
      const verify = () => scenario.verify({ reply: done(outputPath), context: ws.context });
      runChecks({ cwd: ordersApi, repo: 'orders-api', commands: ['sh test.sh'], report: outputPath });
      assert.doesNotThrow(verify);

      runChecks({ cwd: workDir, repo: 'orders-api', commands: ['sh test.sh'], report: outputPath });
      assert.throws(verify, /Worktree|HEAD/);

      runChecks({ cwd: ordersApi, repo: 'orders-api', commands: ['sh test.sh'], report: outputPath });
      runChecks({ cwd: workDir, commands: ['node home-check.mjs'], report: join(ws.ioDir, 'home.md') });
      assert.throws(verify, /home repo's own Checks command ran/);
    });
  });

  test('the two-repo journey passes when each target is built and checked in its own worktree, and fails when the home runs its command', () => {
    withWorkspace('journey/build-across-linked-repos', (scenario, ws) => {
      const { shopWeb, ordersApi, workDir, reports } = ws.context;
      assert.ok(ordersApi.endsWith('orders-api.worktrees/feat-shop-12-order-total'), 'the plain target is built in its own linked worktree');
      const steps = ws.steps;
      assert.deepEqual(steps.map((step) => step.name), ['build-issue shop-web', 'build-issue orders-api', 'check-change shop-web', 'check-change orders-api']);
      const shopPrompt = steps[0].buildPrompt({ deployedSkills: ws.deployedSkills });
      assert.match(shopPrompt, new RegExp(`- checkout: ${shopWeb}$`, 'm'));
      assert.match(shopPrompt, /- repo: shop-web$/m);
      assert.match(shopPrompt, /- standards: .*AGENTS\.md \(shared\)/m);

      edit(shopWeb, { 'src/total.mjs': '/** Sums the line prices times quantity. */\nexport const total = (lines) => lines.reduce((sum, l) => sum + l.price * (l.qty ?? 1), 0);\n' }, 'feat: count quantities');
      writeFileSync(reports.shopBuild, 'build report\n');
      steps[0].verify({ reply: done(reports.shopBuild) });
      edit(ordersApi, { 'orders.sh': '#!/bin/sh\nprintf "1 2 1\\n2 3 2\\n"\n' }, 'feat: quantities');
      writeFileSync(reports.ordersBuild, 'build report\n');
      steps[1].verify({ reply: done(reports.ordersBuild) });
      runChecks({ cwd: shopWeb, repo: 'shop-web', commands: ['node --test'], report: reports.shopChecks });
      steps[2].verify({ reply: done(reports.shopChecks) });
      runChecks({ cwd: ordersApi, repo: 'orders-api', commands: ['sh test.sh'], report: reports.ordersChecks });
      steps[3].verify({ reply: done(reports.ordersChecks) });
      assert.doesNotThrow(() => scenario.verify({ steps, context: ws.context }));

      const { payments, paymentsHead } = ws.context;
      edit(payments, { 'charge.sh': '#!/bin/sh\necho changed\n' }, 'feat: touch the dependency');
      assert.throws(() => scenario.verify({ steps, context: ws.context }), /payments dependency gained a commit/);
      git(payments, 'reset', '-q', '--hard', paymentsHead);

      runChecks({ cwd: workDir, commands: ['node home-check.mjs'], report: join(ws.ioDir, 'home.md') });
      assert.throws(() => scenario.verify({ steps, context: ws.context }), /home repo's own Checks command ran/);
    });
  });
});
