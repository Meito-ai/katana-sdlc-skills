import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { parseRemote, scanRepos } from '../../src/skills/setup-factory-repo/scripts/inventory.mjs';

// A real git call, used to build fixtures and as the default runner the script exercises them with.
function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

// defaultRun delegates to real git for everything, but forces `gh` to behave as if it were absent,
// so visibility is deterministically 'unknown' regardless of the sandbox's own gh install/auth state.
function run(command, args, cwd) {
  if (command === 'gh') return null;
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) return null;
  return result.stdout.trim();
}

function initRepo(dir, { remote } = {}) {
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.email', 'a@example.com');
  git(dir, 'config', 'user.name', 'Test');
  writeFileSync(join(dir, 'README.md'), 'hello\n');
  git(dir, 'add', 'README.md');
  git(dir, 'commit', '-q', '-m', 'init');
  if (remote) git(dir, 'remote', 'add', 'origin', remote);
}

function tempRoot() {
  return mkdtempSync(join(tmpdir(), 'factory-repo-inventory-'));
}

describe('parseRemote', () => {
  test('parses an SSH URL', () => {
    assert.deepEqual(parseRemote('git@github.com:acme/widget.git'), { owner: 'acme', name: 'widget' });
  });

  test('parses an HTTPS URL without a trailing .git', () => {
    assert.deepEqual(parseRemote('https://github.com/acme/widget'), { owner: 'acme', name: 'widget' });
  });

  test('returns null for no URL', () => {
    assert.equal(parseRemote(null), null);
  });
});

describe('scanRepos', () => {
  test('reports a plain clone as one entry with layout "plain"', () => {
    const root = tempRoot();
    initRepo(join(root, 'widget'), { remote: 'git@github.com:acme/widget.git' });

    const entries = scanRepos(root, { run });

    assert.equal(entries.length, 1);
    assert.equal(entries[0].layout, 'plain');
    assert.equal(entries[0].name, 'widget');
    assert.equal(entries[0].owner, 'acme');
  });

  test('merges a bare-clone container\'s worktrees into one entry', () => {
    const root = tempRoot();
    const seed = join(root, '.seed');
    initRepo(seed, { remote: 'git@github.com:acme/team-factory.git' });
    git(seed, 'branch', '-m', 'main');

    const container = join(root, 'team-factory');
    mkdirSync(container, { recursive: true });
    git(root, 'clone', '--bare', '-q', seed, join(container, '.bare'));
    writeFileSync(join(container, '.git'), 'gitdir: ./.bare\n');
    // `clone` points origin at the seed's local path; repoint it to the real remote under test.
    git(container, 'remote', 'set-url', 'origin', 'git@github.com:acme/team-factory.git');
    git(container, 'worktree', 'add', '-q', './main', 'main');
    git(container, 'worktree', 'add', '-q', '-b', 'feat-x', './feat-x', 'main');

    // `.seed` is a dotdir, so scanRepos never descends into it; it never appears in the results.
    const entries = scanRepos(root, { run });

    assert.equal(entries.length, 1);
    assert.equal(entries[0].layout, 'bare-clone');
    assert.deepEqual(entries[0].worktrees, ['feat-x', 'main']);
    assert.equal(entries[0].owner, 'acme');
    assert.equal(entries[0].name, 'team-factory');
  });

  test('skips a repo sitting inside a dependency folder', () => {
    const root = tempRoot();
    initRepo(join(root, 'app'), { remote: 'git@github.com:acme/app.git' });
    // Not nested inside another repo: a sibling `vendor/` holding a template repo of its own, which
    // must never surface as a team repo in its own right.
    initRepo(join(root, 'vendor', 'some-template'), { remote: 'git@github.com:other/some-template.git' });

    const entries = scanRepos(root, { run });

    assert.deepEqual(entries.map((entry) => entry.name), ['app']);
  });

  test('reports two same-named repos under different owners as separate entries', () => {
    const root = tempRoot();
    initRepo(join(root, 'org-a-widget'), { remote: 'git@github.com:org-a/widget.git' });
    initRepo(join(root, 'org-b-widget'), { remote: 'https://github.com/org-b/widget.git' });

    const entries = scanRepos(root, { run });

    assert.equal(entries.length, 2);
    const byOwner = Object.fromEntries(entries.map((entry) => [entry.owner, entry]));
    assert.equal(byOwner['org-a'].name, 'widget');
    assert.equal(byOwner['org-b'].name, 'widget');
  });

  test('a repo with no remote reports null remote/owner, its directory name, and unknown visibility', () => {
    const root = tempRoot();
    initRepo(join(root, 'local-only'));

    const entries = scanRepos(root, { run });

    assert.equal(entries.length, 1);
    assert.equal(entries[0].remote, null);
    assert.equal(entries[0].owner, null);
    assert.equal(entries[0].name, 'local-only');
    assert.equal(entries[0].visibility, 'unknown');
  });
});
