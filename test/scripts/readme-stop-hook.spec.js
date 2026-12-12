import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

const hook = fileURLToPath(new URL('../../scripts/readme-stop-hook.js', import.meta.url));

function runHook(repo, payload = {}) {
  const result = spawnSync(process.execPath, [hook], { input: JSON.stringify({ cwd: repo, ...payload }), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout ? JSON.parse(result.stdout) : null;
}

// Exercise the same documentation inputs as CI. No test suite, eval runner or installed packages.
function createRepo(t) {
  const repo = mkdtempSync(join(tmpdir(), 'readme-hook-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  for (const file of ['README.md', 'docs', 'src', '.claude-plugin', 'package.json', 'apm.yml', 'AGENTS.md', 'LICENSE', 'CHANGELOG.md', '.github', 'eval/scenarios.js']) {
    cpSync(file, join(repo, file), { recursive: true });
  }
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  return { repo, git };
}

describe('readme stop hook', () => {
  test('checks a guide-only edit and accepts valid prose without a full test run', (t) => {
    const { repo } = createRepo(t);
    const guide = join(repo, 'docs/setup.md');
    appendFileSync(guide, '\nMore prose.\n');
    assert.equal(runHook(repo), null);
    appendFileSync(guide, '\n[broken](missing.md)\n');
    const result = runHook(repo);
    assert.equal(result.decision, 'block');
    assert.match(result.reason, /docs\/setup.md.*missing.md/);
  });

  test('reports missing catalog and contract entries and SDLC map omissions together', (t) => {
    const { repo } = createRepo(t);
    const skill = join(repo, 'src/skills/sdlc/atomic/demo');
    mkdirSync(skill);
    writeFileSync(join(skill, 'SKILL.md'), '---\nname: demo\ndescription: Demo.\n---\n');
    const result = runHook(repo);
    assert.equal(result.decision, 'block');
    assert.match(result.reason, /README.md.*demo/);
    assert.match(result.reason, /atomic-skills.md.*demo/);
    assert.match(result.reason, /map.*demo|demo.*map/i);
    assert.match(result.reason, /readme:stamp/);
  });

  test('blocks a committed SVG edit, but stays silent outside the branch diff or on re-entry', (t) => {
    const { repo, git } = createRepo(t);
    appendFileSync(join(repo, 'docs/diagrams/intake.svg'), '\n');
    git('add', '.');
    git('commit', '-q', '-m', 'edit SVG');
    assert.equal(runHook(repo, { stop_hook_active: true }), null);
    assert.match(runHook(repo).reason, /intake.svg/);
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(join(repo, 'other.txt'), 'y\n');
    assert.equal(runHook(repo), null);
  });

  test('stays silent outside a git repo', () => {
    assert.equal(runHook(tmpdir()), null);
  });
});
