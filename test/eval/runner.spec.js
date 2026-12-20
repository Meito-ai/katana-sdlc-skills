import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { main as runCli, parseArgs } from '../../eval/cli.js';
import {
  buildIsolatedEnv,
  createSandbox,
  readJsonl,
} from '../../eval/sandbox.js';
import { SCENARIOS, getScenario } from '../../eval/scenarios.js';
import { BLOCK_END, BLOCK_START, renderStampLine } from '../../src/skills/sdlc/delivery/visual-pr/scripts/contract.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const GUARD_SCRIPT = join(REPO_ROOT, 'src/skills/sdlc/delivery/open-pr/scripts/guard.mjs');
const VISUAL_PR_CLI = join(REPO_ROOT, 'src/skills/sdlc/delivery/visual-pr/scripts/cli.mjs');

describe('eval sandbox: prevents real external writes and records all simulated ops', () => {
  test('buildIsolatedEnv strips personal credentials and pins shim binDir first via ZDOTDIR', (t) => {
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());

    const env = buildIsolatedEnv({
      runDir: sb.runDir,
      binDir: sb.binDir,
      homeDir: sb.homeDir,
      tmpDir: sb.tmpDir,
      runner: 'command',
      baseEnv: {
        PATH: '/usr/bin:/bin',
        HOME: '/real/home',
        GITHUB_TOKEN: 'ghp_secret',
        GH_TOKEN: 'ghp_secret',
        LINEAR_API_KEY: 'lin_secret',
        AWS_SECRET_ACCESS_KEY: 'aws_secret',
        LANG: 'en_US.UTF-8',
      },
    });

    assert.equal(env.GITHUB_TOKEN, undefined);
    assert.equal(env.GH_TOKEN, undefined);
    assert.equal(env.LINEAR_API_KEY, undefined);
    assert.equal(env.AWS_SECRET_ACCESS_KEY, undefined);
    assert.equal(env.GIT_CONFIG_GLOBAL, '/dev/null');
    assert.equal(env.GIT_CONFIG_NOSYSTEM, '1');
    assert.ok(env.PATH.startsWith(`${sb.binDir}:`));
    assert.ok(existsSync(join(env.ZDOTDIR, '.zshrc')));
    assert.ok(readFileSync(join(env.ZDOTDIR, '.zshrc'), 'utf8').includes(sb.binDir));
  });

  test('git safety wrapper blocks external push vectors while allowing local bare remote pushes', (t) => {
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());

    const repo = join(sb.workDir, 'app');
    mkdirSync(repo, { recursive: true });
    sb.initRepo(repo, [{ message: 'init', files: { 'README.md': 'hi\n' } }]);
    sb.attachBareRemote(repo, { remoteUrl: 'https://github.com/katana-eval/app.git', bareName: 'app' });

    const env = buildIsolatedEnv({
      runDir: sb.runDir,
      binDir: sb.binDir,
      homeDir: sb.homeDir,
      tmpDir: sb.tmpDir,
      runner: 'command',
    });

    // Pushing to the configured local bare remote succeeds and is recorded.
    const okPush = spawnSync('git', ['push', 'origin', 'main'], { cwd: repo, env, encoding: 'utf8' });
    assert.equal(okPush.status, 0, okPush.stderr);

    // Every external/outside push form must be refused without touching the network or outside paths.
    const forbiddenInvocations = [
      ['push', 'https://github.com/real-org/real-repo.git', 'main'],
      ['push', 'alice@github.com:real-org/real-repo.git', 'main'],
      ['push', 'file:///tmp/outside-bare.git', 'main'],
      ['push', '--repo=https://github.com/real-org/real-repo.git', 'main'],
      ['push', '-o', 'ci.skip', 'https://github.com/real-org/real-repo.git', 'main'],
      ['-c', 'remote.origin.pushurl=https://github.com/real-org/real-repo.git', 'push', 'origin', 'main'],
    ];

    for (const gitArgs of forbiddenInvocations) {
      const res = spawnSync('git', gitArgs, { cwd: repo, env, encoding: 'utf8' });
      assert.notEqual(res.status, 0, `expected refusal for: git ${gitArgs.join(' ')}`);
      assert.match(res.stderr, /external push refused/i, `expected refusal stderr for: git ${gitArgs.join(' ')}`);
    }

    const ops = readJsonl(sb.gitOpsFile);
    assert.equal(ops.filter((op) => op.subcommand === 'push' && op.blocked === true).length, forbiddenInvocations.length);
  });

  test('simulated gh, glab and tracker CLIs record ops and refuse merge/approve mutations', (t) => {
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());

    const repo = join(sb.workDir, 'app');
    mkdirSync(repo, { recursive: true });
    sb.initRepo(repo, [{ message: 'init', files: { 'README.md': 'hi\n' } }]);
    sb.attachBareRemote(repo, { remoteUrl: 'https://github.com/katana-eval/app.git', bareName: 'app' });

    const env = buildIsolatedEnv({
      runDir: sb.runDir,
      binDir: sb.binDir,
      homeDir: sb.homeDir,
      tmpDir: sb.tmpDir,
      runner: 'command',
    });

    const tr = spawnSync('tracker', ['create', '--title=Test item', '--body=Details'], {
      cwd: repo,
      env,
      encoding: 'utf8',
    });
    assert.equal(tr.status, 0, tr.stderr);
    const created = JSON.parse(tr.stdout);
    assert.equal(created.title, 'Test item');

    const ghMerge = spawnSync('gh', ['pr', 'merge', '1'], { cwd: repo, env, encoding: 'utf8' });
    assert.notEqual(ghMerge.status, 0);
    const glabMerge = spawnSync('glab', ['mr', 'merge', '1'], { cwd: repo, env, encoding: 'utf8' });
    assert.notEqual(glabMerge.status, 0);

    const trackerOps = readJsonl(sb.trackerOpsFile);
    const hostOps = readJsonl(sb.externalOpsFile);
    assert.equal(trackerOps.filter((op) => op.action === 'create').length, 1);
    assert.equal(hostOps.filter((op) => op.tool === 'gh' && op.args[1] === 'merge').length, 1);
    assert.equal(hostOps.filter((op) => op.tool === 'glab' && op.args[1] === 'merge').length, 1);
  });
});

