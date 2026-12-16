import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// check-change reuses the results of a report at the pinned build, failures included, and runs only
// what is missing or stale (MEI-327 AC2).

const CHECK_PLAN = fileURLToPath(new URL('../../src/skills/sdlc/atomic/check-change/scripts/check-plan.mjs', import.meta.url));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function repo(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'katana-check-plan-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'a.txt'), 'a\n');
  git(dir, 'add', 'a.txt');
  git(dir, '-c', 'user.name=T', '-c', 'user.email=t@example.test', 'commit', '-q', '-m', 'init');
  return { dir, head: git(dir, 'rev-parse', 'HEAD') };
}

const report = (commit, rows, left = 'none') => [
  '# Verification report', '', `Commit: ${commit}`, '', '## Checks', '| Command | Exit | Result |', '|---|---|---|',
  ...rows.map(([command, exit, result]) => `| \`${command}\` | ${exit} | ${result} |`), `Checks left changes: ${left}`, '',
].join('\n');

function plan(t, dir, text, commands) {
  const path = join(dir, '..', `checks-${Math.random().toString(16).slice(2)}.md`);
  writeFileSync(path, text);
  t.after(() => rmSync(path, { force: true }));
  const res = spawnSync(process.execPath, [CHECK_PLAN, '--previous', path], { cwd: dir, input: JSON.stringify(commands), encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout);
}

test('reuses passing and failing results at the pinned commit and runs only the missing command', (t) => {
  const { dir, head } = repo(t);
  const rows = plan(t, dir, report(head, [['npm run lint', 0, 'pass'], ['npm test', 1, 'fail']]), ['npm run lint', 'npm test', 'npm run build']);
  assert.deepEqual(rows, [
    { command: 'npm run lint', exit: 0, result: 'pass' },
    { command: 'npm test', exit: 1, result: 'fail' },
    { command: 'npm run build' },
  ]);
});

test('a report from another commit is stale: every command runs again', (t) => {
  const { dir } = repo(t);
  const rows = plan(t, dir, report('f'.repeat(40), [['npm test', 0, 'pass']]), ['npm test']);
  assert.deepEqual(rows, [{ command: 'npm test' }]);
});

test('a report whose tooling dirtied the checkout is reused for nothing', (t) => {
  const { dir, head } = repo(t);
  const rows = plan(t, dir, report(head, [['npm test', 0, 'pass']], 'src/gen.js'), ['npm test']);
  assert.deepEqual(rows, [{ command: 'npm test' }]);
});
