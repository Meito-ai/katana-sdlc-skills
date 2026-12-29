import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { gitFixture } from '../helpers/git-fixture.js';

const SCRIPT_PATH = fileURLToPath(
  new URL('../../src/skills/sdlc/workspace/bare-clone-workflow/scripts/bare-clone-init.mjs', import.meta.url),
);

function setupFixture(t, { defaultBranch = 'main', branches = [], headMode = 'default' } = {}) {
  const fixture = gitFixture(t);
  const { root, git, commit } = fixture;
  const remote = fixture.remote({ 'README.md': `# ${defaultBranch}\n` }, defaultBranch);
  for (const branch of branches) {
    git(join(root, 'seed'), 'checkout', '-q', '-b', branch, defaultBranch);
    commit(join(root, 'seed'), { [`${branch}.txt`]: `on ${branch}\n` });
    git(join(root, 'seed'), 'push', '-q', remote, branch);
  }
  if (headMode === 'unborn') {
    git(remote, 'symbolic-ref', 'HEAD', 'refs/heads/nonexistent');
  } else if (headMode === 'ambiguous') {
    const sha = git(remote, 'rev-parse', `refs/heads/${defaultBranch}`);
    git(remote, 'branch', 'other-same-commit', sha);
    writeFileSync(join(remote, 'HEAD'), `${sha}\n`);
  }
  return { container: join(root, 'widget'), git, init: (args) => fixture.node(SCRIPT_PATH, args), remote };
}

