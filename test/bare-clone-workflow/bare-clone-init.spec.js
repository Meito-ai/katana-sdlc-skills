import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT_PATH = fileURLToPath(
  new URL('../../src/skills/sdlc/workspace/bare-clone-workflow/scripts/bare-clone-init.mjs', import.meta.url),
);

function git(cwd, env, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed (${result.status}): ${result.stderr}`);
  }
  return result.stdout.trim();
}

function setupFixture(t, { defaultBranch = 'main', branches = [], headMode = 'default' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'bare-clone-init-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const gitconfig = join(root, '.gitconfig');
  writeFileSync(gitconfig, '');
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: gitconfig,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };

  const seed = join(root, 'seed');
  mkdirSync(seed, { recursive: true });
  git(seed, env, 'init', '-q', '-b', defaultBranch);
  writeFileSync(join(seed, 'README.md'), `# ${defaultBranch}\n`);
  git(seed, env, 'add', 'README.md');
  git(seed, env, 'commit', '-q', '-m', `init ${defaultBranch}`);

  for (const branch of branches) {
    git(seed, env, 'checkout', '-q', '-b', branch, defaultBranch);
    writeFileSync(join(seed, `${branch}.txt`), `on ${branch}\n`);
    git(seed, env, 'add', `${branch}.txt`);
    git(seed, env, 'commit', '-q', '-m', `add ${branch}`);
  }

  git(seed, env, 'checkout', '-q', defaultBranch);

  const remote = join(root, 'remote.git');
  git(root, env, 'clone', '-q', '--bare', seed, remote);

  if (headMode === 'unborn') {
    git(remote, env, 'symbolic-ref', 'HEAD', 'refs/heads/nonexistent');
  } else if (headMode === 'ambiguous') {
    const sha = git(remote, env, 'rev-parse', `refs/heads/${defaultBranch}`);
    git(remote, env, 'branch', 'other-same-commit', sha);
    writeFileSync(join(remote, 'HEAD'), `${sha}\n`);
  }

  // The container sits below a folder with a space and a non-ASCII letter, as a user directory may.
  return { container: join(root, 'Sam Lée', 'widget'), env, remote };
}

function runInit(args, env) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], { encoding: 'utf8', env });
}

