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
  writeFileSync(join(root, 'apm'), `#!/bin/sh
echo "$*" >> calls
if [ "$APM_EXIT" ]; then exit "$APM_EXIT"; fi
for dir in .agents .claude; do
  mkdir -p "$dir/skills/implement-issue"
  touch "$dir/skills/implement-issue/SKILL.md"
done
`, { mode: 0o755 });

  const add = (...args) => spawnSync(process.execPath,
    [resolve('scripts/add-worktree.js'), ...args], options);
  // A plain clone shares no workspace file with its siblings.
  git('clone', '-q', '.', 'plain');
  const unrelated = join(root, 'other.code-workspace');
  writeFileSync(unrelated, '{"folders":[]}');
  options.cwd = join(root, 'plain');
  const plain = add('fix-plain');
  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(readFileSync(join(root, 'fix-plain/calls'), 'utf8'), 'install --frozen\n');
  assert.equal(readFileSync(unrelated, 'utf8'), '{"folders":[]}');

  options.cwd = root;
  const container = join(root, 'container');
  git('clone', '-q', '--bare', '.', join(container, '.bare'));
  writeFileSync(join(container, '.git'), 'gitdir: ./.bare\n');
  const workspace = join(container, 'container.code-workspace');
  writeFileSync(workspace, '{"folders":[{"name":"main","path":"main"}]}');
  options.cwd = container;
  git('worktree', 'add', '-q', 'main', 'main');
  options.cwd = join(container, 'main');
  git('update-ref', 'refs/remotes/origin/main', 'main');
  const direct = add('fix-direct', '../../external tree', 'main');
  assert.equal(direct.status, 0, direct.stderr);
  assert.equal(readFileSync(join(root, 'external tree/calls'), 'utf8'), 'install --frozen\n');
  assert.deepEqual(JSON.parse(readFileSync(workspace)).folders, [
    { name: 'main', path: 'main' }, { name: 'fix-direct', path: '../external tree' },
  ]);

  env.APM_EXIT = '0'; // APM exits successfully but writes no skills.
  const incomplete = add('fix-incomplete');
  assert.equal(incomplete.status, 1);
  assert.match(incomplete.stderr, /Missing implement-issue/);
  delete env.APM_EXIT;

  git('config', 'core.hooksPath', 'custom-hooks');
  assert.equal(install().status, 1);
  git('config', '--unset', 'core.hooksPath');
  const result = install();
  assert.equal(result.status, 0, result.stderr);
  const hooked = add('fix-hooked');
  assert.equal(hooked.status, 0, hooked.stderr);
  git('-C', '../fix-hooked', 'checkout', '-q', '--', 'apm.yml');
  git('-C', '../fix-hooked', 'checkout', '-q', '--detach', 'HEAD');
  assert.equal(readFileSync(join(container, 'fix-hooked/calls'), 'utf8'), 'install --frozen\n');

  env.APM_EXIT = '1';
  assert.throws(() => git('worktree', 'add', '-q', '--detach', 'broken'), /apm install --frozen/);

  const hook = join(container, '.bare/hooks/post-checkout');
  writeFileSync(hook, '# existing hook\n');
  assert.equal(install().status, 1);
  assert.equal(readFileSync(hook, 'utf8'), '# existing hook\n');
});
