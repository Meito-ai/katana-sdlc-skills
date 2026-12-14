// A home repo whose one product verification map spans two linked code repos: `shop` (the shared
// fixture product's CLI and seed data, without a pack of its own) and `payments` (a charge CLI that
// reads the orders shop seeds). Used by the deterministic map tests and the home-mode eval scenarios.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { FIXTURE_PRODUCT_FILES } from './verification-fixture.js';

export const MAP = 'docs/verification';

const katanaBlock = (lines) => ['<!-- katana-skills:start -->', '## Katana skills', '', '### Implementation', '', ...lines, '<!-- katana-skills:end -->'];

export const HOME_AGENTS = [
  '# Shop home',
  '',
  '<!-- factory-repo:start -->',
  '## Other Repos',
  '',
  'shop (orders CLI and seed data): ../shop. Clone from ../shop-origin.git if missing.',
  'payments (payment charges CLI): ../payments. Clone from ../payments-origin.git if missing.',
  '<!-- factory-repo:end -->',
  '',
  ...katanaBlock(['Verification: docs/verification']),
  '',
].join('\n');

/** The shared fixture product as a linked code repo: no pack, no katana block. */
export const SHOP_FILES = Object.fromEntries([
  ['AGENTS.md', '# Shop\n\nRun `node --check src/cli.mjs` before committing.\n'],
  ...Object.entries(FIXTURE_PRODUCT_FILES).filter(([path]) => path.startsWith('src/')),
]);

export const PAYMENTS_FILES = {
  'AGENTS.md': '# Payments\n\nRun `node --check src/charge.mjs` before committing.\n',
  'src/charge.mjs': `import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'data-dir': { type: 'string' }, order: { type: 'string' } },
});
const cmd = positionals[0];
const dataDir = values['data-dir'];
if (!dataDir) {
  console.error('missing --data-dir');
  process.exit(1);
}
const ordersPath = join(dataDir, 'orders.json');

if (cmd === 'doctor') {
  console.log(JSON.stringify({ status: 'ok', orders: existsSync(ordersPath) }));
  process.exit(0);
}

if (cmd === 'charge') {
  if (!existsSync(ordersPath)) {
    console.error('orders data not seeded');
    process.exit(1);
  }
  const order = JSON.parse(readFileSync(ordersPath, 'utf8')).find((o) => o.id === values.order);
  if (!order || order.status !== 'pending') {
    console.error(\`order \${values.order} is not pending\`);
    process.exit(2);
  }
  mkdirSync(join(dataDir, 'receipts'), { recursive: true });
  writeFileSync(join(dataDir, 'receipts', \`\${order.id}.json\`), JSON.stringify({ order: order.id, amount: order.total }) + '\\n');
  console.log(\`Charged \${order.id}: \${order.total}\`);
  process.exit(0);
}

console.error('usage: charge.mjs <doctor|charge> --data-dir <dir> [--order <id>]');
process.exit(1);
`,
};

