import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const atomic = new URL('../../src/skills/sdlc/atomic/', import.meta.url);
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const shell = (cwd, command) => execFileSync('sh', ['-c', command], { cwd, encoding: 'utf8' });
const node = (cwd, args, input) => execFileSync(process.execPath, args, { cwd, encoding: 'utf8', input }).trim();

function report(sha, rows) {
  return [
    '# Verification report', '', 'Commit: ' + sha, '', '## Checks',
    '| Command | Exit | Result |', '|---|---|---|',
    ...rows.map(({ command, exit, result }) => '| `' + command + '` | ' + exit + ' | ' + result + ' |'),
    'Checks left changes: none', '', '## Mutation', 'Surviving mutants: not recorded', '',
  ].join('\n');
}

test('an independent verifier consumes a transferred check report and verifies the same commit', (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'katana-handoff-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const implementer = join(root, 'implementer', 'repo');
  const verifier = join(root, 'verifier', 'repo');
  mkdirSync(dirname(implementer));
  mkdirSync(dirname(verifier));
  git(root, 'init', '-b', 'main', implementer);
  const commit = (...args) => git(implementer, '-c', 'user.name=Implementer',
    '-c', 'user.email=implementer@example.test', 'commit', ...args);
  writeFileSync(join(implementer, 'feature.mjs'), 'console.log("Export ready");\n');
  git(implementer, 'add', 'feature.mjs');
  commit('-m', 'Implement export');
  assert.equal(git(implementer, 'status', '--porcelain'), '');

  const lint = 'git diff --check HEAD';
  const build = 'node --check feature.mjs';
  const tests = 'git ls-files --error-unmatch feature.mjs';
  const sha = git(implementer, 'rev-parse', 'HEAD');
  const inputReport = join(dirname(implementer), 'checks.md');
  writeFileSync(inputReport, report(sha, [lint, build].map((command) => {
    shell(implementer, command);
    return { command, exit: 0, result: 'pass' };
  })));

  const bundle = join(root, 'handoff.bundle');
  git(implementer, 'bundle', 'create', bundle, 'main');
  git(root, 'clone', '--branch', 'main', bundle, verifier);
  const deliveredReport = join(dirname(verifier), 'checks.md');
  copyFileSync(inputReport, deliveredReport);
  rmSync(inputReport);
  git(verifier, 'remote', 'remove', 'origin');
  rmSync(bundle);

  const checkPlan = join(dirname(verifier), 'check-plan.mjs');
  const ledger = join(dirname(verifier), 'ledger.mjs');
  copyFileSync(fileURLToPath(new URL('verify-change/scripts/check-plan.mjs', atomic)), checkPlan);
  copyFileSync(fileURLToPath(new URL('review-change/scripts/ledger.mjs', atomic)), ledger);
  assert.equal(git(verifier, 'rev-parse', 'HEAD'), sha);
  assert.equal(git(verifier, 'status', '--porcelain'), '');
  const plan = () => JSON.parse(node(verifier, [checkPlan, '--previous', deliveredReport],
    JSON.stringify([lint, build, tests])));
  const candidates = plan();
  assert.deepEqual(candidates, [
    { command: lint, exit: 0, result: 'pass' },
    { command: build, exit: 0, result: 'pass' },
    { command: tests },
  ]);
  const results = candidates.map((row) => {
    if (row.exit !== undefined) return row;
    shell(verifier, row.command);
    return { command: row.command, exit: 0, result: 'pass' };
  });
  const observed = node(verifier, ['feature.mjs']);
  assert.equal(observed, 'Export ready');
  const final = join(dirname(verifier), 'verification.md');
  writeFileSync(final, report(sha, results) + '\n## Evidence\n| AC1 | evidence | ' + observed + ' |\n');
  assert.equal(node(verifier, [ledger, 'stamp', '--report', final, '--commit', sha]), 'ok: report ran on ' + sha);

  commit('--allow-empty', '-m', 'Fix verification finding');
  git(implementer, 'bundle', 'create', bundle, 'main');
  git(verifier, 'fetch', bundle, 'main');
  git(verifier, 'merge', '--ff-only', 'FETCH_HEAD');
  assert.deepEqual(plan(), [{ command: lint }, { command: build }, { command: tests }]);
});
