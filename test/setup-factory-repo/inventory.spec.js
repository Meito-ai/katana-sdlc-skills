import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, test } from 'node:test';

import { parseRemote, scanRepos, teamFolder } from '../../src/skills/setup-factory-repo/scripts/inventory.mjs';

// Every git call the script makes reads this file as its global config, never the host's own, whose
// url.*.insteadOf rules would otherwise rewrite the fixtures' remotes. A test that needs a rule writes it here.
const GLOBAL_CONFIG = join(mkdtempSync(join(tmpdir(), 'factory-repo-gitconfig-')), 'gitconfig');
writeFileSync(GLOBAL_CONFIG, '');

// A real git call, used to build fixtures and as the default runner the script exercises them with.
function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

// Real git for everything, under GLOBAL_CONFIG. `gh` behaves as if absent, so visibility is always
// 'unknown'. `ssh -G <host>` answers from SSH_HOSTS (host -> the hostname ~/.ssh/config resolves it
// to), else as a host no ssh config entry renames, so the host machine's ~/.ssh/config never leaks in.
const SSH_HOSTS = {};
function run(command, args, cwd) {
  if (command === 'gh') return null;
  if (command === 'ssh') {
    const host = args.at(-1);
    return `user git\nhostname ${SSH_HOSTS[host] ?? host}\nport 22`;
  }
  const result = spawnSync(command, args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: GLOBAL_CONFIG } });
  if (result.status !== 0) return null;
  return result.stdout.trim();
}

afterEach(() => {
  for (const host of Object.keys(SSH_HOSTS)) delete SSH_HOSTS[host];
});

function withGlobalConfig(text, body) {
  writeFileSync(GLOBAL_CONFIG, text);
  try {
    return body();
  } finally {
    writeFileSync(GLOBAL_CONFIG, '');
  }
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

/** A bare-clone container `<root>/<name>`: `.bare/`, a `.git` file pointing at it, a `main` worktree. */
function initBareContainer(root, name) {
  const seed = join(root, `.seed-${name}`);
  initRepo(seed, { remote: `git@github.com:acme/${name}.git` });
  git(seed, 'branch', '-m', 'main');

  const container = join(root, name);
  mkdirSync(container, { recursive: true });
  git(root, 'clone', '--bare', '-q', seed, join(container, '.bare'));
  writeFileSync(join(container, '.git'), 'gitdir: ./.bare\n');
  // `clone` points origin at the seed's local path; repoint it to the real remote under test.
  git(container, 'remote', 'set-url', 'origin', `git@github.com:acme/${name}.git`);
  git(container, 'worktree', 'add', '-q', './main', 'main');
  return container;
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
    initBareContainer(root, 'team-factory');
    git(join(root, 'team-factory'), 'worktree', 'add', '-q', '-b', 'feat-x', './feat-x', 'main');

    // The `.seed-*` dotdir is never descended into, so it never appears in the results.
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

describe('remotes carry the real host', () => {
  test('a remote an insteadOf rule rewrote to an SSH alias is reported with its original host', () => {
    const root = tempRoot();
    initRepo(join(root, 'widget'), { remote: 'git@github.com:acme/widget.git' });
    SSH_HOSTS['github-work'] = 'github.com';

    const [entry] = withGlobalConfig('[url "git@github-work:acme/"]\n\tinsteadOf = git@github.com:acme/\n', () => scanRepos(root, { run }));

    assert.equal(entry.remote, 'git@github.com:acme/widget.git');
    assert.equal(entry.rawRemote, 'git@github-work:acme/widget.git');
    assert.equal(entry.unresolvedAlias, false);
  });

  test('an SSH host alias no insteadOf rule maps back is flagged, its URL left as it is', () => {
    const root = tempRoot();
    initRepo(join(root, 'widget'), { remote: 'git@github-home:acme/widget.git' });
    SSH_HOSTS['github-home'] = 'github.com';

    const [entry] = scanRepos(root, { run });

    assert.equal(entry.remote, 'git@github-home:acme/widget.git');
    assert.equal(entry.unresolvedAlias, true);
  });

  test('a shorthand rule (`gh:`) is never reversed into, so a canonical remote stays canonical', () => {
    const root = tempRoot();
    initRepo(join(root, 'widget'), { remote: 'git@github.com:acme/widget.git' });

    const [entry] = withGlobalConfig('[url "git@github.com:"]\n\tinsteadOf = gh:\n', () => scanRepos(root, { run }));

    assert.equal(entry.remote, 'git@github.com:acme/widget.git');
    assert.equal(entry.unresolvedAlias, false);
  });

  test('a canonical remote no rule matches is reported unchanged and unflagged', () => {
    const root = tempRoot();
    initRepo(join(root, 'widget'), { remote: 'git@github.com:acme/widget.git' });

    const [entry] = withGlobalConfig('[url "git@github-work:other/"]\n\tinsteadOf = git@github.com:other/\n', () => scanRepos(root, { run }));

    assert.equal(entry.remote, 'git@github.com:acme/widget.git');
    assert.equal(entry.rawRemote, 'git@github.com:acme/widget.git');
    assert.equal(entry.unresolvedAlias, false);
  });

  test('a self-hosted SSH host that resolves as written is not flagged', () => {
    const root = tempRoot();
    initRepo(join(root, 'widget'), { remote: 'git@git.example.internal:team/widget.git' });

    const [entry] = scanRepos(root, { run });

    assert.equal(entry.unresolvedAlias, false);
  });
});

describe('teamFolder', () => {
  test('a plain clone, a bare-clone container and its worktree all resolve to the folder holding them', () => {
    const root = tempRoot();
    initRepo(join(root, 'widget'));
    const container = initBareContainer(root, 'team-factory');
    const expected = realpathSync(root);

    assert.equal(teamFolder(join(root, 'widget'), { run }), expected);
    assert.equal(teamFolder(container, { run }), expected);
    assert.equal(teamFolder(join(container, 'main'), { run }), expected);
  });

  test('a folder that is no repo is the team folder itself', () => {
    const root = tempRoot();
    initRepo(join(root, 'widget'));

    assert.equal(teamFolder(root, { run }), realpathSync(root));
  });
});

