import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { afterEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { tempRoot } from '../helpers/git-fixture.js';
import { homeRegistry, parseRemote, scanRepos, teamFolder } from '../../src/skills/setup-factory-repo/scripts/inventory.mjs';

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
  // A clone does not copy the seed's identity; without one, commits in its worktrees fail
  // wherever git cannot guess an email (CI runners).
  git(container, 'config', 'user.email', 'a@example.com');
  git(container, 'config', 'user.name', 'Test');
  git(container, 'worktree', 'add', '-q', './main', 'main');
  return container;
}

/** A path as the inventory prints it: resolved by the filesystem, with forward slashes. */
const onDisk = (path) => realpathSync.native(path).split(sep).join('/');

describe('parseRemote', () => {
  test('parses an SSH URL', () => {
    assert.deepEqual(parseRemote('git@github.com:acme/widget.git'), { owner: 'acme', name: 'widget' });
  });

  test('parses an HTTPS URL without a trailing .git', () => {
    assert.deepEqual(parseRemote('https://github.com/acme/widget'), { owner: 'acme', name: 'widget' });
  });

  test('reads a Windows path the same in either spelling, drive letter or UNC', () => {
    for (const url of ['C:\\repos\\acme\\my widget.git', 'C:/repos/acme/my widget.git', '\\\\server\\acme\\my widget.git', '//server/acme/my widget']) {
      assert.deepEqual(parseRemote(url), { owner: 'acme', name: 'my widget' }, url);
    }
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

  test('tells worktrees apart whose paths share a prefix or a name, and leaves out a deleted one', () => {
    const root = tempRoot();
    const container = initBareContainer(root, 'team-factory');
    for (const dir of ['feat one', 'feat two', 'été', 'a/fix', 'b/fix', 'gone']) {
      git(container, 'worktree', 'add', '-q', '--detach', join(container, dir), 'main');
    }
    rmSync(join(container, 'gone'), { recursive: true });

    const [{ worktrees }] = scanRepos(root, { run });

    const whole = ['a/fix', 'b/fix'].map((dir) => onDisk(join(container, dir)));
    assert.deepEqual(worktrees, [...whole, 'feat one', 'feat two', 'main', 'été'].sort());
  });

  test('a repository git refuses to read says so instead of looking empty', () => {
    const root = tempRoot();
    mkdirSync(join(root, 'broken'));
    writeFileSync(join(root, 'broken', '.git'), 'gitdir: /nowhere/.bare\n');
    initRepo(join(root, 'fine'));

    const [broken, fine] = scanRepos(root, { run });

    assert.match(broken.error, /git cannot read this repository/);
    assert.equal('error' in fine, false);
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

  test('a drive-letter or UNC remote is a local path, never looked up as an SSH alias', () => {
    const root = tempRoot();
    SSH_HOSTS.C = 'elsewhere.example.com';
    for (const [index, remote] of ['C:/repos/acme/widget.git', 'C:\\repos\\acme\\widget.git', '\\\\server\\acme\\widget.git'].entries()) {
      const dir = join(root, `widget-${index}`);
      initRepo(dir, { remote });
      const [entry] = scanRepos(root, { run }).filter(({ path }) => path.endsWith(`widget-${index}`));
      assert.equal(entry.unresolvedAlias, false, remote);
      assert.deepEqual([entry.owner, entry.name], ['acme', 'widget'], remote);
    }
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
    const expected = realpathSync.native(root);

    assert.equal(teamFolder(join(root, 'widget'), { run }), expected);
    assert.equal(teamFolder(container, { run }), expected);
    assert.equal(teamFolder(join(container, 'main'), { run }), expected);
  });

  test('a folder that is no repo is the team folder itself', () => {
    const root = tempRoot();
    initRepo(join(root, 'widget'));

    assert.equal(teamFolder(root, { run }), realpathSync.native(root));
  });
});


/** Writes `files` (path -> text) into the checkout `dir` and commits them. */
function commitFiles(dir, files, message = 'docs: update') {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
}

/** A factory `AGENTS.md`: the managed block holding `lines` under `## Other Repos`. */
function factoryAgents(lines, { before = '', after = '' } = {}) {
  return [
    '# AGENTS.md',
    '',
    before,
    '<!-- factory-repo:start -->',
    '## Other Repos',
    '',
    '`../<dir>` is relative to the factory repo itself.',
    '',
    ...lines,
    '',
    '## Working in another repo',
    '',
    'Read that repo\'s own AGENTS.md first.',
    '<!-- factory-repo:end -->',
    after,
    '',
  ].join('\n');
}

describe('homeRegistry', () => {
  test('a repo with the managed marker is a factory home, and its direct pointer lines are read', () => {
    const root = tempRoot();
    const home = join(root, 'platform-docs');
    initRepo(home, { remote: 'git@github.com:acme/platform-docs.git' });
    commitFiles(home, {
      'AGENTS.md': factoryAgents([
        'shop-web (storefront): ../shop-web. Clone from git@github.com:acme/shop-web.git if missing.',
        'payments (service): ../payments. Clone from git@github.com:acme/payments.git if missing. Likely stale.',
      ]),
    });

    const registry = homeRegistry(home, { run });

    assert.equal(registry.workspace, 'factory');
    assert.equal(registry.path, onDisk(home));
    assert.equal(registry.layout, 'plain');
    assert.equal(registry.name, 'platform-docs');
    assert.deepEqual(
      registry.pointers.map(({ name, what, dir, remote, source, staleHint, bareHint }) => ({ name, what, dir, remote, source, staleHint, bareHint })),
      [
        { name: 'shop-web', what: 'storefront', dir: 'shop-web', remote: 'git@github.com:acme/shop-web.git', source: 'AGENTS.md', staleHint: false, bareHint: false },
        { name: 'payments', what: 'service', dir: 'payments', remote: 'git@github.com:acme/payments.git', source: 'AGENTS.md', staleHint: true, bareHint: false },
      ],
    );
  });

  test('a repo without the marker is a single workspace with no pointers, whatever its name', () => {
    const root = tempRoot();
    const home = join(root, 'acme-factory');
    initRepo(home, { remote: 'git@github.com:acme/acme-factory.git' });
    commitFiles(home, { 'AGENTS.md': '# AGENTS.md\n\n## Other Repos\n\nshop (app): ../shop.\n' });

    const registry = homeRegistry(home, { run });

    assert.equal(registry.workspace, 'single');
    assert.deepEqual(registry.pointers, []);
  });

  test('pointers in linked area files are read, and lines inside code fences or outside the block are not', () => {
    const root = tempRoot();
    const home = join(root, 'team-home');
    initRepo(home);
    commitFiles(home, {
      'AGENTS.md': factoryAgents(
        ['By area: [payments](docs/repos/payments.md), [web](docs/repos/web.md)', '```', 'example (sample): ../example.', '```'],
        { before: '## Other Repos\n\noutside (x): ../outside.\n', after: '## Other Repos\n\nafter (x): ../after.' },
      ),
      'docs/repos/payments.md': '# Payments\n\n## Other Repos\n\npayments (service): ../payments. Clone from git@github.com:acme/payments.git if missing. Bare-clone layout.\n',
      'docs/repos/web.md': '## Other Repos\n\n- `shop-web` (storefront): `../shop-web`. Clone from git@github.com:acme/shop-web.git if missing.\n',
    });

    const registry = homeRegistry(home, { run });

    assert.deepEqual(
      registry.pointers.map(({ name, source, bareHint }) => ({ name, source, bareHint })),
      [
        { name: 'payments', source: 'docs/repos/payments.md', bareHint: true },
        { name: 'shop-web', source: 'docs/repos/web.md', bareHint: false },
      ],
    );
  });

  test('a bare-clone home reads the same registry from its container and from any of its worktrees', () => {
    const root = tempRoot();
    const container = initBareContainer(root, 'home');
    commitFiles(join(container, 'main'), {
      'AGENTS.md': factoryAgents(['shop-web (storefront): ../shop-web. Clone from git@github.com:acme/shop-web.git if missing.']),
    });
    git(container, 'worktree', 'add', '-q', '-b', 'feat-x', './feat-x', 'main');

    for (const start of [container, join(container, 'main'), join(container, 'feat-x')]) {
      const registry = homeRegistry(start, { run });
      assert.equal(registry.workspace, 'factory', start);
      assert.equal(registry.layout, 'bare-clone', start);
      assert.equal(registry.path, onDisk(container), start);
      assert.deepEqual(registry.pointers.map(({ name }) => name), ['shop-web'], start);
    }
    assert.equal(homeRegistry(container, { run }).worktree, null);
    assert.equal(homeRegistry(join(container, 'feat-x'), { run }).worktree, onDisk(join(container, 'feat-x')));
  });

  test('a folder that is no git repository has no home', () => {
    assert.equal(homeRegistry(tempRoot(), { run }), null);
  });

  describe('each pointer\'s checkout on disk', () => {
    /** A plain factory home in `root` whose block holds `lines`. */
    function plainHome(root, lines) {
      const home = join(root, 'home');
      initRepo(home);
      commitFiles(home, { 'AGENTS.md': factoryAgents(lines) });
      return home;
    }

    const pointerOf = (registry, name) => registry.pointers.find((pointer) => pointer.name === name);

    test('a bare child with two worktrees is checked out at the one on its default branch', () => {
      const root = tempRoot();
      const child = initBareContainer(root, 'shop-web');
      git(child, 'worktree', 'add', '-q', '-b', 'feat-x', './feat-x', 'main');
      git(child, 'update-ref', 'refs/remotes/origin/main', 'main');
      git(child, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
      const home = plainHome(root, ['shop-web (storefront): ../shop-web. Clone from git@github.com:acme/shop-web.git if missing. Bare-clone layout.']);

      const pointer = pointerOf(homeRegistry(home, { run }), 'shop-web');

      assert.equal(pointer.path, onDisk(child));
      assert.equal(pointer.exists, true);
      assert.equal(pointer.layout, 'bare-clone');
      assert.equal(pointer.defaultBranch, 'origin/main');
      assert.deepEqual(pointer.checkout, { path: onDisk(join(child, 'main')), branch: 'main' });
      assert.deepEqual(pointer.worktrees, [
        { path: onDisk(join(child, 'feat-x')), branch: 'feat-x' },
        { path: onDisk(join(child, 'main')), branch: 'main' },
      ]);
      assert.equal(pointer.remoteMatches, true);
    });

    test('a bare child with no worktree on its default branch has no checkout, and lists the worktrees it has', () => {
      const root = tempRoot();
      const child = initBareContainer(root, 'shop-web');
      git(child, 'worktree', 'add', '-q', '-b', 'feat-x', './feat-x', 'main');
      git(child, 'worktree', 'remove', './main');
      const home = plainHome(root, ['shop-web (storefront): ../shop-web. Bare-clone layout.']);

      const pointer = pointerOf(homeRegistry(home, { run }), 'shop-web');

      assert.equal(pointer.defaultBranch, 'main', 'with no origin/HEAD, the container\'s own HEAD names the default');
      assert.equal(pointer.checkout, null);
      assert.deepEqual(pointer.worktrees, [{ path: onDisk(join(child, 'feat-x')), branch: 'feat-x' }]);
      assert.equal(pointer.remoteMatches, null, 'a pointer with no remote cannot be matched');
    });

    test('a plain child is its own checkout, on its current branch', () => {
      const root = tempRoot();
      const child = join(root, 'payments');
      initRepo(child, { remote: 'git@github.com:acme/payments.git' });
      git(child, 'switch', '-q', '-c', 'wip');
      const home = plainHome(root, ['payments (service): ../payments. Clone from git@github.com:acme/payments.git if missing.']);

      const pointer = pointerOf(homeRegistry(home, { run }), 'payments');

      assert.equal(pointer.layout, 'plain');
      assert.deepEqual(pointer.checkout, { path: onDisk(child), branch: 'wip' });
      assert.equal(pointer.worktrees, null);
    });

    test('a plain child on its default branch is its own checkout', () => {
      const root = tempRoot();
      const child = join(root, 'payments');
      initRepo(child, { remote: 'git@github.com:acme/payments.git' });
      git(child, 'branch', '-m', 'main');
      git(child, 'update-ref', 'refs/remotes/origin/main', 'main');
      git(child, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
      const home = plainHome(root, ['payments (service): ../payments. Clone from git@github.com:acme/payments.git if missing.']);

      const pointer = pointerOf(homeRegistry(home, { run }), 'payments');

      assert.equal(pointer.defaultBranch, 'origin/main');
      assert.deepEqual(pointer.checkout, { path: onDisk(child), branch: 'main' });
      assert.equal(pointer.branch, 'main');
    });

    test('a plain child on a feature branch has no checkout, so it is read at its default branch like a bare one', () => {
      const root = tempRoot();
      const child = join(root, 'payments');
      initRepo(child, { remote: 'git@github.com:acme/payments.git' });
      git(child, 'branch', '-m', 'main');
      git(child, 'update-ref', 'refs/remotes/origin/main', 'main');
      git(child, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
      git(child, 'switch', '-q', '-c', 'feat-x');
      const home = plainHome(root, ['payments (service): ../payments. Clone from git@github.com:acme/payments.git if missing.']);

      const pointer = pointerOf(homeRegistry(home, { run }), 'payments');

      assert.equal(pointer.defaultBranch, 'origin/main');
      assert.equal(pointer.checkout, null);
      assert.equal(pointer.branch, 'feat-x', 'the branch it is on is reported, for `Checkout: none (on <branch>)`');
      assert.equal(pointer.worktrees, null);
    });

    test('a missing child is not on disk, and one found elsewhere in the team folder by its remote says where', () => {
      const root = tempRoot();
      initRepo(join(root, 'elsewhere', 'payments-old'), { remote: 'https://github.com/acme/payments' });
      const home = plainHome(root, [
        'payments (service): ../payments. Clone from git@github.com:acme/payments.git if missing.',
        'legacy (admin): ../legacy. Clone from git@github.com:acme/legacy.git if missing.',
      ]);

      const registry = homeRegistry(home, { run, repos: scanRepos(root, { run }) });

      assert.equal(pointerOf(registry, 'legacy').exists, false);
      assert.equal(pointerOf(registry, 'legacy').foundAt, null);
      assert.equal(pointerOf(registry, 'payments').exists, false);
      assert.equal(pointerOf(registry, 'payments').foundAt, onDisk(join(root, 'elsewhere', 'payments-old')));
    });

    test('a child on disk whose remote is another repo is reported with the remote found', () => {
      const root = tempRoot();
      initRepo(join(root, 'payments'), { remote: 'git@github.com:acme/billing.git' });
      const home = plainHome(root, ['payments (service): ../payments. Clone from git@github.com:acme/payments.git if missing.']);

      const pointer = pointerOf(homeRegistry(home, { run }), 'payments');

      assert.equal(pointer.exists, true);
      assert.equal(pointer.remoteMatches, false);
      assert.equal(pointer.foundRemote, 'git@github.com:acme/billing.git');
    });

    test('a pointer to a directory with spaces or dots, and to a Windows path, resolves to that repository', () => {
      const root = tempRoot();
      initRepo(join(root, 'My Shop'), { remote: 'C:\\repos\\my shop.git' });
      initRepo(join(root, 'site.js'), { remote: 'git@github.com:acme/site.js.git' });
      const home = plainHome(root, [
        'my shop (orders API): ../My Shop. Clone from C:/repos/my shop.git if missing. Likely stale.',
        'site.js (web): ../site.js. Clone from git@github.com:acme/site.js.git if missing.',
      ]);

      const { pointers } = homeRegistry(home, { run });

      assert.deepEqual(pointers.map(({ name, dir, remoteMatches }) => ({ name, dir, remoteMatches })), [
        { name: 'my shop', dir: 'My Shop', remoteMatches: true },
        { name: 'site.js', dir: 'site.js', remoteMatches: true },
      ]);
    });

    test('a path taken by something git cannot read is not simply missing', () => {
      const root = tempRoot();
      mkdirSync(join(root, 'payments'));
      writeFileSync(join(root, 'payments', '.git'), 'gitdir: /nowhere\n');
      const home = plainHome(root, ['payments (service): ../payments. Clone from git@github.com:acme/payments.git if missing.']);

      assert.match(pointerOf(homeRegistry(home, { run }), 'payments').error, /git cannot read/);
    });

    test('local-path remotes match by repository name', () => {
      const root = tempRoot();
      initRepo(join(root, 'shop'), { remote: join(root, 'shop-origin.git') });
      const home = plainHome(root, ['shop (orders API): ../shop. Clone from ../shop-origin.git if missing.']);

      assert.equal(pointerOf(homeRegistry(home, { run }), 'shop').remoteMatches, true);
    });
  });
});

describe('the inventory CLI', () => {
  const SCRIPT = fileURLToPath(new URL('../../src/skills/setup-factory-repo/scripts/inventory.mjs', import.meta.url));

  function inventory(dir) {
    const result = spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: GLOBAL_CONFIG } });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  }

  test('run from a worktree of a bare home, it prints the home beside the team folder and the scanned repos', () => {
    const root = tempRoot();
    const container = initBareContainer(root, 'ops');
    commitFiles(join(container, 'main'), {
      'AGENTS.md': factoryAgents(['shop-web (storefront): ../shop-web. Clone from git@github.com:acme/shop-web.git if missing.']),
    });
    initRepo(join(root, 'shop-web'), { remote: 'git@github.com:acme/shop-web.git' });

    const output = inventory(join(container, 'main'));

    assert.equal(output.teamFolder, onDisk(root));
    assert.equal(output.home.workspace, 'factory');
    assert.equal(output.home.path, onDisk(container));
    assert.deepEqual(output.home.pointers.map(({ name, exists }) => ({ name, exists })), [{ name: 'shop-web', exists: true }]);
    assert.deepEqual(output.repos.map(({ name, factoryRepo }) => ({ name, factoryRepo })), [
      { name: 'ops', factoryRepo: true },
      { name: 'shop-web', factoryRepo: false },
    ]);
  });

  if (process.platform === 'win32') test('a git.exe the scanned repo ships is not run in place of git', () => {
    const repo = join(tempRoot(), 'shop-web');
    initRepo(repo, { remote: 'git@github.com:acme/shop-web.git' });
    copyFileSync(join(process.env.SystemRoot, 'System32', 'whoami.exe'), join(repo, 'git.exe'));
    assert.equal(inventory(repo).repos[0].remote, 'git@github.com:acme/shop-web.git');
  });

  test('run from the team folder, the one repo carrying the marker is the home, whatever its name', () => {
    const root = tempRoot();
    const home = join(root, 'zz-misc');
    initRepo(home);
    commitFiles(home, { 'AGENTS.md': factoryAgents(['web (app): ../web.']) });
    initRepo(join(root, 'acme-factory'));

    const output = inventory(root);

    assert.equal(output.home.path, onDisk(home));
    assert.deepEqual(output.home.pointers.map(({ name }) => name), ['web']);
  });

  test('run from a team folder with no marked repo, there is no home', () => {
    const root = tempRoot();
    initRepo(join(root, 'acme-factory'));

    assert.equal(inventory(root).home, null);
  });
});