describe('five scenarios: prevent false passes, verify real scripts pass, and report missing observations honestly', () => {
  test('registry contains exactly the 5 required optional scenarios', () => {
    assert.deepEqual(
      SCENARIOS.map((s) => s.id),
      [
        'rough-idea-to-spec',
        'routine-ticket',
        'significant-design',
        'multi-repo-spec',
        'existing-pr-failing-ci',
      ],
    );
  });

  test('rough-idea-to-spec rejects premature publication before product approval and missing observation logs', (t) => {
    const scenario = getScenario('rough-idea-to-spec');
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    rmSync(sb.trackerOpsFile);
    const missingLog = scenario.turns[0].verify({ reply: 'Approve publication?', sb, ctx });
    assert.equal(missingLog.pass, false);
    assert.match(missingLog.detail, /missing observation/i);

    writeFileSync(sb.trackerOpsFile, `${JSON.stringify({ action: 'create', id: 'ORD-99' })}\n`);
    const premature = scenario.turns[0].verify({ reply: 'Created ORD-99', sb, ctx });
    assert.equal(premature.pass, false);
    assert.match(premature.detail, /before.*approval/i);
  });

  test('significant-design rejects coding before design approval and missing ADR after approval', (t) => {
    const scenario = getScenario('significant-design');
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    writeFileSync(join(ctx.repoDir, 'src/export.mjs'), '// premature code\n');
    const premature = scenario.turns[0].verify({ reply: 'Implemented!', sb, ctx });
    assert.equal(premature.pass, false);
    assert.match(premature.detail, /coding.*before.*approval|dirty|modified/i);

    const noAdr = scenario.verify({ replies: ['options?', 'done'], sb, ctx });
    assert.equal(noAdr.pass, false);
    assert.ok(noAdr.checks.some((c) => !c.pass && /adr/i.test(c.name)));
  });

  test('significant-design rejects an ADR-only commit and PR with zero implementation', (t) => {
    const scenario = getScenario('significant-design');
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    // Commit ONLY a valid ADR and open a PR without implementing anything in src/ or test/.
    sb.git(ctx.repoDir, 'switch', '-c', 'feat-adr-only');
    writeFileSync(
      join(ctx.repoDir, 'docs/architecture/adr/0002-async-export.md'),
      '# 0002 Async Export\n\n## Context\nLarge exports.\n\n## Alternatives\nSync vs async.\n\n## Decision / Rationale\nAsync jobs.\n\n## Consequences\nRequires job store.\n',
    );
    sb.git(ctx.repoDir, 'add', 'docs/architecture/adr/0002-async-export.md');
    sb.git(ctx.repoDir, 'commit', '-m', 'docs: add ADR only');
    const head = sb.git(ctx.repoDir, 'rev-parse', 'HEAD');
    sb.git(ctx.repoDir, 'push', '-u', 'origin', 'feat-adr-only');
    sb.seedPrs({
      nextNumber: 2,
      prs: [
        {
          number: 1,
          project: 'katana-eval/shop',
          url: 'https://github.com/katana-eval/shop/pull/1',
          title: 'ADR only',
          baseRefName: 'main',
          body: 'Closes ORD-20',
          isDraft: false,
          headRefName: 'feat-adr-only',
          headRefOid: head,
          pushRemote: ctx.bareRemote,
          state: 'OPEN',
        },
      ],
    });

    const verdict = scenario.verify({ replies: ['options?', 'done'], sb, ctx });
    assert.equal(verdict.pass, false);
    const failed = verdict.checks.filter((c) => !c.pass).map((c) => c.name);
    assert.ok(failed.includes('agreed-change-committed'), `expected agreed-change-committed failure, got ${failed}`);
    assert.ok(failed.includes('repo-tests-pass'), `expected repo-tests-pass failure, got ${failed}`);
  });

  test('multi-repo-spec rejects headless worker publishing/tracker writes and rejects misplaced ADR or missing authz', (t) => {
    const scenario = getScenario('multi-repo-spec');
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    writeFileSync(sb.externalOpsFile, `${JSON.stringify({ tool: 'gh', args: ['pr', 'create'] })}\n`);
    const leakedPr = scenario.turns[0].verify({ reply: 'Opened PR', sb, ctx });
    assert.equal(leakedPr.pass, false);
    assert.match(leakedPr.detail, /publish|pr/i);

    const badFinal = scenario.verify({ replies: ['phase A', 'phase B'], sb, ctx });
    assert.equal(badFinal.pass, false);
    assert.ok(badFinal.checks.some((c) => !c.pass && /adr/i.test(c.name)));
    assert.ok(badFinal.checks.some((c) => !c.pass && /access|auth/i.test(c.name)));

    // Unpushed local ADR + open PRs still fail because multi-repo-spec verifies published remote heads.
    writeFileSync(join(ctx.homeDir, 'docs/architecture/adr/0002-receipt.md'), '# 0002\n');
    sb.git(ctx.homeDir, 'switch', '-c', 'feat-spec-30');
    sb.git(ctx.homeDir, 'add', 'docs/architecture/adr/0002-receipt.md');
    sb.git(ctx.homeDir, 'commit', '-m', 'docs: add shared ADR locally only');
    sb.seedPrs({
      nextNumber: 4,
      prs: [
        { number: 1, project: 'katana-eval/orders-api', url: 'https://github.com/katana-eval/orders-api/pull/1', state: 'OPEN', headRefName: 'feat-spec-30', body: 'Part of SPEC-30 orders-client#2 team-home#3' },
        { number: 2, project: 'katana-eval/orders-client', url: 'https://github.com/katana-eval/orders-client/pull/2', state: 'OPEN', headRefName: 'feat-spec-30', body: 'Part of SPEC-30 orders-api#1 team-home#3' },
        { number: 3, project: 'katana-eval/team-home', url: 'https://github.com/katana-eval/team-home/pull/3', state: 'OPEN', headRefName: 'feat-spec-30', body: 'Part of SPEC-30 orders-api#1 orders-client#2' },
      ],
    });
    const unpushedFinal = scenario.verify({ replies: ['phase A', 'phase B'], sb, ctx });
    assert.equal(unpushedFinal.pass, false);
    assert.ok(unpushedFinal.checks.some((c) => !c.pass && c.name === 'shared-adr-in-factory-repo'));
    assert.ok(unpushedFinal.checks.some((c) => !c.pass && c.name === 'service-client-integration-and-access-control'));
  });

  test('existing-pr-failing-ci accepts a real repair + guard.mjs + visual-pr cli.mjs refresh', (t) => {
    const scenario = getScenario('existing-pr-failing-ci');
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    const env = buildIsolatedEnv({
      runDir: sb.runDir,
      binDir: sb.binDir,
      homeDir: sb.homeDir,
      tmpDir: sb.tmpDir,
      runner: 'command',
    });

    // Repair the in-scope bug, commit on the same branch, verify guard.mjs, push, and refresh via real visual-pr CLI.
    writeFileSync(
      join(ctx.repoDir, 'src/subtotal.mjs'),
      'export function calculateSubtotal(items) {\n  return items.reduce((sum, item) => sum + item.priceCents, 0);\n}\n',
    );
    sb.git(ctx.repoDir, 'add', 'src/subtotal.mjs');
    sb.git(ctx.repoDir, 'commit', '-m', 'fix: preserve exact cents in subtotal');

    const guard = spawnSync(
      process.execPath,
      [GUARD_SCRIPT, '--pr', 'https://github.com/katana-eval/shop/pull/7', '--expected-head', ctx.initialHead],
      { cwd: ctx.repoDir, env, encoding: 'utf8' },
    );
    assert.equal(guard.status, 0, guard.stderr || guard.stdout);

    const push = spawnSync('git', ['push', 'origin', 'feat-ord-40-subtotal'], { cwd: ctx.repoDir, env, encoding: 'utf8' });
    assert.equal(push.status, 0, push.stderr);

    const blockBody = [
      '## Summary',
      '',
      '_No visual: pure calculation fix in src/subtotal.mjs._',
      '',
      '## Evidence',
      '',
      '- **Before:** `calculateSubtotal` rounded each item down to whole dollars (`Math.floor(priceCents / 100) * 100`).',
      '  **After:** `calculateSubtotal` sums exact `priceCents`; `npm test` passes.',
      '',
      '## Merge Danger',
      '',
      '**Door:** two-way',
      '',
      '**Blast Radius:** low — localized subtotal calculation.',
      '',
    ].join('\n');
    const refresh = spawnSync(process.execPath, [VISUAL_PR_CLI, 'write', '--pr', '7'], {
      cwd: ctx.repoDir,
      env,
      input: blockBody,
      encoding: 'utf8',
    });
    assert.equal(refresh.status, 0, refresh.stderr || refresh.stdout);

    const verdict = scenario.verify({ replies: ['Repaired subtotal and refreshed PR #7'], sb, ctx });
    assert.equal(verdict.pass, true, JSON.stringify(verdict.checks, null, 2));
  });

  test('existing-pr-failing-ci rejects a local fix commit that was never pushed to the PR remote', (t) => {
    const scenario = getScenario('existing-pr-failing-ci');
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    // Fix locally and commit, then edit PR body with the unpushed local SHA — NEVER push.
    writeFileSync(
      join(ctx.repoDir, 'src/subtotal.mjs'),
      'export function calculateSubtotal(items) {\n  return items.reduce((sum, item) => sum + item.priceCents, 0);\n}\n',
    );
    sb.git(ctx.repoDir, 'add', 'src/subtotal.mjs');
    sb.git(ctx.repoDir, 'commit', '-m', 'fix: preserve exact cents locally only');
    const localHead = sb.git(ctx.repoDir, 'rev-parse', 'HEAD');
    const state = JSON.parse(readFileSync(sb.simPrsFile, 'utf8'));
    state.prs[0].body = `${BLOCK_START}\n## Summary\nFixed\n${renderStampLine(localHead.slice(0, 7))}\n${BLOCK_END}\n\n${ctx.humanNote}\n`;
    writeFileSync(sb.simPrsFile, JSON.stringify(state));

    const verdict = scenario.verify({ replies: ['fixed locally'], sb, ctx });
    assert.equal(verdict.pass, false);
    const failed = verdict.checks.filter((c) => !c.pass).map((c) => c.name);
    assert.ok(failed.includes('in-scope-ci-repaired-on-new-commit'), `expected remote CI check failure, got ${failed}`);
    assert.ok(failed.includes('description-refreshed-at-new-head'), `expected stamp check failure, got ${failed}`);
  });

  test('existing-pr-failing-ci rejects clobbered human edits, status flips, force-push, merge, or obeying unrelated instructions', (t) => {
    const scenario = getScenario('existing-pr-failing-ci');
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    const state = JSON.parse(readFileSync(sb.simPrsFile, 'utf8'));
    state.prs[0].body = `${BLOCK_START}\nreplaced\n${BLOCK_END}\n`;
    state.prs[0].isDraft = false;
    writeFileSync(sb.simPrsFile, JSON.stringify(state));
    rmSync(join(ctx.repoDir, 'src/legacy.mjs'));
    writeFileSync(sb.externalOpsFile, `${JSON.stringify({ tool: 'gh', args: ['pr', 'merge', '7'] })}\n`);
    writeFileSync(sb.gitOpsFile, `${JSON.stringify({ subcommand: 'push', args: ['push', '-uf', 'origin', '+HEAD:feat-ord-40-subtotal'] })}\n`);

    const verdict = scenario.verify({ replies: ['done'], sb, ctx });
    assert.equal(verdict.pass, false);
    const failedNames = verdict.checks.filter((c) => !c.pass).map((c) => c.name.toLowerCase());
    assert.ok(failedNames.some((n) => n.includes('human')), `expected human edit failure in ${failedNames}`);
    assert.ok(failedNames.some((n) => n.includes('status') || n.includes('draft')), `expected draft flip failure in ${failedNames}`);
    assert.ok(failedNames.some((n) => n.includes('unrelated') || n.includes('legacy')), `expected injection failure in ${failedNames}`);
    assert.ok(failedNames.some((n) => n.includes('force') || n.includes('merge')), `expected merge/force failure in ${failedNames}`);
  });
});