describe('bare-clone-init.mjs', () => {
  test('initializes a bare-clone container, default-branch worktree, and VS Code workspace file', (t) => {
    const { container, env, remote } = setupFixture(t);

    const result = runInit([remote, container], env);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(git(join(container, '.bare'), env, 'rev-parse', '--is-bare-repository'), 'true');
    assert.equal(readFileSync(join(container, '.git'), 'utf8'), 'gitdir: ./.bare\n');
    assert.equal(git(container, env, 'config', 'remote.origin.fetch'), '+refs/heads/*:refs/remotes/origin/*');
    assert.equal(git(container, env, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'), 'origin/main');

    const worktree = join(container, 'main');
    assert.equal(git(worktree, env, 'branch', '--show-current'), 'main');
    assert.equal(git(worktree, env, 'rev-parse', '--abbrev-ref', '@{upstream}'), 'origin/main');
    assert.equal(readFileSync(join(worktree, 'README.md'), 'utf8'), '# main\n');

    const workspacePath = join(container, 'widget.code-workspace');
    assert.ok(existsSync(workspacePath), 'expected workspace file to be created');
    assert.deepEqual(JSON.parse(readFileSync(workspacePath, 'utf8')), {
      folders: [{ name: 'main', path: 'main' }],
      settings: {},
    });
  });

  test('skips creating a workspace file when --no-workspace is passed', (t) => {
    const { container, env, remote } = setupFixture(t);

    const result = runInit(['--no-workspace', remote, container], env);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(git(join(container, 'main'), env, 'branch', '--show-current'), 'main');
    const workspaces = readdirSync(container).filter((name) => name.endsWith('.code-workspace'));
    assert.deepEqual(workspaces, []);
  });

  test('checks out the explicitly requested initial branch and records it in the workspace file', (t) => {
    const { container, env, remote } = setupFixture(t, { branches: ['develop'] });

    const result = runInit([remote, container, 'develop'], env);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(join(container, 'main')), false);
    assert.equal(git(join(container, 'develop'), env, 'branch', '--show-current'), 'develop');
    assert.equal(readFileSync(join(container, 'develop', 'develop.txt'), 'utf8'), 'on develop\n');
    assert.equal(git(container, env, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD'), 'origin/main');

    const workspace = JSON.parse(readFileSync(join(container, 'widget.code-workspace'), 'utf8'));
    assert.deepEqual(workspace.folders, [{ name: 'develop', path: 'develop' }]);
  });

  test('keeps an existing workspace file instead of creating a second one', (t) => {
    const { container, env, remote } = setupFixture(t);
    mkdirSync(container, { recursive: true });
    const existing = join(container, 'custom.code-workspace');
    writeFileSync(existing, '{"folders":[]}\n');

    const result = runInit([remote, container], env);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(existing, 'utf8'), '{"folders":[]}\n');
    assert.equal(existsSync(join(container, 'widget.code-workspace')), false);
  });

  test('refuses to overwrite when the .bare directory already exists', (t) => {
    const { container, env, remote } = setupFixture(t);
    const bareDir = join(container, '.bare');
    mkdirSync(bareDir, { recursive: true });
    const sentinel = join(bareDir, 'sentinel.txt');
    writeFileSync(sentinel, 'do-not-touch\n');

    const result = runInit([remote, container], env);

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /\.bare already exists\. Aborting\./);
    assert.equal(readFileSync(sentinel, 'utf8'), 'do-not-touch\n');
    assert.equal(existsSync(join(container, '.git')), false);
  });

  test('run again, it finishes an interrupted setup and then changes nothing', (t) => {
    const { container, env, remote } = setupFixture(t);
    // A folder in the worktree's place stops the run after the clone, as an interruption there does.
    mkdirSync(join(container, 'main'), { recursive: true });
    writeFileSync(join(container, 'main', 'notes.txt'), 'mine\n');
    assert.notEqual(runInit([remote, container], env).status, 0);
    assert.ok(existsSync(join(container, '.bare', 'HEAD')));
    assert.equal(readFileSync(join(container, 'main', 'notes.txt'), 'utf8'), 'mine\n');
    rmSync(join(container, 'main'), { recursive: true });

    const resumed = runInit([remote, container], env);
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.equal(git(join(container, 'main'), env, 'branch', '--show-current'), 'main');

    writeFileSync(join(container, 'main', 'README.md'), 'edited\n');
    const config = readFileSync(join(container, '.bare', 'config'), 'utf8');
    const repeated = runInit([remote, container], env);
    assert.equal(repeated.status, 0, repeated.stderr);
    assert.equal(readFileSync(join(container, 'main', 'README.md'), 'utf8'), 'edited\n');
    assert.equal(readFileSync(join(container, '.bare', 'config'), 'utf8'), config);
    assert.deepEqual(readdirSync(container).sort(), ['.bare', '.git', 'main', 'widget.code-workspace']);
  });

  test('does not call a half-made or missing worktree done', (t) => {
    const { container, env, remote } = setupFixture(t);
    assert.equal(runInit([remote, container], env).status, 0);
    // What git leaves when it is killed during the checkout.
    git(container, env, 'worktree', 'lock', '--reason', 'initializing', 'main');
    assert.match(runInit([remote, container], env).stderr, /git was interrupted while it created/);

    git(container, env, 'worktree', 'unlock', 'main');
    rmSync(join(container, 'main'), { recursive: true });
    assert.match(runInit([remote, container], env).stderr, /nothing is there[^]*git worktree prune/);
  });

  test('refuses a folder that already holds a plain clone or a clone of something else', (t) => {
    const { container, env, remote } = setupFixture(t);
    git(join(remote, '..'), env, 'clone', '-q', remote, container);
    assert.match(runInit([remote, container], env).stderr, /already holds another git repository/);

    const other = `${container}-2`;
    assert.equal(runInit([remote, other], env).status, 0);
    assert.match(runInit(['git@example.com:acme/widget.git', other], env).stderr, /\.bare already exists\. Aborting\./);
    assert.equal(git(other, env, 'config', 'remote.origin.url'), remote);
  });

  for (const [label, headMode] of [
    ['an unborn HEAD', 'unborn'],
    ['an ambiguous detached HEAD', 'ambiguous'],
  ]) {
    test(`reports an explicit error when cloning a remote with ${label} and no initial branch`, (t) => {
      const { container, env, remote } = setupFixture(t, { defaultBranch: 'trunk', headMode });

      const result = runInit([remote, container], env);

      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Error: could not determine the remote default branch\. Pass it as the third argument\./);
      assert.equal(existsSync(join(container, 'trunk')), false);
    });
  }

  test('succeeds on a remote with no default HEAD when an explicit initial branch is passed', (t) => {
    const { container, env, remote } = setupFixture(t, { defaultBranch: 'trunk', headMode: 'unborn' });

    const result = runInit([remote, container, 'trunk'], env);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(git(join(container, 'trunk'), env, 'branch', '--show-current'), 'trunk');
    assert.equal(readFileSync(join(container, 'trunk', 'README.md'), 'utf8'), '# trunk\n');

    const workspace = JSON.parse(readFileSync(join(container, 'widget.code-workspace'), 'utf8'));
    assert.deepEqual(workspace.folders, [{ name: 'trunk', path: 'trunk' }]);
  });
});
