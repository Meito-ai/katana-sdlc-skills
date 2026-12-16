import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildWorker, UPDATED_SUMMARY, verifierWorker } from '../helpers/integrated-fixture.js';
import { MAP } from '../helpers/product-map-fixture.js';

// The build handoff carries the home map's base and candidate beside the code revisions, and a fresh
// worker resolves it against its own checkouts and commands (MEI-302: AC1, AC5, AC6).

const HANDOFF = fileURLToPath(new URL('../../src/skills/sdlc/atomic/verify-behavior/scripts/handoff.mjs', import.meta.url));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function root(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'katana-handoff-worker-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function run(...args) {
  const res = spawnSync(process.execPath, [HANDOFF, ...args], { encoding: 'utf8' });
  let json = null;
  try {
    json = JSON.parse(res.stdout);
  } catch {
    // not JSON
  }
  return { ...res, json };
}

const resolveOn = (built, worker) => run('resolve', '--handoff', built.handoff, '--workspace', worker.bindings);

test('AC1: the handoff records the home map base and its map-only candidate', (t) => {
  const dir = root(t);
  const built = buildWorker(dir, { mapFiles: { [`${MAP}/features/cli-summary.md`]: UPDATED_SUMMARY } });
  const text = readFileSync(built.handoff, 'utf8');
  assert.match(text, /^Outcome: pass$/m);
  assert.notEqual(built.map.candidate, built.map.base);
  assert.ok(text.includes(['## Map', '', '| Repo | Path | Base | Candidate |', '|---|---|---|---|', `| home | ${MAP} | ${built.map.base} | ${built.map.candidate} |`].join('\n')));
  const checked = run('check', '--handoff', built.handoff, '--checkout', `home=${built.ws.home}`);
  assert.deepEqual(checked.json.problems, [{ repo: 'home', reason: `checkout ${built.ws.home} at ${built.map.base}, handoff candidate ${built.map.candidate}` }]);
});

test('AC2: with no map change the handoff names the same base and candidate', (t) => {
  const dir = root(t);
  const built = buildWorker(dir);
  assert.equal(built.map.candidate, built.map.base);
  assert.ok(readFileSync(built.handoff, 'utf8').includes(`| home | ${MAP} | ${built.map.base} | ${built.map.base} |`));
});

test('AC5: a fresh worker resolves every revision in its own checkouts at other paths and pins them', (t) => {
  const dir = root(t);
  const built = buildWorker(dir, { mapFiles: { [`${MAP}/features/cli-summary.md`]: UPDATED_SUMMARY } });
  const worker = verifierWorker(dir, built);
  const res = resolveOn(built, worker);
  assert.equal(res.status, 0, res.stderr);
  assert.deepEqual(res.json, {
    outcome: 'pass',
    problems: [],
    participants: [`shop@${built.shopHead}: ${worker.shop}`, `payments@${built.ws.payments.head}: ${worker.payments}`].join('\n'),
    unavailable: [],
    map: { repo: 'home', path: MAP, base: built.map.base, candidate: built.map.candidate, checkout: worker.home },
  });
});

test('AC5: a revision this worker has not fetched rejects the handoff, naming the repo', (t) => {
  const dir = root(t);
  const built = buildWorker(dir);
  const worker = verifierWorker(dir, built);
  git(worker.shop, 'update-ref', '-d', `refs/remotes/origin/${'feat-shop-12-paid-total'}`);
  git(worker.shop, 'reflog', 'expire', '--expire=now', '--all');
  git(worker.shop, 'gc', '-q', '--prune=now');
  const res = resolveOn(built, worker);
  assert.equal(res.status, 1);
  assert.deepEqual(res.json.problems, [{ repo: 'shop', reason: `revision ${built.shopHead} not in ${worker.shop}: fetch it` }]);
});

test('AC5, AC6: commands that differ from the ones this worker finds for a repo reject its recorded checks', (t) => {
  const dir = root(t);
  const built = buildWorker(dir);
  const worker = verifierWorker(dir, built, { shopCommands: ['- lint: `npm run lint` (package.json scripts)', '- test: `node --check src/cli.mjs` (AGENTS.md)', '- single-test: `node --test <file>` (AGENTS.md)'] });
  const res = resolveOn(built, worker);
  assert.equal(res.status, 1);
  assert.deepEqual(res.json.problems, [{ repo: 'shop', reason: 'commands differ: `npm run lint` not run; rerun its checks' }]);
});

test('R4: an unavailable dependency leaves no participant line and is no reason to reject; an unavailable target is', (t) => {
  const dir = root(t);
  const built = buildWorker(dir);
  const worker = verifierWorker(dir, built, { payments: false });
  const res = resolveOn(built, worker);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.json.participants, `shop@${built.shopHead}: ${worker.shop}`);
  assert.deepEqual(res.json.unavailable, [{ repo: 'payments', reason: 'not on disk' }]);

  rmSync(worker.shop, { recursive: true, force: true });
  const missing = resolveOn(built, worker);
  assert.equal(missing.status, 1);
  assert.deepEqual(missing.json.problems, [{ repo: 'shop', reason: `not on disk: ${worker.shop}` }]);
});
