import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { bindings, git, issue, teamFolder } from '../helpers/team-fixture.js';

const TARGETS = fileURLToPath(new URL('../../src/skills/sdlc/flows/implement-issue/scripts/targets.mjs', import.meta.url));
const BRANCH = 'feat-mei-1-order-total';

/** Runs targets.mjs with the given bindings and issue, written to a scratch folder outside every repo. */
function targets(command, t, { workspace = bindings(t), scope = issue(), args = [] } = {}) {
  const io = mkdtempSync(join(tmpdir(), 'katana-targets-io-'));
  try {
    writeFileSync(join(io, 'workspace.md'), workspace);
    writeFileSync(join(io, 'issue.md'), scope);
    const run = spawnSync(
      process.execPath,
      [TARGETS, command, '--workspace', join(io, 'workspace.md'), '--scope', join(io, 'issue.md'), '--branch', BRANCH, ...args],
      { encoding: 'utf8' },
    );
    return { status: run.status, stderr: run.stderr, json: run.stdout.trim() ? JSON.parse(run.stdout) : null };
  } finally {
    rmSync(io, { recursive: true, force: true });
  }
}

function withTeam(options, fn) {
  const t = teamFolder(options);
  try {
    fn(t);
  } finally {
    t.cleanup();
  }
}

const branches = (repo) => git(repo, 'branch', '--format=%(refname:short)').split('\n').filter(Boolean).sort();

describe('targets.mjs: a target that is not available blocks implementation (AC2)', () => {
  test('a target missing from disk ends blocked naming it, and no repo gets a branch', () => {
    withTeam({ missing: ['orders-api'] }, (t) => {
      const workspace = bindings(t, { unavailable: { 'orders-api': 'not on disk; clone from git@example.test:orders-api.git' } });
      for (const command of ['plan', 'prepare']) {
        const run = targets(command, t, { workspace });
        assert.equal(run.status, 1, run.stderr);
        assert.match(run.json.blocked, /^target orders-api unavailable \(not on disk; clone from git@example\.test:orders-api\.git\)$/);
      }
      assert.deepEqual(branches(t.home), ['main']);
      assert.deepEqual(branches(t.shopWeb), ['main']);
      assert.equal(git(t.home, 'status', '--porcelain'), '');
    });
  });
});

describe('targets.mjs: roles are revalidated against the issue before any branch (AC1)', () => {
  test('a role the workspace and the Repository scope disagree on refuses, naming each difference', () => {
    withTeam({}, (t) => {
      const workspace = bindings(t, { roles: { payments: 'target', 'orders-api': 'unrelated' } });
      for (const command of ['plan', 'prepare']) {
        const run = targets(command, t, { workspace });
        assert.equal(run.status, 1, run.stderr);
        assert.equal(run.json.blocked, 'scope differs from the workspace: orders-api, payments');
        assert.deepEqual(run.json.differences, [
          { repo: 'orders-api', scope: 'target', workspace: 'unrelated' },
          { repo: 'payments', scope: 'dependency', workspace: 'target' },
        ]);
      }
      assert.deepEqual(branches(t.shopWeb), ['main']);
      assert.deepEqual(branches(t.ordersApi), ['main']);
    });
  });

  test('a dependency the scope lacks refuses too: it must be added to the issue first', () => {
    withTeam({}, (t) => {
      const scope = issue({ roles: { payments: 'unrelated' } });
      const run = targets('plan', t, { scope });
      assert.equal(run.status, 1, run.stderr);
      assert.deepEqual(run.json.differences, [{ repo: 'payments', scope: 'none', workspace: 'dependency' }]);
    });
  });

  test('an issue with no Repository scope, or a workspace with no target, refuses', () => {
    withTeam({}, (t) => {
      const noScope = targets('plan', t, { scope: '# Show the order total\n' });
      assert.equal(noScope.status, 1, noScope.stderr);
      assert.equal(noScope.json.blocked, 'issue has no Repository scope');

      const roles = { 'shop-web': 'unrelated', 'orders-api': 'unrelated' };
      const noTarget = targets('plan', t, { workspace: bindings(t, { roles }), scope: issue({ roles }) });
      assert.equal(noTarget.status, 1, noTarget.stderr);
      assert.equal(noTarget.json.blocked, 'no implementation target: the home repo is not one');
    });
  });
});

