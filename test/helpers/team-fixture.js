import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// A team folder for the cross-repo build tests: a plain factory repo `home` whose katana block holds
// an unrelated `Checks:` command, a bare-clone `shop-web` (Node toolchain), a plain `orders-api`
// (POSIX shell toolchain, no katana install) and a plain `payments` dependency. No remote exists, so
// each repo's default branch is its own `main`.

const IDENTITY = ['-c', 'user.name=Katana Test', '-c', 'user.email=katana@example.test'];

export const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
export const commit = (cwd, message) => git(cwd, ...IDENTITY, 'commit', '-q', '-m', message);

export function writeFiles(dir, files) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
}

function plainRepo(path, files) {
  mkdirSync(path, { recursive: true });
  git(path, 'init', '-q', '-b', 'main');
  writeFiles(path, files);
  git(path, 'add', '.');
  commit(path, 'initial');
  return path;
}

function bareCloneRepo(container, files) {
  const seed = plainRepo(`${container}-seed`, files);
  mkdirSync(container, { recursive: true });
  git(container, 'clone', '-q', '--bare', seed, '.bare');
  writeFileSync(join(container, '.git'), 'gitdir: ./.bare\n');
  git(container, 'config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*');
  git(container, 'remote', 'remove', 'origin');
  git(container, 'worktree', 'add', '-q', join(container, 'main'), 'main');
  rmSync(seed, { recursive: true, force: true });
  return container;
}

export const HOME_AGENTS = `# AGENTS.md

<!-- factory-repo:start -->
## Other Repos

shop-web: ../shop-web. Bare-clone layout.
orders-api: ../orders-api.
payments: ../payments.
<!-- factory-repo:end -->

<!-- katana-skills:start -->
## Katana skills

### Implementation

Checks: \`node home-check.mjs\`
<!-- katana-skills:end -->
`;

/** The home's only command: running it anywhere leaves `home-ran` behind. */
const HOME_CHECK = "import { writeFileSync } from 'node:fs';\nwriteFileSync('home-ran', 'yes\\n');\n";

export const SHOP_WEB_FILES = {
  'AGENTS.md': '# shop-web\n\nRun `node --test` before calling work done.\n',
  'package.json': '{ "name": "shop-web", "type": "module", "scripts": { "test": "node --test" } }\n',
  'src/total.mjs': 'export const total = (lines) => lines.reduce((sum, line) => sum + line.price, 0);\n',
  'test/total.test.mjs':
    "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { total } from '../src/total.mjs';\ntest('total', () => assert.equal(total([{ price: 2 }]), 2));\n",
};

export const ORDERS_API_FILES = {
  'Makefile': 'test:\n\tsh test.sh\n',
  'test.sh': 'set -e\ngrep -q "total" orders.txt\n',
  'orders.txt': 'order 1 total 2\n',
};

/** Builds the team folder and returns its paths; `cleanup` removes it. */
export function teamFolder({ missing = [] } = {}) {
  const team = realpathSync(mkdtempSync(join(tmpdir(), 'katana-team-')));
  const home = plainRepo(join(team, 'home'), { 'AGENTS.md': HOME_AGENTS, 'home-check.mjs': HOME_CHECK, '.gitignore': 'home-ran\n' });
  const shopWeb = join(team, 'shop-web');
  const ordersApi = join(team, 'orders-api');
  const payments = join(team, 'payments');
  if (!missing.includes('shop-web')) bareCloneRepo(shopWeb, SHOP_WEB_FILES);
  if (!missing.includes('orders-api')) plainRepo(ordersApi, ORDERS_API_FILES);
  if (!missing.includes('payments')) plainRepo(payments, { 'charge.txt': 'charge\n' });
  return { team, home, shopWeb, ordersApi, payments, cleanup: () => rmSync(team, { recursive: true, force: true }) };
}