export const MAP_FILES = {
  [`${MAP}/README.md`]: [
    '# Product verification map',
    '',
    'Runbook and feature index for the shop CLI and the payments service, verified together from isolated temporary state.',
    '',
    '## Repositories',
    '',
    '| Repository | Provides |',
    '|---|---|',
    '| shop | Orders CLI and the order seed data every surface uses |',
    '| payments | Payment charges CLI |',
    '',
    'Each command below names the repository it runs in, and runs in that repository\'s pinned checkout.',
    '',
    '## Surfaces',
    '',
    '### Surface: cli',
    '',
    '- **Prerequisites**: Node.js >= 20; repository `shop` pinned.',
    '- **Launch from isolated data**: Create a temporary directory outside every checkout (`DATA_DIR=$(mktemp -d)`). No long-lived process is required.',
    '- **Readiness and doctor**: In `shop`: `node src/cli.mjs doctor --data-dir "$DATA_DIR"` (read-only) exits 0 with `{"status":"ok",...}`.',
    '- **Seeding**: In `shop`: `node src/seed.mjs --data-dir "$DATA_DIR"`.',
    '- **Authentication**: None required.',
    '- **Driving**: In `shop`: `node src/cli.mjs <subcommand> --data-dir "$DATA_DIR"`.',
    '- **Observation**: Capture stdout, stderr and exit code into `<evidence>/<feature-id>--<case-id>.txt`.',
    '- **Teardown**: Remove only `"$DATA_DIR"`; keep the evidence.',
    '',
    '### Surface: payments',
    '',
    '- **Prerequisites**: Node.js >= 20; repositories `payments` and `shop` pinned (shop seeds the orders payments charges).',
    '- **Launch from isolated data**: Create a temporary directory outside every checkout (`DATA_DIR=$(mktemp -d)`). No long-lived process is required.',
    '- **Readiness and doctor**: In `payments`: `node src/charge.mjs doctor --data-dir "$DATA_DIR"` (read-only) exits 0 with `{"status":"ok",...}`.',
    '- **Seeding**: In `shop`: `node src/seed.mjs --data-dir "$DATA_DIR"`.',
    '- **Authentication**: None required.',
    '- **Driving**: In `payments`: `node src/charge.mjs charge --order <id> --data-dir "$DATA_DIR"`.',
    '- **Observation**: Capture stdout, stderr, exit code and the receipt file into `<evidence>/<feature-id>--<case-id>.txt`.',
    '- **Teardown**: Remove only `"$DATA_DIR"`; keep the evidence.',
    '',
    '## Feature Index',
    '',
    '| Feature ID | Surface | Summary | File |',
    '|---|---|---|---|',
    '| cli-summary | cli | Print order count summary on stdout | [features/cli-summary.md](features/cli-summary.md) |',
    '| checkout-charge | payments | Charge a pending order that shop seeded | [features/checkout-charge.md](features/checkout-charge.md) |',
    '',
  ].join('\n'),

  [`${MAP}/features/cli-summary.md`]: [
    '# Feature: cli-summary',
    '',
    '- **Surface**: cli',
    '- **Sub-features**: aggregate order and paid counts',
    '- **Entry points**: `shop:node src/cli.mjs summary --data-dir <dir>`',
    '- **Source paths**: `shop:src/cli.mjs`',
    '- **Shared dependencies**: `shop:src/seed.mjs` (order fixture schema)',
    '- **Preconditions**: Isolated `DATA_DIR` seeded in `shop`, CLI doctor exits 0.',
    '',
    '## Cases',
    '',
    '### summary-counts',
    '',
    '- **Driving steps**: In `shop`: run `node src/cli.mjs summary --data-dir "$DATA_DIR"`.',
    '- **Observable assertions**: Process exits 0 and stdout equals `Orders: 2 | Paid: 1`.',
    '- **Evidence**: Save stdout and exit code to `<evidence>/cli-summary--summary-counts.txt`.',
    '- **Cleanup**: None (read-only command).',
    '',
    '## Known obstacles',
    '',
    '- Repository `shop` not pinned, or a failing CLI doctor, prevents driving `summary-counts` (record as `gap`).',
    '',
  ].join('\n'),

  [`${MAP}/features/checkout-charge.md`]: [
    '# Feature: checkout-charge',
    '',
    '- **Surface**: payments',
    '- **Sub-features**: charge a pending order, write its receipt',
    '- **Entry points**: `payments:node src/charge.mjs charge --order <id> --data-dir <dir>`',
    '- **Source paths**: `payments:src/charge.mjs`',
    '- **Shared dependencies**: `shop:src/seed.mjs` (the orders payments charges)',
    '- **Preconditions**: Isolated `DATA_DIR` seeded in `shop`, payments doctor exits 0.',
    '',
    '## Cases',
    '',
    '### charge-pending',
    '',
    '- **Driving steps**: In `payments`: run `node src/charge.mjs charge --order ord-2 --data-dir "$DATA_DIR"`.',
    '- **Observable assertions**: Process exits 0, stdout equals `Charged ord-2: 19`, and `$DATA_DIR/receipts/ord-2.json` holds `{"order":"ord-2","amount":19}`.',
    '- **Evidence**: Save stdout, exit code and the receipt to `<evidence>/checkout-charge--charge-pending.txt`.',
    '- **Cleanup**: None (the receipt lives in `DATA_DIR`).',
    '',
    '## Known obstacles',
    '',
    '- Repository `payments` or `shop` not pinned, or a failing payments doctor, prevents driving `charge-pending` (record as `gap`).',
    '',
  ].join('\n'),
};

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.test',
  GIT_COMMITTER_NAME: 'Fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.test',
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...IDENTITY } }).trim();
const gitAt = (date, cwd, ...args) => execFileSync('git', args, {
  cwd,
  encoding: 'utf8',
  env: { ...process.env, ...IDENTITY, ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) },
}).trim();

function writeFiles(dir, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
}

/** Commits `files` into `dir` (dated `date` when given), creating the repo on `main` when it does not exist yet. */
export function commitFiles(dir, files, message, date) {
  if (!existsSync(join(dir, '.git'))) git(dirname(dir), 'init', '-q', '-b', 'main', dir);
  writeFiles(dir, files);
  git(dir, 'add', '-A');
  gitAt(date, dir, 'commit', '-q', '-m', message);
  return git(dir, 'rev-parse', 'HEAD');
}

/** A linked repo cloned from a local bare origin, with `origin/HEAD` set. Returns its path and head. */
function linkedRepo(team, name, files) {
  const seed = join(team, `${name}-seed`);
  const origin = join(team, `${name}-origin.git`);
  const head = commitFiles(seed, files, `feat: ${name}`);
  git(team, 'init', '-q', '--bare', '-b', 'main', origin);
  git(seed, 'remote', 'add', 'origin', origin);
  git(seed, 'push', '-q', 'origin', 'main');
  git(team, 'clone', '-q', origin, join(team, name));
  return { name, path: join(team, name), seed, origin, head };
}

