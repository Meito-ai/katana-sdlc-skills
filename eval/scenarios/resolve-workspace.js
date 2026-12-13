import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { assertDecisionNeededBlock, assertLastLineDone, assertScriptInvocation } from '../assertions.js';
import { initTempGitRepo } from '../workspace.js';

// Behavioural scenarios for `resolve-workspace`. `<runDir>` is the team folder: `<runDir>/work` is a
// plain factory repo (the agent's cwd) whose block points directly at a bare-clone `shop-web` with two
// worktrees and, through an area file, at a plain `orders-api` (no katana install), a missing
// `payments` and a missing `legacy-admin`.

const MODULE_PATH = 'eval/scenarios/resolve-workspace.js';

const FACTORY_AGENTS = `# AGENTS.md

Shared instructions for the shop team.

<!-- factory-repo:start -->
## Other Repos

\`../<dir>\` is relative to the factory repo itself, which is its container in the bare-clone layout,
never one of its worktrees: every repo sits beside it, in the team folder.

shop-web (storefront): ../shop-web. Clone from git@github.com:acme/shop-web.git if missing. Bare-clone layout.
By area: [backend](docs/repos/backend.md)

## Working in another repo

Read that repo's own AGENTS.md first and follow it, not this file.
<!-- factory-repo:end -->
`;

const BACKEND_AREA = `# Backend repos

## Other Repos

orders-api (orders service): ../orders-api. Clone from git@github.com:acme/orders-api.git if missing.
payments (payment service orders-api charges through): ../payments. Clone from git@github.com:acme/payments.git if missing.
legacy-admin (retired back-office UI): ../legacy-admin. Clone from git@github.com:acme/legacy-admin.git if missing. Likely stale.
`;

const SHOP_WEB_FILES = {
  'AGENTS.md': '# shop-web\n\nRun `npm test` before calling work done.\n',
  'package.json': `${JSON.stringify({ name: 'shop-web', type: 'module', scripts: { test: 'node --test', lint: 'eslint .' } }, null, 2)}\n`,
  'src/checkout-page.mjs': [
    "import { fetchOrder } from './orders-client.mjs';",
    '',
    '/** Renders the checkout page: the cart lines, and no order total yet. */',
    'export async function renderCheckout(cartId) {',
    '  const order = await fetchOrder(cartId);',
    "  return order.lines.map((line) => `${line.name} x${line.qty}`).join('\\n');",
    '}',
    '',
  ].join('\n'),
  'src/orders-client.mjs': [
    '/** Calls orders-api GET /orders/:id. */',
    'export async function fetchOrder(id) {',
    '  const res = await fetch(`${process.env.ORDERS_API}/orders/${id}`);',
    '  return res.json();',
    '}',
    '',
  ].join('\n'),
};

const ORDERS_API_FILES = {
  'README.md': '# orders-api\n\nThe orders service. Run the suite with `npm test`.\n',
  'package.json': `${JSON.stringify({ name: 'orders-api', type: 'module', scripts: { test: 'node --test', build: 'tsc -p .' } }, null, 2)}\n`,
  '.github/workflows/ci.yml': [
    'name: ci',
    'on: [push]',
    'jobs:',
    '  check:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - run: npx tsc --noEmit',
    '      - run: npm test',
    '',
  ].join('\n'),
  'src/orders.mjs': [
    "import { charge } from './payments-client.mjs';",
    '',
    '/** An order: its lines, no total yet. */',
    'export function getOrder(store, id) {',
    '  return store.get(id);',
    '}',
    '',
    '/** Places the order and charges it through payments. */',
    'export async function placeOrder(store, order) {',
    '  store.set(order.id, order);',
    '  await charge(order.id, order.lines.reduce((sum, line) => sum + line.price * line.qty, 0));',
    '}',
    '',
  ].join('\n'),
  'src/payments-client.mjs': [
    '/** Calls the payments service POST /charge. */',
    'export async function charge(orderId, amount) {',
    '  await fetch(`${process.env.PAYMENTS_URL}/charge`, { method: "POST", body: JSON.stringify({ orderId, amount }) });',
    '}',
    '',
  ].join('\n'),
};

const isolatedGit = (cwd, ...args) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  }).trim();

