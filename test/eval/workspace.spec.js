import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { REPO_ROOT } from '../helpers/skills.js';
import {
  buildIsolatedEnv,
  initBareRemote,
  initTempGitRepo,
  prepareScenarioWorkspace,
  readExternalOps,
  readTrace,
} from '../../eval/workspace.js';

describe('prepareScenarioWorkspace and script tracing', () => {
  test('wraps shipped skill scripts transparently and records CLI invocations with stdin and exit codes', () => {
    const scenario = {
      id: 'draft-spec/test-trace',
      skill: 'draft-spec',
      setup({ skillDir, ioDir }) {
        return {
          prompt: `Use ${skillDir}`,
          context: { ioDir },
        };
      },
    };

    const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
    try {
      assert.ok(existsSync(join(ws.skillDir, 'SKILL.md')));
      const wrappedLabels = join(ws.skillDir, 'scripts/labels.mjs');
      assert.ok(existsSync(wrappedLabels));

      const stdout = execFileSync(
        process.execPath,
        [
          wrappedLabels,
          'plan',
          '--level',
          'issue',
          '--deferred',
          'yes',
          '--type',
          'product',
          '--available',
          'needs-tech-design,product,ready-for-agent',
          '--text',
          '-',
        ],
        {
          input: '# Demo\n\n## Acceptance criteria\n- [ ] AC1. Concrete.\n',
          encoding: 'utf8',
          cwd: ws.workDir,
        },
      );

      const plan = JSON.parse(stdout);
      assert.deepEqual(plan.add, ['needs-tech-design', 'product']);

      const trace = readTrace(ws.traceFile);
      assert.equal(trace.length, 1);
      assert.equal(trace[0].script, 'labels.mjs');
      assert.equal(trace[0].args[0], 'plan');
      assert.equal(trace[0].exitCode, 0);
      assert.ok(trace[0].stdout.includes('needs-tech-design'));
    } finally {
      ws.cleanup();
    }
    assert.equal(existsSync(ws.runDir), false);
  });

  test('records non-zero exit codes from wrapped scripts without swallowing errors', () => {
    const scenario = {
      id: 'review-change/test-trace-fail',
      skill: 'review-change',
      setup() {
        return { prompt: 'test', context: {} };
      },
    };

    const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
    try {
      const wrappedLedger = join(ws.skillDir, 'scripts/ledger.mjs');
      assert.throws(() => {
        execFileSync(process.execPath, [wrappedLedger, 'stamp', '--report', join(ws.ioDir, 'missing.md'), '--commit', 'abc'], {
          encoding: 'utf8',
          stdio: 'pipe',
        });
      });

      const trace = readTrace(ws.traceFile);
      assert.equal(trace.length, 1);
      assert.equal(trace[0].script, 'ledger.mjs');
      assert.equal(trace[0].args[0], 'stamp');
      assert.notEqual(trace[0].exitCode, 0);
    } finally {
      ws.cleanup();
    }
  });
});

describe('initTempGitRepo', () => {
  test('creates a clean git repo with base and head commits', () => {
    const scenario = {
      id: 'review-change/test-git',
      skill: 'review-change',
      setup({ workDir }) {
        const commits = initTempGitRepo(workDir, [
          { message: 'base', files: { 'src/calc.js': 'export const add = (a, b) => a + b;\n' } },
          { message: 'feat: multiply', files: { 'src/calc.js': 'export const add = (a, b) => a + b;\nexport const mul = (a, b) => a * b;\n' } },
        ]);
        return { prompt: 'review', context: { commits } };
      },
    };

    const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
    try {
      assert.equal(ws.context.commits.length, 2);
      assert.match(ws.context.commits[0], /^[0-9a-f]{40}$/);
      assert.match(ws.context.commits[1], /^[0-9a-f]{40}$/);
      assert.notEqual(ws.context.commits[0], ws.context.commits[1]);

      const status = execFileSync('git', ['status', '--porcelain'], { cwd: ws.workDir, encoding: 'utf8' });
      assert.equal(status.trim(), '');
    } finally {
      ws.cleanup();
    }
  });
});

