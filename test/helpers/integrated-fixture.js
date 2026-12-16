// One work item across repos, handed from the build worker to an independent verifier worker. The home
// keeps the product map over `shop` and `payments` (product-map-fixture.js). Worker A builds `shop` on
// BRANCH, optionally updates the map on the home's BRANCH, runs shop's check and composes the build
// handoff; worker B clones every repo afresh at other paths and resolves the handoff there.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { commitFiles, homeWorkspace, MAP, MAP_FILES } from './product-map-fixture.js';
import { runChecks } from './team-fixture.js';

export const BRANCH = 'feat-shop-12-paid-total';
export const SHOP_CHECK = 'node --check src/cli.mjs';

const HANDOFF = fileURLToPath(new URL('../../src/skills/sdlc/atomic/verify-behavior/scripts/handoff.mjs', import.meta.url));
const HOME_MAP = fileURLToPath(new URL('../../src/skills/sdlc/flows/implement-issue/scripts/home-map.mjs', import.meta.url));

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const node = (script, args, input) => {
  const res = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', input });
  if (res.status !== 0) throw new Error(`${script} ${args[0]}: ${res.stderr}`);
  return res.stdout;
};

/** The cli-summary case as the map update rewrites it: a third, refunded order is now counted. */
export const UPDATED_SUMMARY = MAP_FILES[`${MAP}/features/cli-summary.md`].replace(
  'stdout equals `Orders: 2 | Paid: 1`',
  'stdout equals `Orders: 2 | Paid: 1 | Refunded: 0`',
);

/**
 * Worker A. `shopFiles` is shop's change on BRANCH; `mapFiles` (home-relative, `null` deletes) the map
 * update, or none to leave the map unchanged; `withMap: false` gives the home no map at all. `ws` and
 * `io` reuse a prepared home workspace and report directory. Returns the workspace, the handoff path and each revision it names.
 */
export function buildWorker(root, { shopFiles = { 'src/cli.mjs': '// paid total\n' }, mapFiles = null, payments = true, withMap = true, ws: given = null, io: givenIo = null } = {}) {
  const ws = given ?? homeWorkspace(join(root, 'team'), { payments, withMap });
  const io = givenIo ?? join(root, 'io');
  mkdirSync(io, { recursive: true });
  git(ws.shop.path, 'switch', '-q', '-c', BRANCH);
  const shopHead = commitFiles(ws.shop.path, shopFiles, 'feat: paid total');
  git(ws.shop.path, 'push', '-q', 'origin', BRANCH);
  const report = runChecks({ cwd: ws.shop.path, repo: 'shop', commands: [SHOP_CHECK], report: join(io, 'shop-checks.md') });

  let map = null;
  if (withMap) {
    const opened = JSON.parse(node(HOME_MAP, ['open', '--home', ws.home, '--branch', BRANCH]));
    if (mapFiles) {
      const deleted = Object.keys(mapFiles).filter((path) => mapFiles[path] === null);
      for (const path of deleted) rmSync(join(opened.worktree, path));
      commitFiles(opened.worktree, Object.fromEntries(Object.entries(mapFiles).filter(([, text]) => text !== null)), 'docs: update verification map for paid total');
    }
    map = JSON.parse(node(HOME_MAP, ['close', '--dir', opened.dir, '--map', MAP]));
  }
  const built = { ws, io, handoff: join(io, 'handoff.md'), shopBase: ws.shop.head, shopHead, map, round: 0 };
  compose(built, report);
  return built;
}

function compose(built, report) {
  const { ws, map } = built;
  const input = {
    item: 'SHOP-12',
    changed: [{ repo: 'shop', worktree: ws.shop.path, base: 'origin/main', report }],
    unchanged: ws.payments ? [{ repo: 'payments', checkout: ws.payments.path }] : [{ repo: 'payments', unavailable: 'not on disk' }],
    ...(map ? { map: { repo: 'home', checkout: ws.home, path: MAP, base: map.base, candidate: map.candidate } } : {}),
  };
  writeFileSync(built.handoff, node(HANDOFF, ['compose'], JSON.stringify(input)));
}

/**
 * Worker A's next round: commits `shopFiles` on shop's BRANCH and `paymentsFiles` on the unchanged
 * dependency's checkout, pushes both, reruns shop's check and composes the handoff again in place.
 */
export function rebuild(built, { shopFiles = null, paymentsFiles = null } = {}) {
  const { ws } = built;
  built.round += 1;
  if (shopFiles) {
    built.shopHead = commitFiles(ws.shop.path, shopFiles, `fix: round ${built.round}`);
    git(ws.shop.path, 'push', '-q', 'origin', BRANCH);
  }
  if (paymentsFiles) {
    commitFiles(ws.payments.path, paymentsFiles, `feat: payments round ${built.round}`);
    git(ws.payments.path, 'push', '-q', 'origin', 'HEAD:main');
    built.paymentsHead = git(ws.payments.path, 'rev-parse', 'HEAD');
  }
  const report = runChecks({ cwd: ws.shop.path, repo: 'shop', commands: [SHOP_CHECK], report: join(built.io, `shop-checks-${built.round}.md`) });
  compose(built, report);
  return built;
}

/**
 * Worker B: fresh clones under `<root>/worker-b` (payments left out with `payments: false`), and the
 * workspace bindings it would resolve, with shop's commands as `shopCommands`.
 */
export function verifierWorker(root, built, { payments = true, shopCommands = [`- test: \`${SHOP_CHECK}\` (AGENTS.md)`] } = {}) {
  const dir = join(root, 'worker-b');
  mkdirSync(dir, { recursive: true });
  const home = join(dir, 'home');
  const shop = join(dir, 'shop');
  git(dir, 'clone', '-q', built.ws.home, home);
  git(dir, 'clone', '-q', built.ws.shop.origin, shop);
  const pay = payments && built.ws.payments ? join(dir, 'payments') : null;
  if (pay) git(dir, 'clone', '-q', built.ws.payments.origin, pay);
  const bindings = [
    'Workspace: factory',
    `Team folder: ${dir}`,
    'Map: docs/verification',
    'Blocking: none',
    '',
    '## home',
    'Role: home',
    `Path: ${home}`,
    `Checkout: ${home} (main)`,
    '',
    '## shop',
    'Role: target',
    'Evidence: item: paid total',
    `Path: ${shop}`,
    'Available: yes',
    'Commands:',
    ...shopCommands,
    '',
    '## payments',
    'Role: dependency',
    'Evidence: map: checkout-charge',
    `Path: ${join(dir, 'payments')}`,
    pay ? 'Available: yes' : 'Available: no (not on disk)',
    ...(pay ? [] : ['Effect: evidence gap']),
    '',
  ].join('\n');
  const file = join(dir, 'bindings.md');
  writeFileSync(file, bindings);
  return { dir, home, shop, payments: pay, bindings: file };
}