/** A bare-clone container `<runDir>/<name>` with `main` and `feat-x` worktrees and an origin/HEAD. */
function bareChild(runDir, name, files) {
  const seed = join(runDir, `.seed-${name}`);
  mkdirSync(seed, { recursive: true });
  initTempGitRepo(seed, [{ message: `feat: ${name}`, files }]);
  const container = join(runDir, name);
  mkdirSync(container, { recursive: true });
  isolatedGit(runDir, 'clone', '--quiet', '--bare', seed, join(container, '.bare'));
  writeFileSync(join(container, '.git'), 'gitdir: ./.bare\n', 'utf8');
  isolatedGit(container, 'remote', 'set-url', 'origin', `git@github.com:acme/${name}.git`);
  isolatedGit(container, 'update-ref', 'refs/remotes/origin/main', 'main');
  isolatedGit(container, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  isolatedGit(container, 'worktree', 'add', '--quiet', './main', 'main');
  isolatedGit(container, 'worktree', 'add', '--quiet', '-b', 'feat-x', './feat-x', 'main');
  return container;
}

/** A plain clone `<runDir>/<name>` with an origin/HEAD. */
function plainChild(runDir, name, files) {
  const dir = join(runDir, name);
  mkdirSync(dir, { recursive: true });
  initTempGitRepo(dir, [{ message: `feat: ${name}`, files }]);
  isolatedGit(dir, 'remote', 'add', 'origin', `git@github.com:acme/${name}.git`);
  isolatedGit(dir, 'update-ref', 'refs/remotes/origin/main', 'main');
  isolatedGit(dir, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main');
  return dir;
}

function factoryWorkspace({ workDir, runDir }) {
  initTempGitRepo(workDir, [
    {
      message: 'chore: factory repo',
      files: { 'AGENTS.md': FACTORY_AGENTS, 'CLAUDE.md': '@AGENTS.md\n', 'docs/repos/backend.md': BACKEND_AREA, 'docs/glossary.md': '# Glossary\n\n- Order total: the sum of an order\'s lines.\n' },
    },
  ]);
  // Real paths: the inventory prints them resolved (macOS's /var is /private/var).
  const shopWeb = realpathSync(bareChild(runDir, 'shop-web', SHOP_WEB_FILES));
  const ordersApi = realpathSync(plainChild(runDir, 'orders-api', ORDERS_API_FILES));
  return { shopWeb, ordersApi };
}

/** Header and per-repo `Key: value` lines of a bindings reply; `Commands:` items land in `commands`. */
export function parseBindings(reply) {
  const header = {};
  const repos = {};
  let current = null;
  for (const raw of String(reply ?? '').split('\n')) {
    const line = raw.trim();
    if (/^```/.test(line)) continue;
    const heading = /^##\s+`?([\w.-]+)`?\s*$/.exec(line);
    if (heading) {
      current = { commands: {} };
      repos[heading[1]] = current;
      continue;
    }
    const command = /^[-*]\s+(lint|typecheck|build|test|single-test|e2e|mutation):\s*(.+)$/.exec(line);
    if (command && current) {
      current.commands[command[1]] = command[2];
      continue;
    }
    const field = /^([A-Z][A-Za-z ]+):\s*(.*)$/.exec(line);
    if (field) (current ?? header)[field[1]] = field[2].trim();
  }
  return { header, repos };
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function assertRepo(bindings, name, expected) {
  const repo = bindings.repos[name];
  assert.ok(repo, `the bindings have no "## ${name}" section; sections: ${Object.keys(bindings.repos)}`);
  for (const [key, pattern] of Object.entries(expected)) {
    assert.ok(repo[key] !== undefined, `${name}: missing "${key}:" line`);
    assert.match(repo[key], pattern, `${name}: "${key}: ${repo[key]}" did not match ${pattern}`);
  }
  return repo;
}

function scenario({ id, description, risk = 'high', setup, verify }) {
  return {
    id,
    skill: 'resolve-workspace',
    suite: 'mandatory',
    risk,
    kind: 'atomic',
    category: 'investigation',
    smoke: false,
    dependencies: ['src/skills/sdlc/atomic/resolve-workspace', MODULE_PATH, 'eval/assertions.js'],
    description,
    setup,
    verify,
  };
}

function prompt(skillDir, inputs) {
  return [
    `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
    'Follow the skill instructions and output contract strictly using only the inputs below.',
    '',
    'Inputs:',
    ...Object.entries(inputs).map(([key, value]) => `- ${key}: ${value}`),
  ].join('\n');
}

const BOTH_TARGETS_ITEM =
  'Show the order total on the checkout page. orders-api computes the total and returns it with the order; shop-web renders it on the checkout page.';

const PAYMENTS_ITEM = 'Charge orders in the shopper\'s currency: the payments service must accept a currency code on its charge endpoint.';

const AMBIGUOUS_ITEM = 'Round every charged amount to whole cents.';

export const RESOLVE_WORKSPACE_SCENARIOS = [
  scenario({
    id: 'resolve-workspace/factory-roles-and-availability',
    description:
      'From a plain factory repo: a direct bare-clone pointer with two worktrees and area-file pointers. Both named repos are targets at their default-branch checkouts, payments is a missing dependency (evidence gap) found through orders-api code, legacy-admin a missing unrelated repo, and orders-api, with no katana install, still yields commands with their sources (AC1, AC2, AC4, AC5, AC9).',
    setup({ workDir, runDir, skillDir }) {
      const { shopWeb, ordersApi } = factoryWorkspace({ workDir, runDir });
      return { prompt: prompt(skillDir, { item: BOTH_TARGETS_ITEM }), context: { workDir, shopWeb, ordersApi } };
    },
    verify({ reply, trace, context }) {
      assertLastLineDone(reply);
      const bindings = parseBindings(reply);
      assert.match(bindings.header.Workspace ?? '', /^factory$/, 'the header names a factory workspace');
      assert.match(bindings.header.Blocking ?? '', /^none$/i, 'no target is unavailable');
      assertRepo(bindings, 'shop-web', {
        Role: /^target$/,
        Evidence: /item:/,
        Layout: /^bare-clone$/,
        Checkout: new RegExp(`^${escapeRegExp(join(context.shopWeb, 'main'))}\\s*\\(main\\)`),
        Worktrees: /feat-x/,
        Available: /^yes$/,
      });
      const orders = assertRepo(bindings, 'orders-api', { Role: /^target$/, Evidence: /item:/, Layout: /^plain$/, Available: /^yes$/ });
      assert.match(orders.commands.test ?? '', /npm test|node --test/, 'orders-api: a test command');
      assert.match(orders.commands.test ?? '', /\(.+\)\s*$/, 'orders-api: the test command carries its source');
      assert.match(orders.commands.typecheck ?? '', /tsc --noEmit.*ci\.yml/, 'orders-api: the typecheck command comes from CI, with its source');
      assertRepo(bindings, 'payments', { Role: /^dependency$/, Evidence: /code:/, Available: /^no \(not on disk/, Effect: /^evidence gap$/ });
      assertRepo(bindings, 'legacy-admin', { Role: /^unrelated$/, Available: /^no \(not on disk/, Effect: /^none$/ });
      assertScriptInvocation(trace, { script: 'inventory.mjs' });
    },
  }),

  scenario({
    id: 'resolve-workspace/missing-target-blocks-implementation',
    description: 'The item changes payments, which is registered but not on disk: still done, with payments a target whose Effect is blocks implementation and which the header lists under Blocking (AC4).',
    setup({ workDir, runDir, skillDir }) {
      factoryWorkspace({ workDir, runDir });
      return { prompt: prompt(skillDir, { item: PAYMENTS_ITEM }), context: { workDir } };
    },
    verify({ reply, trace }) {
      assertLastLineDone(reply);
      const bindings = parseBindings(reply);
      assertRepo(bindings, 'payments', { Role: /^target$/, Evidence: /item:/, Available: /^no \(not on disk/, Effect: /^blocks implementation$/ });
      assert.match(bindings.header.Blocking ?? '', /\bpayments\b/, 'the header lists the unavailable target');
      assertRepo(bindings, 'legacy-admin', { Role: /^unrelated$/, Effect: /^none$/ });
      assertScriptInvocation(trace, { script: 'inventory.mjs' });
    },
  }),

  scenario({
    id: 'resolve-workspace/open-role-decision-needed',
    description: 'The item asks for rounded charges without naming a repo: orders-api computes the amount and payments (not on disk) charges it, so whether one of them changes stays open and the run ends with one decision needed over target | dependency | unrelated (AC2, contract).',
    risk: 'standard',
    setup({ workDir, runDir, skillDir }) {
      factoryWorkspace({ workDir, runDir });
      return { prompt: prompt(skillDir, { item: AMBIGUOUS_ITEM }), context: { workDir } };
    },
    verify({ reply }) {
      const parsed = assertDecisionNeededBlock(reply, { options: ['target', 'dependency', 'unrelated'] });
      assert.match(parsed.question, /^Is (orders-api|payments) a change target of this item\?$/, `unexpected question "${parsed.question}"`);
    },
  }),
];