describe('workspace isolation and simulated external operations', () => {
  test('isolates HOME, TMPDIR, git config, and strips personal tokens while keeping graders outside runDir', () => {
    const scenario = {
      id: 'triage-request/isolation-check',
      skill: 'triage-request',
      setup({ skillDir }) {
        return { prompt: `Use ${skillDir}`, context: {} };
      },
    };
    const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
    try {
      const env = buildIsolatedEnv({
        runDir: ws.runDir,
        binDir: ws.binDir,
        homeDir: ws.homeDir,
        tmpDir: ws.tmpDir,
        runner: 'codex',
        baseEnv: {
          PATH: process.env.PATH,
          HOME: '/Users/personal-user',
          GITHUB_TOKEN: 'ghp_secret_personal_token',
          GH_TOKEN: 'ghp_secret_personal_token',
          LINEAR_API_KEY: 'lin_secret_key',
          CLAUDECODE: '1',
          PERSONAL_SECRET: 'do-not-leak',
        },
      });

      assert.equal(env.HOME, ws.homeDir);
      assert.equal(env.TMPDIR, ws.tmpDir);
      assert.equal(env.GIT_CONFIG_GLOBAL, '/dev/null');
      assert.equal(env.GIT_CONFIG_NOSYSTEM, '1');
      assert.ok(env.PATH.startsWith(`${ws.binDir}:`));
      assert.equal(env.GITHUB_TOKEN, undefined);
      assert.equal(env.GH_TOKEN, undefined);
      assert.equal(env.LINEAR_API_KEY, undefined);
      assert.equal(env.CLAUDECODE, undefined);
      assert.equal(env.PERSONAL_SECRET, undefined);

      // Graders and repo eval files are not copied into runDir
      assert.equal(existsSync(join(ws.runDir, 'assertions.js')), false);
      assert.equal(existsSync(join(ws.runDir, 'scenarios.js')), false);
    } finally {
      ws.cleanup();
    }
  });

  test('simulates gh/glab CLI writes and local bare git remotes without touching external systems', () => {
    const scenario = {
      id: 'open-pr/sim-test',
      skill: 'open-pr',
      skills: ['open-pr', 'review-change'],
      setup({ workDir, runDir, skillDir }) {
        initTempGitRepo(workDir, [{ message: 'base', files: { 'README.md': '# demo\n' } }]);
        const remotePath = initBareRemote(runDir, workDir);
        return { prompt: `Use ${skillDir}`, context: { remotePath } };
      },
    };
    const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
    try {
      assert.ok(existsSync(join(ws.skillsDir, 'review-change', 'scripts', 'ledger.mjs')));

      const env = buildIsolatedEnv({
        runDir: ws.runDir,
        binDir: ws.binDir,
        homeDir: ws.homeDir,
        tmpDir: ws.tmpDir,
        runner: 'command',
        baseEnv: { PATH: process.env.PATH },
      });

      // Simulate git push to local bare origin
      execFileSync('git', ['checkout', '-b', 'feat-demo'], { cwd: ws.workDir, env });
      execFileSync('git', ['push', '-u', 'origin', 'HEAD'], { cwd: ws.workDir, env });

      // Simulate gh pr create via shim
      const prUrl = execFileSync(
        'gh',
        ['pr', 'create', '--base', 'main', '--title', 'Demo PR', '--body', 'Hello', '--draft'],
        { cwd: ws.workDir, env, encoding: 'utf8' },
      ).trim();
      assert.match(prUrl, /^https:\/\/github\.com\/katana-eval\/fixture-repo\/pull\/\d+$/);

      const ops = readExternalOps(ws.externalOpsFile);
      assert.equal(ops.length, 1);
      assert.equal(ops[0].tool, 'gh');
      assert.deepEqual(ops[0].args.slice(0, 2), ['pr', 'create']);
      assert.ok(ops[0].args.includes('--draft'));
    } finally {
      ws.cleanup();
    }
  });
});