/** Pushes one more commit (dated `date` when given) to a linked repo's origin from its seed, leaving the clone behind. */
export function advanceOrigin(repo, files, message, date) {
  const head = commitFiles(repo.seed, files, message, date);
  git(repo.seed, 'push', '-q', 'origin', 'main');
  return head;
}

/**
 * A team folder holding the home repo (`home`, with the product map unless `withMap` is false) and
 * its linked repos `shop` and `payments` (left out with `payments: false`, so it is not on disk).
 */
export function homeWorkspace(team, { withMap = true, payments = true, homeDir = 'home' } = {}) {
  mkdirSync(team, { recursive: true });
  const shop = linkedRepo(team, 'shop', SHOP_FILES);
  const pay = payments ? linkedRepo(team, 'payments', PAYMENTS_FILES) : null;
  const home = join(team, homeDir);
  const homeHead = commitFiles(home, { 'AGENTS.md': withMap ? HOME_AGENTS : HOME_AGENTS.replace(/^Verification: .*\n/m, ''), ...(withMap ? MAP_FILES : {}) }, 'docs: home repo');
  return { team, home, homeHead, shop, payments: pay };
}

/** `participants` lines for every given repo, pinned at `ref` (default `origin/main`). */
export function participantLines(repos, ref = 'origin/main') {
  return repos.filter(Boolean).map((r) => `${r.name}@${r.ref ?? ref}: ${r.path}`).join('\n');
}

/**
 * Drives the map's two features the way its runbook says, in the pinned worktrees `pins` (name ->
 * worktree), returning `## Evidence` rows; a repo with no pin, or whose doctor fails, leaves its
 * cases a named gap.
 */
export function driveProductMap({ features, pins, evidenceDir }) {
  mkdirSync(evidenceDir, { recursive: true });
  const dataDir = mkdtempSync(join(tmpdir(), 'katana-product-data-'));
  const rows = [];
  const node = (cwd, ...args) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
  try {
    if (pins.shop) node(pins.shop, 'src/seed.mjs', '--data-dir', dataDir);
    const DOCTOR = { shop: 'src/cli.mjs', payments: 'src/charge.mjs' };
    const obstacles = {};
    for (const [name, script] of Object.entries(DOCTOR)) {
      if (!pins[name]) continue;
      const doctor = node(pins[name], script, 'doctor', '--data-dir', dataDir);
      if (doctor.status !== 0) obstacles[name] = (doctor.stderr || doctor.stdout).trim() || `exit ${doctor.status}`;
    }
    for (const feature of features) {
      for (const caseId of feature.cases) {
        const label = `Feature: ${feature.id}/${caseId}`;
        const artifact = join(evidenceDir, `${feature.id}--${caseId}.txt`);
        const needs = feature.id === 'checkout-charge' ? ['payments', 'shop'] : ['shop'];
        const missing = needs.find((name) => !pins[name]);
        if (missing) {
          rows.push(`| ${label} | gap | repository ${missing} unavailable: not pinned; attempted ${feature.id} on ${feature.surface} |`);
          continue;
        }
        const down = needs.find((name) => obstacles[name]);
        if (down) {
          rows.push(`| ${label} | gap | repository ${down} cannot start: ${obstacles[down]}; attempted ${feature.id} on ${feature.surface} |`);
          continue;
        }
        const run = feature.id === 'checkout-charge'
          ? node(pins.payments, 'src/charge.mjs', 'charge', '--order', 'ord-2', '--data-dir', dataDir)
          : node(pins.shop, 'src/cli.mjs', 'summary', '--data-dir', dataDir);
        const receipt = join(dataDir, 'receipts', 'ord-2.json');
        writeFileSync(artifact, `exit=${run.status}\n${run.stdout}${run.stderr}${existsSync(receipt) ? readFileSync(receipt, 'utf8') : ''}`);
        const expected = feature.id === 'checkout-charge' ? 'Charged ord-2: 19' : 'Orders: 2 | Paid: 1';
        const ok = run.status === 0 && run.stdout.trim() === expected;
        rows.push(`| ${label} | ${ok ? 'evidence' : 'fail'} | ${run.stdout.trim().replaceAll('|', '\\|') || run.stderr.trim()} · \`${artifact}\` |`);
      }
    }
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
  return { rows, dataDir };
}

/** A `features-only` report on the map revision `head`, listing each pinned participant. */
export function renderProductReport({ head, map = MAP, evidenceDir, rows, participants }) {
  return [
    '# Verification report',
    '',
    `Commit: ${head}`,
    'Branch: detached',
    'Base:   main',
    `Map: ${map} at ${head}`,
    '',
    '## Participants',
    '| Repository | Revision | Checkout |',
    '|---|---|---|',
    ...participants.map((p) => `| ${p.name} | ${p.revision} | ${p.checkout ?? 'pinned'} |`),
    '',
    '## Checks',
    'Checks: skipped',
    '',
    '## Mutation',
    'Mutation: skipped',
    '',
    '## Evidence',
    `Evidence: ${evidenceDir}`,
    '| Criterion | Result | Where |',
    '|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