describe('bare-clone-init.mjs', () => {
  test('initializes a bare-clone container, default-branch worktree, and VS Code workspace file', (t) => {
    const { container, git, init, remote } = setupFixture(t);

    const result = init([remote, container]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(git(join(container, '.bare'), 'rev-parse', '--is-bare-repository'), 'true');
    assert.equal(readFileSync(join(container, '.git'), 'utf8'), 'gitdir: ./.bare\n');
    assert.equal(git(container, 'config', 'remote.origin.fetch'), '+refs/heads/*:refs/remotes/origin/*');
    assert.equal(git(container, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'), 'origin/main');

    const worktree = join(container, 'main');
    assert.equal(git(worktree, 'branch', '--show-current'), 'main');
    assert.equal(git(worktree, 'rev-parse', '--abbrev-ref', '@{upstream}'), 'origin/main');
    assert.equal(readFileSync(join(worktree, 'README.md'), 'utf8'), '# main\n');

    const workspacePath = join(container, 'widget.code-workspace');
    assert.ok(existsSync(workspacePath), 'expected workspace file to be created');
    assert.deepEqual(JSON.parse(readFileSync(workspacePath, 'utf8')), {
      folders: [{ name: 'main', path: 'main' }],
      settings: {},
    });
  });

  test('skips creating a workspace file when --no-workspace is passed', (t) => {
    const { container, git, init, remote } = setupFixture(t);

    const result = init(['--no-workspace', remote, container]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(git(join(container, 'main'), 'branch', '--show-current'), 'main');
    const workspaces = readdirSync(container).filter((name) => name.endsWith('.code-workspace'));
    assert.deepEqual(workspaces, []);
  });

  test('checks out the explicitly requested initial branch and records it in the workspace file', (t) => {
    const { container, git, init, remote } = setupFixture(t, { branches: ['develop'] });

    const result = init([remote, container, 'develop']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(container, 'main')), false);
    assert.equal(git(join(container, 'develop'), 'branch', '--show-current'), 'develop');
    assert.equal(readFileSync(join(container, 'develop', 'develop.txt'), 'utf8'), 'on develop\n');
    assert.equal(git(container, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'), 'origin/main');

    const workspace = JSON.parse(readFileSync(join(container, 'widget.code-workspace'), 'utf8'));
    assert.deepEqual(workspace.folders, [{ name: 'develop', path: 'develop' }]);
  });

  test('keeps an existing workspace file instead of creating a second one', (t) => {
    const { container, git, init, remote } = setupFixture(t);
    mkdirSync(container, { recursive: true });
    const existing = join(container, 'custom.code-workspace');
    writeFileSync(existing, '{"folders":[]}\n');

    const result = init([remote, container]);

    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(readFileSync(existing, 'utf8')), { folders: [{ name: 'main', path: 'main' }] });
    assert.equal(existsSync(join(container, 'widget.code-workspace')), false);
  });

  test('refuses to overwrite when the .bare directory already exists', (t) => {
    const { container, git, init, remote } = setupFixture(t);
    const bareDir = join(container, '.bare');
    mkdirSync(bareDir, { recursive: true });
    const sentinel = join(bareDir, 'sentinel.txt');
    writeFileSync(sentinel, 'do-not-touch\n');

    const result = init([remote, container]);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /\.bare already exists\. Aborting\./);
    assert.equal(readFileSync(sentinel, 'utf8'), 'do-not-touch\n');
    assert.equal(existsSync(join(container, '.git')), false);
  });

  test('run again, it finishes an interrupted setup and then changes nothing', (t) => {
    const { container, git, init, remote } = setupFixture(t);
    // A folder in the worktree's place stops the run after the clone, as an interruption there does.
    mkdirSync(join(container, 'main'), { recursive: true });
    writeFileSync(join(container, 'main', 'notes.txt'), 'mine\n');
    assert.notEqual(init([remote, container]).status, 0);
    assert.ok(existsSync(join(container, '.bare', 'HEAD')));
    assert.equal(readFileSync(join(container, 'main', 'notes.txt'), 'utf8'), 'mine\n');
    rmSync(join(container, 'main'), { recursive: true });

    const resumed = init([remote, container]);
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.equal(git(join(container, 'main'), 'branch', '--show-current'), 'main');

    writeFileSync(join(container, 'main', 'README.md'), 'edited\n');
    const config = readFileSync(join(container, '.bare', 'config'), 'utf8');
    const repeated = init([remote, container]);
    assert.equal(repeated.status, 0, repeated.stderr);
    assert.equal(readFileSync(join(container, 'main', 'README.md'), 'utf8'), 'edited\n');
    assert.equal(readFileSync(join(container, '.bare', 'config'), 'utf8'), config);
    assert.deepEqual(readdirSync(container).sort(), ['.bare', '.git', 'main', 'widget.code-workspace']);
  });

  test('a second branch gets a registered worktree, and a tag is refused', (t) => {
    const { container, git, init, remote } = setupFixture(t, { branches: ['develop'] });
    git(remote, 'tag', 'v1', 'main');
    assert.match(init([remote, container, 'v1']).stderr, /no branch named v1/);
    assert.equal(init([remote, container]).status, 0);
    assert.equal(init([remote, container, 'develop']).status, 0);
    const { folders } = JSON.parse(readFileSync(join(container, 'widget.code-workspace'), 'utf8'));
    assert.deepEqual(folders.map(({ path }) => path), ['main', 'develop']);
  });

  test('does not call a half-made or missing worktree done', (t) => {
    const { container, git, init, remote } = setupFixture(t);
    assert.equal(init([remote, container]).status, 0);
    // What git leaves when it is killed during the checkout.
    git(container, 'worktree', 'lock', '--reason', 'initializing', 'main');
    assert.match(init([remote, container]).stderr, /git was interrupted while it created/);

    git(container, 'worktree', 'unlock', 'main');
    rmSync(join(container, 'main'), { recursive: true });
    assert.match(init([remote, container]).stderr, /nothing is there[^]*git worktree prune/);
  });

  test('refuses a folder that already holds a plain clone or a clone of something else', (t) => {
    const { container, git, init, remote } = setupFixture(t);
    git(join(remote, '..'), 'clone', '-q', remote, container);
    assert.match(init([remote, container]).stderr, /already holds another git repository/);

    const other = `${container}-2`;
    assert.equal(init([remote, other]).status, 0);
    assert.match(init(['git@example.com:acme/widget.git', other]).stderr, /\.bare already exists\. Aborting\./);
    assert.equal(git(other, 'config', 'remote.origin.url'), remote);
  });

  for (const [label, headMode] of [
    ['an unborn HEAD', 'unborn'],
    ['an ambiguous detached HEAD', 'ambiguous'],
  ]) {
    test(`reports an explicit error when cloning a remote with ${label} and no initial branch`, (t) => {
      const { container, git, init, remote } = setupFixture(t, { defaultBranch: 'trunk', headMode });

      const result = init([remote, container]);

      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Error: could not determine the remote default branch\. Pass it as the third argument\./);
      assert.equal(existsSync(join(container, 'trunk')), false);
    });
  }

  test('succeeds on a remote with no default HEAD when an explicit initial branch is passed', (t) => {
    const { container, git, init, remote } = setupFixture(t, { defaultBranch: 'trunk', headMode: 'unborn' });

    const result = init([remote, container, 'trunk']);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(git(join(container, 'trunk'), 'branch', '--show-current'), 'trunk');
    assert.equal(readFileSync(join(container, 'trunk', 'README.md'), 'utf8'), '# trunk\n');

    const workspace = JSON.parse(readFileSync(join(container, 'widget.code-workspace'), 'utf8'));
    assert.deepEqual(workspace.folders, [{ name: 'trunk', path: 'trunk' }]);
  });
});