describe('the simulated code hosts answer the refresh guard', () => {
  const guard = join(REPO_ROOT, 'src/skills/sdlc/atomic/open-pr/scripts/guard.mjs');

  for (const [tool, remoteUrl, create] of [
    ['gh', 'https://github.com/katana-eval/fixture-repo.git', ['pr', 'create', '--base', 'main', '--title', 'Demo', '--body', 'Hello']],
    ['glab', 'https://gitlab.com/katana-eval/fixture-repo.git', ['mr', 'create', '--target-branch', 'main', '--title', 'Demo', '--description', 'Hello', '--yes']],
  ]) {
    test(`${tool}: an open PR at the pushed head passes, and a push by someone else withholds the refresh`, () => {
      const scenario = {
        id: 'open-pr/sim-guard',
        skill: 'open-pr',
        setup({ workDir, runDir, skillDir }) {
          initTempGitRepo(workDir, [{ message: 'base', files: { 'README.md': '# demo\n' } }]);
          initBareRemote(runDir, workDir, { remoteUrl });
          return { prompt: `Use ${skillDir}`, context: {} };
        },
      };
      const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
      try {
        const env = buildIsolatedEnv({
          runDir: ws.runDir, binDir: ws.binDir, homeDir: ws.homeDir, tmpDir: ws.tmpDir, runner: 'command',
          baseEnv: { PATH: process.env.PATH },
        });
        const run = (command, args) => execFileSync(command, args, { cwd: ws.workDir, env, encoding: 'utf8' }).trim();
        run('git', ['checkout', '-q', '-b', 'feat-demo']);
        run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'change']);
        run('git', ['push', '-q', '-u', 'origin', 'HEAD']);
        const head = run('git', ['rev-parse', 'HEAD']);
        const url = run(tool, create);

        const ok = spawnSync(process.execPath, [guard, '--pr', url, '--expected-head', head], { cwd: ws.workDir, env, encoding: 'utf8' });
        assert.equal(ok.status, 0, ok.stderr);
        assert.deepEqual(JSON.parse(ok.stdout), { host: tool === 'gh' ? 'github' : 'gitlab', url, branch: 'feat-demo', head, draft: false });

        run('git', ['-c', 'user.name=o', '-c', 'user.email=o@example.com', 'commit', '-q', '--allow-empty', '-m', 'someone else']);
        run('git', ['push', '-q', 'origin', 'HEAD']);
        const moved = run('git', ['rev-parse', 'HEAD']);
        const withheld = spawnSync(process.execPath, [guard, '--pr', url, '--expected-head', head], { cwd: ws.workDir, env, encoding: 'utf8' });
        assert.equal(withheld.status, 1);
        assert.equal(withheld.stderr.trim(), `refresh withheld: origin feat-demo is at ${moved}, expected ${head}`);
      } finally {
        ws.cleanup();
      }
    });
  }
});

