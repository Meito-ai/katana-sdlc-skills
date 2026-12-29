import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { after, describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';

// The resolver's own copy of the inventory, run as SKILL.md step 1 runs it, on a factory workspace.
const SKILL_DIR = join(REPO_ROOT, 'src/skills/sdlc/workspace/resolve-workspace');
const SCRIPT = join(SKILL_DIR, 'scripts/inventory.mjs');

const GLOBAL_CONFIG = join(mkdtempSync(join(tmpdir(), 'resolve-workspace-gitconfig-')), 'gitconfig');
writeFileSync(GLOBAL_CONFIG, '');
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: GLOBAL_CONFIG, GIT_CONFIG_NOSYSTEM: '1' };

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: ENV });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function commitFiles(dir, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  git(dir, 'add', '-A');
  git(dir, '-c', 'user.email=a@example.com', '-c', 'user.name=Test', 'commit', '-q', '-m', 'update');
}

/** A bare-clone container `<root>/<name>` with a `main` worktree, an origin/HEAD and `files` committed. */
function bareContainer(root, name, files = { 'README.md': `${name}\n` }) {
  const seed = join(root, `.seed-${name}`);
  mkdirSync(seed, { recursive: true });
  git(seed, 'init', '-q', '-b', 'main');
  commitFiles(seed, files);
  const container = join(root, name);
  mkdirSync(container);
  git(root, 'clone', '--bare', '-q', seed, join(container, '.bare'));
  writeFileSync(join(container, '.git'), 'gitdir: ./.bare\n');
  git(container, 'remote', 'set-url', 'origin', `git@github.com:acme/${name}.git`);
  git(container, 'update-ref', 'refs/remotes/origin/main', 'main');
  git(container, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  git(container, 'worktree', 'add', '-q', './main', 'main');
  return container;
}

const HOME_AGENTS = `# AGENTS.md

<!-- factory-repo:start -->
## Other Repos

\`../<dir>\` is relative to the factory repo itself.

shop-web (storefront): ../shop-web. Clone from git@github.com:acme/shop-web.git if missing. Bare-clone layout.
By area: [backend](docs/repos/backend.md)

## Working in another repo

Read that repo's own AGENTS.md first.
<!-- factory-repo:end -->
`;

const AREA = `## Other Repos

payments (service): ../payments. Clone from git@github.com:acme/payments.git if missing.
legacy-admin (admin UI): ../legacy-admin. Clone from git@github.com:acme/legacy-admin.git if missing. Likely stale.
`;

const TEMP = [];
after(() => TEMP.forEach((dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })));

/** A temporary folder with a space and a non-ASCII letter in its name, as a user directory may have. */
function tempRoot() {
  const root = join(realpathSync.native(mkdtempSync(join(tmpdir(), 'resolve-workspace-'))), 'Sam Lée');
  mkdirSync(root);
  TEMP.push(dirname(root));
  return root;
}

/** A team folder: a bare factory home `ops`, a bare `shop-web` with two worktrees, two missing repos. */
function factoryWorkspace() {
  const root = tempRoot();
  const home = bareContainer(root, 'ops', { 'AGENTS.md': HOME_AGENTS, 'docs/repos/backend.md': AREA });
  const shop = bareContainer(root, 'shop-web', { 'AGENTS.md': '# shop-web\n', 'package.json': '{"scripts":{"test":"vitest"}}\n' });
  git(shop, 'worktree', 'add', '-q', '-b', 'feat-x', './feat-x', 'main');
  return { root, home, shop };
}

function inventory(dir) {
  const result = spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8', env: ENV });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

/** A path as the inventory prints it. */
const posix = (path) => path.split(sep).join('/');

describe('resolve-workspace inventory (step 1)', () => {
  test('from a worktree of a bare factory home, it lists direct and area pointers with their checkouts and availability', () => {
    const { root, home, shop } = factoryWorkspace();

    const { teamFolder, home: registry, repos } = inventory(join(home, 'main'));

    assert.equal(teamFolder, posix(root));
    assert.equal(registry.workspace, 'factory');
    assert.equal(registry.layout, 'bare-clone');
    const byName = Object.fromEntries(registry.pointers.map((pointer) => [pointer.name, pointer]));
    assert.deepEqual(Object.keys(byName), ['shop-web', 'payments', 'legacy-admin']);

    assert.equal(byName['shop-web'].exists, true);
    assert.equal(byName['shop-web'].remoteMatches, true);
    assert.equal(byName['shop-web'].defaultBranch, 'origin/main');
    assert.deepEqual(byName['shop-web'].checkout, { path: posix(join(shop, 'main')), branch: 'main' });
    assert.deepEqual(byName['shop-web'].worktrees.map(({ branch }) => branch), ['feat-x', 'main']);

    // Discovery (repos) and resolution (home.pointers) name the same repository and worktrees.
    const scanned = repos.find(({ path }) => path === byName['shop-web'].path);
    assert.deepEqual(scanned.worktrees, ['feat-x', 'main']);

    for (const missing of ['payments', 'legacy-admin']) {
      assert.equal(byName[missing].exists, false, missing);
      assert.equal(byName[missing].source, 'docs/repos/backend.md', missing);
      assert.equal(byName[missing].foundAt, null, missing);
    }
    assert.equal(byName['legacy-admin'].staleHint, true);
  });

  test('every pointer field SKILL.md step 1 names is one the script prints', () => {
    const { home } = factoryWorkspace();
    const [pointer] = inventory(home).home.pointers;
    const stepOne = readFileSync(join(SKILL_DIR, 'SKILL.md'), 'utf8').split('### 1. Inventory')[1].split('### 2.')[0];
    const named = stepOne.slice(stepOne.indexOf('home.pointers')).match(/its `name`[\s\S]*?`foundAt`/)[0];
    const fields = [...named.matchAll(/`([a-zA-Z]+)`/g)].map(([, field]) => field);

    assert.ok(fields.length >= 10, `expected the step to name the pointer fields, found ${fields}`);
    for (const field of fields) assert.ok(field in pointer, `SKILL.md names \`${field}\`, which the script never prints`);
  });

  test('a repo without the marker is a single workspace, whatever its directory is called', () => {
    const root = tempRoot();
    const repo = bareContainer(root, 'acme-factory', { 'AGENTS.md': '# AGENTS.md\n\n## Other Repos\n\nshop (app): ../shop.\n' });

    const { home: registry } = inventory(join(repo, 'main'));

    assert.equal(registry.workspace, 'single');
    assert.deepEqual(registry.pointers, []);
  });
});
