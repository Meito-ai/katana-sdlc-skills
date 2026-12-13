import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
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
