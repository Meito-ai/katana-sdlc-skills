import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

const hook = fileURLToPath(new URL('../../scripts/stale-skills-hook.js', import.meta.url));
const settingsPath = fileURLToPath(new URL('../../.claude/settings.json', import.meta.url));

function writeFiles(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

function createWorkspace(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'stale-skills-hook-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFiles(dir, files);
  return dir;
}

function runHook({ cwd, input, env, spawnCwd } = {}) {
  const stdin = input !== undefined ? input : cwd ? JSON.stringify({ cwd }) : '';
  const mergedEnv = { ...process.env, ...env };
  if (!env || !('CLAUDE_PROJECT_DIR' in env)) delete mergedEnv.CLAUDE_PROJECT_DIR;
  const result = spawnSync(process.execPath, [hook], {
    input: stdin,
    encoding: 'utf8',
    cwd: spawnCwd ?? cwd ?? tmpdir(),
    env: mergedEnv,
  });
  return result;
}

describe('stale skills hook', () => {
  test('stays silent and exits 0 when all self-referenced skills are in sync', (t) => {
    const dir = createWorkspace(t, {
      'apm.yml': [
        'name: demo',
        'devDependencies:',
        '  apm:',
        '    - ./src/skills/sdlc/atomic/alpha',
        '    - ./src/skills/beta',
      ].join('\n') + '\n',
      'src/skills/sdlc/atomic/alpha/SKILL.md': '# alpha\n',
      'src/skills/beta/SKILL.md': '# beta\n',
      '.claude/skills/alpha/SKILL.md': '# alpha\n',
      '.claude/skills/beta/SKILL.md': '# beta\n',
    });

    const result = runHook({ cwd: dir });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, '');
  });

  test('reports a stale skill when a source file differs from its deployed copy', (t) => {
    const dir = createWorkspace(t, {
      'apm.yml': [
        'name: demo',
        'devDependencies:',
        '  apm:',
        '    - ./src/skills/sdlc/atomic/alpha',
        '    - ./src/skills/beta',
      ].join('\n') + '\n',
      'src/skills/sdlc/atomic/alpha/SKILL.md': '# alpha v2\n',
      'src/skills/beta/SKILL.md': '# beta\n',
      '.claude/skills/alpha/SKILL.md': '# alpha v1\n',
      '.claude/skills/beta/SKILL.md': '# beta\n',
    });

    const result = runHook({ cwd: dir });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'stale: alpha; run apm install\n');
  });

  test('reports missing deployed skill directories sorted alphabetically', (t) => {
    const dir = createWorkspace(t, {
      'apm.yml': [
        'name: demo',
        'devDependencies:',
        '  apm:',
        '    - ./src/skills/zeta',
        '    - ./src/skills/sdlc/atomic/alpha',
        '    - ./src/skills/mid',
      ].join('\n') + '\n',
      'src/skills/zeta/SKILL.md': '# zeta\n',
      'src/skills/sdlc/atomic/alpha/SKILL.md': '# alpha\n',
      'src/skills/mid/SKILL.md': '# mid\n',
      '.claude/skills/mid/SKILL.md': '# mid\n',
    });

    const result = runHook({ cwd: dir });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'stale: alpha, zeta; run apm install\n');
  });

  test('detects missing or extra nested files and ignores hidden dotfiles', (t) => {
    const dir = createWorkspace(t, {
      'apm.yml': [
        'name: demo',
        'devDependencies:',
        '  apm:',
        '    - ./src/skills/missing-nested',
        '    - ./src/skills/extra-nested',
        '    - ./src/skills/clean-dotfiles',
      ].join('\n') + '\n',
      'src/skills/missing-nested/SKILL.md': '# m\n',
      'src/skills/missing-nested/scripts/run.mjs': 'console.log(1);\n',
      '.claude/skills/missing-nested/SKILL.md': '# m\n',

      'src/skills/extra-nested/SKILL.md': '# e\n',
      '.claude/skills/extra-nested/SKILL.md': '# e\n',
      '.claude/skills/extra-nested/scripts/stale.mjs': 'console.log(2);\n',

      'src/skills/clean-dotfiles/SKILL.md': '# c\n',
      'src/skills/clean-dotfiles/.DS_Store': 'junk\n',
      '.claude/skills/clean-dotfiles/SKILL.md': '# c\n',
      '.claude/skills/clean-dotfiles/.hidden-dir/file.txt': 'ignored\n',
    });

    const result = runHook({ cwd: dir });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'stale: extra-nested, missing-nested; run apm install\n');
  });

  test('checks all targets from apm.yml and reports each stale skill once', (t) => {
    const dir = createWorkspace(t, {
      'apm.yml': [
        'name: demo',
        'targets:',
        '  - agent-skills',
        '  - claude',
        'devDependencies:',
        '  apm:',
        '    - ./src/skills/both-stale',
        '    - ./src/skills/agents-only-stale',
        '    - ./src/skills/synced',
      ].join('\n') + '\n',
      'src/skills/both-stale/SKILL.md': '# v2\n',
      '.agents/skills/both-stale/SKILL.md': '# v1\n',
      '.claude/skills/both-stale/SKILL.md': '# v1\n',

      'src/skills/agents-only-stale/SKILL.md': '# v2\n',
      '.agents/skills/agents-only-stale/SKILL.md': '# v1\n',
      '.claude/skills/agents-only-stale/SKILL.md': '# v2\n',

      'src/skills/synced/SKILL.md': '# ok\n',
      '.agents/skills/synced/SKILL.md': '# ok\n',
      '.claude/skills/synced/SKILL.md': '# ok\n',
    });

    const result = runHook({ cwd: dir });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'stale: agents-only-stale, both-stale; run apm install\n');
  });

  test('exits 0 and stays silent when apm.yml is missing, outside a repo, or stdin JSON is malformed', (t) => {
    const emptyDir = createWorkspace(t, {});

    const missingApm = runHook({ cwd: emptyDir });
    assert.equal(missingApm.status, 0, missingApm.stderr);
    assert.equal(missingApm.stdout, '');

    const outsideRepo = runHook({ cwd: tmpdir() });
    assert.equal(outsideRepo.status, 0, outsideRepo.stderr);
    assert.equal(outsideRepo.stdout, '');

    const malformed = runHook({ input: '{not valid json' });
    assert.equal(malformed.status, 0, malformed.stderr);
    assert.equal(malformed.stdout, '');
  });

  test('falls back to CLAUDE_PROJECT_DIR when stdin is empty', (t) => {
    const dir = createWorkspace(t, {
      'apm.yml': [
        'name: demo',
        'devDependencies:',
        '  apm:',
        '    - ./src/skills/alpha',
      ].join('\n') + '\n',
      'src/skills/alpha/SKILL.md': '# v2\n',
      '.claude/skills/alpha/SKILL.md': '# v1\n',
    });

    const result = runHook({ input: '', env: { CLAUDE_PROJECT_DIR: dir } });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'stale: alpha; run apm install\n');
  });

  test('walks up parent directories from a nested cwd to find apm.yml', (t) => {
    const dir = createWorkspace(t, {
      'apm.yml': [
        'name: demo',
        'devDependencies:',
        '  apm:',
        '    - ./src/skills/alpha',
      ].join('\n') + '\n',
      'src/skills/alpha/SKILL.md': '# v2\n',
      '.claude/skills/alpha/SKILL.md': '# v1\n',
    });
    const nested = join(dir, 'src', 'nested', 'dir');
    mkdirSync(nested, { recursive: true });

    const result = runHook({ cwd: nested });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, 'stale: alpha; run apm install\n');
  });

  test('.claude/settings.json registers SessionStart running scripts/stale-skills-hook.js', () => {
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'));
    const sessionStart = settings?.hooks?.SessionStart;
    assert.ok(Array.isArray(sessionStart), 'hooks.SessionStart must be an array');
    const commands = sessionStart.flatMap((entry) => entry.hooks ?? []);
    const staleHook = commands.find(
      (h) => h.type === 'command' && typeof h.command === 'string' && h.command.includes('scripts/stale-skills-hook.js')
    );
    assert.ok(staleHook, 'SessionStart must register scripts/stale-skills-hook.js');
    assert.equal(staleHook.command, 'node "$CLAUDE_PROJECT_DIR/scripts/stale-skills-hook.js" || true');
    assert.equal(staleHook.timeout, 15);
  });
});