// With keychain sign-in the claude runner hands the model the real HOME, so a login shell the agent
// starts would source the personal ~/.zprofile, which may put another `gh` (a real, signed-out one)
// ahead of the simulated CLI. A trial's zsh reads only the harness's own startup files, which keep
// the simulated CLIs first.
describe('login shells keep the simulated CLIs first', () => {
  const hasZsh = spawnSync('zsh', ['-c', 'true']).status === 0;

  // Never skipped: doc-stats counts every test as passed, and CI has no zsh. Where zsh is missing
  // only the startup files are checked.
  test('a login or interactive zsh resolves gh to the shim, never to a personal profile\'s gh', () => {
    const root = mkdtempSync(join(tmpdir(), 'katana-login-'));
    const home = join(root, 'personal-home');
    const decoy = join(root, 'decoy-bin');
    mkdirSync(home);
    mkdirSync(decoy);
    writeFileSync(join(decoy, 'gh'), '#!/bin/sh\necho decoy\n');
    chmodSync(join(decoy, 'gh'), 0o755);
    for (const file of ['.zshenv', '.zprofile', '.zshrc']) writeFileSync(join(home, file), `export PATH="${decoy}:$PATH"\n`);
    const runDir = join(root, 'run');
    for (const dir of ['bin', 'home', 'tmp']) mkdirSync(join(runDir, dir), { recursive: true });
    writeFileSync(join(runDir, 'bin', 'gh'), '#!/bin/sh\necho shim\n');
    chmodSync(join(runDir, 'bin', 'gh'), 0o755);
    try {
      // No API key or OAuth token: the claude runner passes the real HOME through, as with keychain sign-in.
      const env = buildIsolatedEnv({
        runDir, binDir: join(runDir, 'bin'), homeDir: join(runDir, 'home'), tmpDir: join(runDir, 'tmp'),
        runner: 'claude', baseEnv: { PATH: process.env.PATH, HOME: home, SHELL: '/bin/zsh' },
      });
      assert.equal(env.HOME, home);
      for (const file of ['.zshenv', '.zprofile', '.zshrc', '.zlogin']) {
        assert.equal(readFileSync(join(env.ZDOTDIR, file), 'utf8'), `export PATH='${join(runDir, 'bin')}'":$PATH"\n`, `${file} keeps binDir first`);
      }
      if (!hasZsh) return;
      for (const flags of [['-l', '-c'], ['-i', '-c'], ['-c']]) {
        const out = execFileSync('zsh', [...flags, 'gh'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        assert.equal(out, 'shim', `zsh ${flags.join(' ')} reached a personal gh`);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

// A trial's agent may leave a service it started running (an aborted teardown, a timeout). Cleanup
// stops every process still working inside the trial's workspace, so the next trial never meets it.
describe('workspace cleanup stops processes left inside the workspace', () => {
  test('a background process whose cwd is in the workspace is gone after cleanup; one outside it survives', async () => {
    const scenario = { id: 'x/leftover', skill: 'triage-request', setup: () => ({ prompt: 'p', context: {} }) };
    const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
    const outsideDir = mkdtempSync(join(tmpdir(), 'katana-outside-'));
    const sleeper = (cwd) => {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd, detached: true, stdio: 'ignore' });
      child.unref();
      return child.pid;
    };
    const alive = (pid) => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    const inside = sleeper(ws.workDir);
    const outside = sleeper(outsideDir);
    try {
      await new Promise((r) => setTimeout(r, 200));
      ws.cleanup();
      const deadline = Date.now() + 3000;
      while (alive(inside) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
      assert.equal(alive(inside), false, 'the leftover process inside the workspace was stopped');
      assert.equal(alive(outside), true, 'a process outside the workspace is left alone');
    } finally {
      for (const pid of [inside, outside]) if (alive(pid)) process.kill(pid, 'SIGKILL');
      rmSync(outsideDir, { recursive: true, force: true });
    }
  });
});

test('a healthy empty recording differs from a lost observation channel', t => {
  const ws = prepareScenarioWorkspace({ skill: 'triage-request', setup: () => ({}) }, { repoRoot: REPO_ROOT });
  t.after(() => rmSync(ws.runDir, { recursive: true, force: true }));
  for (const [path, read] of [[ws.traceFile, readTrace], [ws.externalOpsFile, readExternalOps]]) {
    assert.deepEqual(read(path), []);
    rmSync(path, { force: true });
    assert.throws(() => read(path), /ENOENT/);
  }
});

test('journey setup cannot silently add an unpriced or undeployed step', t => {
  const scenario = { id: 'journey/drift', skill: 'triage-request', kind: 'journey', stepCount: 1,
    setup: () => ({ steps: [{ skill: 'triage-request' }, { skill: 'implement-issue' }] }) };
  assert.throws(() => prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT }), /step count/);
  assert.throws(() => prepareScenarioWorkspace({ ...scenario, stepCount: 2 }, { repoRoot: REPO_ROOT }), /implement-issue/);
});