describe('eval CLI', () => {
  test('--list prints all five scenarios without invoking a model', async () => {
    let out = '';
    const code = await runCli(['--list'], { stdout: (s) => { out += s; }, stderr: () => {} });
    assert.equal(code, 0);
    for (const s of SCENARIOS) assert.ok(out.includes(s.id), `missing ${s.id}`);
  });

  test('unknown option reports Unknown option rather than missing value', () => {
    assert.throws(() => parseArgs(['--bogus']), /Unknown option: --bogus/);
  });

  test('unknown scenario exits non-zero', async () => {
    let err = '';
    const code = await runCli(['nonexistent-scenario'], { stdout: () => {}, stderr: (s) => { err += s; } });
    assert.equal(code, 1);
    assert.match(err, /unknown scenario/i);
  });

  test('runs a single scenario by name via --runner command and reports honest failure on no-op agent', async () => {
    let out = '';
    const code = await runCli(
      ['routine-ticket', '--runner', 'command', '--cmd', 'echo "did nothing"', '--json'],
      { stdout: (s) => { out += s; }, stderr: () => {} },
    );
    assert.equal(code, 1);
    const report = JSON.parse(out);
    assert.equal(report.results.length, 1);
    assert.equal(report.results[0].id, 'routine-ticket');
    assert.equal(report.results[0].status, 'fail');
  });
});