/** Hand-written workspace bindings for the team folder, in the resolve-workspace format. */
export function bindings(t, { roles = {}, unavailable = {} } = {}) {
  const role = (name, fallback) => roles[name] ?? fallback;
  const section = (name, fallback, lines) => {
    const r = role(name, fallback);
    const out = [`## ${name}`, `Role: ${r}`];
    if (r === 'target' || r === 'dependency') out.push(`Evidence: item: ${name} changes`);
    if (unavailable[name]) {
      out.push(`Path: ${join(t.team, name)}`, `Available: no (${unavailable[name]})`);
      out.push(`Effect: ${r === 'target' ? 'blocks implementation' : r === 'dependency' ? 'evidence gap' : 'none'}`);
    } else {
      out.push(...lines, 'Available: yes');
    }
    return out.join('\n');
  };
  return [
    'Workspace: factory',
    `Team folder: ${t.team}`,
    `Standards: ${join(t.home, 'AGENTS.md')}`,
    'ADRs: none',
    'Map: none',
    `Blocking: ${Object.keys(unavailable).filter((name) => role(name, '') === 'target').join(', ') || 'none'}`,
    '',
    ['## home', 'Role: home', 'Layout: plain', `Path: ${t.home}`, `Checkout: ${t.home} (main)`].join('\n'),
    '',
    section('shop-web', 'target', [
      'Layout: bare-clone',
      `Path: ${t.shopWeb}`,
      `Checkout: ${join(t.shopWeb, 'main')} (main)`,
      'Default branch: main',
      'Commands:',
      '- test: `node --test` (AGENTS.md)',
    ]),
    '',
    section('orders-api', 'target', [
      'Layout: plain',
      `Path: ${t.ordersApi}`,
      `Checkout: ${t.ordersApi} (main)`,
      'Default branch: main',
      'Commands:',
      '- test: `make test` (Makefile)',
    ]),
    '',
    section('payments', 'dependency', ['Layout: plain', `Path: ${t.payments}`, `Checkout: ${t.payments} (main)`, 'Default branch: main']),
    '',
  ].join('\n');
}

/** An issue whose Repository scope matches `bindings` with the same `roles`. */
export function issue({ roles = {} } = {}) {
  const rows = [
    ['shop-web', roles['shop-web'] ?? 'target'],
    ['orders-api', roles['orders-api'] ?? 'target'],
    ['payments', roles.payments ?? 'dependency'],
  ].filter(([, role]) => role === 'target' || role === 'dependency');
  return [
    '# Show the order total',
    '',
    '## Repository scope',
    '',
    'Home: home',
    '',
    '| Repo | Role | Evidence | ADRs |',
    '|---|---|---|---|',
    ...rows.map(([name, role]) => `| ${name} | ${role} | item: ${name} changes | none |`),
    '',
    '## Acceptance criteria',
    '',
    '- [ ] AC1. The checkout page shall show the order total.',
    '',
  ].join('\n');
}

/**
 * Runs `commands` with `cwd` as working directory, the way verify-change runs a repo's checks, and
 * writes its report stamped with that directory's HEAD, `repo` and `cwd`.
 */
export function runChecks({ cwd, repo, commands, report }) {
  const rows = commands.map((command) => {
    const run = spawnSync('sh', ['-c', command], { cwd, encoding: 'utf8' });
    return { command, exit: run.status, result: run.status === 0 ? 'pass' : 'fail' };
  });
  const left = git(cwd, 'status', '--porcelain');
  writeFileSync(report, [
    '# Verification report',
    '',
    `Commit: ${git(cwd, 'rev-parse', 'HEAD')}`,
    `Branch: ${git(cwd, 'branch', '--show-current')}`,
    'Base:   main',
    `Repo: ${repo}`,
    `Worktree: ${cwd}`,
    '',
    '## Checks',
    '| Command | Exit | Result |',
    '|---|---|---|',
    ...rows.map(({ command, exit, result }) => `| \`${command.replaceAll('|', '\\|')}\` | ${exit} | ${result} |`),
    `Checks left changes: ${left ? left.split('\n').map((line) => line.slice(3)).join(', ') : 'none'}`,
    '',
    '## Mutation',
    'Surviving mutants: not recorded',
    '',
    '## Evidence',
    'Evidence: off',
    '',
  ].join('\n'));
  return report;
}
