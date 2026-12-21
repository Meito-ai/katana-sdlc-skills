import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

test('new worktrees install locked skills once and surface install failures', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'katana-worktree-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = {
    ...process.env, PATH: `${root}:${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
  };
  const options = { cwd: root, env, encoding: 'utf8', stdio: 'pipe' };
  const git = (...args) => execFileSync('git', args, options);
  const install = () => spawnSync('sh', [resolve('scripts/post-checkout'), '--install'], options);

  git('init', '-q', '-b', 'main');
  for (const file of ['apm.yml', 'apm.lock.yaml']) writeFileSync(join(root, file), '');
  git('add', 'apm.yml', 'apm.lock.yaml');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'seed');
  writeFileSync(join(root, 'apm'), '#!/bin/sh\necho "$*" >> calls\nexit "${APM_EXIT:-0}"\n', { mode: 0o755 });

  git('config', 'core.hooksPath', 'custom-hooks');
  assert.equal(install().status, 1);
  git('config', '--unset', 'core.hooksPath');
  const result = install();
  assert.equal(result.status, 0, result.stderr);
  git('worktree', 'add', '-q', '--detach', 'new tree');
  git('-C', 'new tree', 'checkout', '-q', '--', 'apm.yml');
  git('-C', 'new tree', 'checkout', '-q', '--detach', 'HEAD');
  assert.equal(readFileSync(join(root, 'new tree/calls'), 'utf8'), 'install --frozen\n');

  env.APM_EXIT = '1';
  assert.throws(() => git('worktree', 'add', '-q', '--detach', 'broken'), /apm install --frozen/);

  const hook = join(root, '.git/hooks/post-checkout');
  writeFileSync(hook, '# existing hook\n');
  assert.equal(install().status, 1);
  assert.equal(readFileSync(hook, 'utf8'), '# existing hook\n');
});