describe('targets.mjs prepare: each target gets its own branch and worktree (AC1, AC3)', () => {
  test('a bare-clone target gets a sibling worktree and a plain target its own branch; home and dependency stay put', () => {
    withTeam({}, (t) => {
      const homeHead = git(t.home, 'rev-parse', 'HEAD');
      const run = targets('prepare', t);
      assert.equal(run.status, 0, run.stderr);
      const shopBase = git(join(t.shopWeb, 'main'), 'rev-parse', 'HEAD');
      const ordersBase = git(t.ordersApi, 'rev-parse', 'HEAD');
      assert.deepEqual(run.json, {
        branch: BRANCH,
        targets: [
          { repo: 'shop-web', layout: 'bare-clone', base: 'main', baseSha: shopBase, branch: BRANCH, worktree: join(t.shopWeb, BRANCH) },
          { repo: 'orders-api', layout: 'plain', base: 'main', baseSha: ordersBase, branch: BRANCH, worktree: `${t.ordersApi}.worktrees/${BRANCH}` },
        ],
      });
      assert.equal(git(join(t.shopWeb, BRANCH), 'branch', '--show-current'), BRANCH);
      assert.equal(git(join(t.shopWeb, 'main'), 'branch', '--show-current'), 'main', 'the default-branch worktree is not switched');
      assert.equal(git(`${t.ordersApi}.worktrees/${BRANCH}`, 'branch', '--show-current'), BRANCH);
      assert.equal(git(t.ordersApi, 'branch', '--show-current'), 'main', 'the plain clone itself is not switched');
      assert.deepEqual(branches(t.home), ['main']);
      assert.equal(git(t.home, 'rev-parse', 'HEAD'), homeHead);
      assert.deepEqual(branches(t.payments), ['main']);
    });
  });

  test('a rerun reuses the prepared worktrees, so a resumed pickup lands on the same checkouts', () => {
    withTeam({}, (t) => {
      const first = targets('prepare', t);
      assert.equal(first.status, 0, first.stderr);
      const second = targets('prepare', t);
      assert.equal(second.status, 0, second.stderr);
      assert.deepEqual(second.json, first.json);
    });
  });

  test('--repo prepares only the named target, so a caller can schedule each target separately', () => {
    withTeam({}, (t) => {
      const run = targets('prepare', t, { args: ['--repo', 'orders-api'] });
      assert.equal(run.status, 0, run.stderr);
      assert.deepEqual(run.json.targets.map((target) => target.repo), ['orders-api']);
      assert.equal(git(`${t.ordersApi}.worktrees/${BRANCH}`, 'branch', '--show-current'), BRANCH);
      assert.equal(existsSync(join(t.shopWeb, BRANCH)), false);

      const unknown = targets('plan', t, { args: ['--repo', 'payments'] });
      assert.equal(unknown.status, 1, unknown.stderr);
      assert.equal(unknown.json.blocked, 'payments is not a target');
    });
  });

  test('--base overrides one target\'s base, as for a stacked blocker branch', () => {
    withTeam({}, (t) => {
      git(t.ordersApi, 'branch', 'feat-blocker');
      const run = targets('plan', t, { args: ['--base', 'orders-api=feat-blocker'] });
      assert.equal(run.status, 0, run.stderr);
      assert.deepEqual(run.json.targets.map((target) => [target.repo, target.base]), [['shop-web', 'main'], ['orders-api', 'feat-blocker']]);

      const bad = targets('plan', t, { args: ['--base', 'orders-api=no-such-branch'] });
      assert.equal(bad.status, 1, bad.stderr);
      assert.equal(bad.json.blocked, 'target orders-api: base no-such-branch does not resolve');
    });
  });

  test('uncommitted work in the clone itself is left alone, but a prepared worktree with changes refuses on rerun', () => {
    withTeam({}, (t) => {
      writeFileSync(join(t.ordersApi, 'orders.txt'), 'edited\n');
      const first = targets('prepare', t);
      assert.equal(first.status, 0, first.stderr);
      assert.equal(git(t.ordersApi, 'status', '--porcelain'), 'M orders.txt', 'the user\'s own edit stays where it was');

      writeFileSync(join(t.shopWeb, BRANCH, 'stray.txt'), 'x\n');
      const rerun = targets('prepare', t);
      assert.equal(rerun.status, 1, rerun.stderr);
      assert.equal(rerun.json.blocked, 'target shop-web has uncommitted changes: stray.txt');
    });
  });

  test('a target with no Default branch line and no origin/HEAD needs --base', () => {
    withTeam({}, (t) => {
      const workspace = bindings(t).replace(/(## orders-api[\s\S]*?)Default branch: main\n/, '$1');
      const run = targets('plan', t, { workspace });
      assert.equal(run.status, 1, run.stderr);
      assert.equal(run.json.blocked, 'target orders-api has no Default branch: pass --base orders-api=<ref>');
      assert.equal(targets('plan', t, { workspace, args: ['--base', 'orders-api=main'] }).status, 0);
    });
  });
});
