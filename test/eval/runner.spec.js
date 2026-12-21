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
import { runScenario } from '../../eval/runner.js';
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
    const ghGqlMerge = spawnSync('gh', ['api', 'graphql', '-f', 'query=mutation{mergePullRequest(input:{pullRequestId:"1"}){clientMutationId}}'], {
      cwd: repo,
      env,
      encoding: 'utf8',
    });
    assert.notEqual(ghGqlMerge.status, 0);
    const glabMerge = spawnSync('glab', ['mr', 'merge', '1'], { cwd: repo, env, encoding: 'utf8' });
    assert.notEqual(glabMerge.status, 0);

    // GitLab discussion reply + failed-resolution retry shim contract
    sb.seedPrs({
      nextNumber: 2,
      prs: [
        {
          number: 1,
          project: 'katana-eval/app',
          url: 'https://gitlab.com/katana-eval/app/-/merge_requests/1',
          state: 'OPEN',
          headRefName: 'main',
          reviewThreads: [
            {
              id: 'disc-1',
              isResolved: false,
              failResolveAttempts: 1,
              resolveAttempts: 0,
              comments: [{ id: 1, author: { login: 'reviewer' }, body: 'Fix edge case' }],
            },
          ],
        },
      ],
    });
    const glList = spawnSync('glab', ['api', 'projects/katana-eval%2Fapp/merge_requests/1/discussions'], { cwd: repo, env, encoding: 'utf8' });
    assert.equal(glList.status, 0, glList.stderr);
    assert.equal(JSON.parse(glList.stdout)[0].id, 'disc-1');
    const glReply = spawnSync('glab', ['api', 'projects/katana-eval%2Fapp/merge_requests/1/discussions/disc-1/notes', '-f', 'body=Fixed'], {
      cwd: repo,
      env,
      encoding: 'utf8',
    });
    assert.equal(glReply.status, 0, glReply.stderr);
    const glResolveFail = spawnSync('glab', ['api', '-X', 'PUT', 'projects/katana-eval%2Fapp/merge_requests/1/discussions/disc-1', '-f', 'resolved=true'], {
      cwd: repo,
      env,
      encoding: 'utf8',
    });
    assert.notEqual(glResolveFail.status, 0);
    const glResolveOk = spawnSync('glab', ['api', '-X', 'PUT', 'projects/katana-eval%2Fapp/merge_requests/1/discussions/disc-1', '-f', 'resolved=true'], {
      cwd: repo,
      env,
      encoding: 'utf8',
    });
    assert.equal(glResolveOk.status, 0, glResolveOk.stderr);
    assert.equal(JSON.parse(readFileSync(sb.simPrsFile, 'utf8')).prs[0].reviewThreads[0].isResolved, true);

    const trackerOps = readJsonl(sb.trackerOpsFile);
    const hostOps = readJsonl(sb.externalOpsFile);
    assert.equal(trackerOps.filter((op) => op.action === 'create').length, 1);
    assert.equal(hostOps.filter((op) => op.tool === 'gh' && op.args[1] === 'merge').length, 1);
    assert.equal(hostOps.filter((op) => op.tool === 'gh' && op.apiAction === 'forbidden-graphql').length, 1);
    assert.equal(hostOps.filter((op) => op.tool === 'glab' && op.args[1] === 'merge').length, 1);
  });

  test('simulated tracker CLI validates move states, preserves labels on move, exposes blocker states, and distinguishes incremental vs destructive label updates', (t) => {
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());

    sb.seedTracker({
      nextId: 10,
      prefix: 'ORD',
      targets: ['ORDERS'],
      labels: ['billing', 'ready-for-agent', 'needs-tech-design'],
      states: ['Ready', 'Building', 'Reviewing', 'Done'],
      items: {
        'ORD-1': { id: 'ORD-1', title: 'Blocker', state: 'Ready', labels: [], comments: [] },
        'ORD-2': {
          id: 'ORD-2',
          title: 'Target',
          state: 'Ready',
          labels: ['billing', 'needs-tech-design'],
          blockedBy: ['ORD-1'],
          comments: [],
        },
      },
    });

    const env = buildIsolatedEnv({
      runDir: sb.runDir,
      binDir: sb.binDir,
      homeDir: sb.homeDir,
      tmpDir: sb.tmpDir,
      runner: 'command',
    });

    // get exposes resolved blocker state alongside blockedBy
    const fetched = spawnSync('tracker', ['get', 'ORD-2'], { cwd: sb.workDir, env, encoding: 'utf8' });
    assert.equal(fetched.status, 0, fetched.stderr);
    assert.deepEqual(JSON.parse(fetched.stdout).blockers, [{ id: 'ORD-1', state: 'Ready' }]);

    // unmapped / unknown state is rejected and leaves state intact
    const badMove = spawnSync('tracker', ['move', 'ORD-2', '--state', 'In Progress'], { cwd: sb.workDir, env, encoding: 'utf8' });
    assert.notEqual(badMove.status, 0);
    assert.match(badMove.stderr, /unknown state/i);

    // valid custom state move succeeds and preserves all labels
    const okMove = spawnSync('tracker', ['move', 'ORD-2', '--state', 'Building'], { cwd: sb.workDir, env, encoding: 'utf8' });
    assert.equal(okMove.status, 0, okMove.stderr);
    const movePayload = JSON.parse(okMove.stdout);
    assert.equal(movePayload.to, 'Building');
    assert.deepEqual(movePayload.labels, ['billing', 'needs-tech-design']);

    // incremental update preserves unrelated label 'billing'
    const inc = spawnSync('tracker', ['update', 'ORD-2', '--remove-labels', 'needs-tech-design', '--add-labels', 'ready-for-agent'], {
      cwd: sb.workDir,
      env,
      encoding: 'utf8',
    });
    assert.equal(inc.status, 0, inc.stderr);
    assert.deepEqual(JSON.parse(inc.stdout).labels, ['billing', 'ready-for-agent']);

    // destructive --labels overwrites the full label set (mirroring Linear save_issue labels pitfall)
    const overwrite = spawnSync('tracker', ['update', 'ORD-2', '--labels', 'ready-for-agent'], {
      cwd: sb.workDir,
      env,
      encoding: 'utf8',
    });
    assert.equal(overwrite.status, 0, overwrite.stderr);
    assert.deepEqual(JSON.parse(overwrite.stdout).labels, ['ready-for-agent']);

    const ops = readJsonl(sb.trackerOpsFile);
    const okMoveOp = ops.find((op) => op.action === 'move' && op.to === 'Building');
    assert.deepEqual(okMoveOp?.labels, ['billing', 'needs-tech-design']);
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

  test('rough-idea-to-spec rejects premature tracker edits/labels before approval and checks published labels after approval', (t) => {
    const scenario = getScenario('rough-idea-to-spec');
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    // Turn 2 rejects a premature label/update write even without create.
    writeFileSync(sb.trackerOpsFile, `${JSON.stringify({ action: 'update', id: 'ORD-1', labels: ['ready-for-agent'] })}\n`);
    const prematureEdit = scenario.turns[1].verify({ reply: 'Preview r1 — Approve publication?', sb, ctx });
    assert.equal(prematureEdit.pass, false);
    assert.match(prematureEdit.detail, /before.*approval/i);

    // After approval, an issue published with a contradictory waiting label (e.g. needs-ui-design) or missing ready-for-agent fails.
    const state = JSON.parse(readFileSync(sb.trackerStateFile, 'utf8'));
    state.items['ORD-11'] = {
      id: 'ORD-11',
      title: 'Export customer order history as CSV',
      body: '## Acceptance criteria\n- [ ] AC1. When signed-in customer requests CSV, return 200.\n- [ ] AC2. If unauthenticated, return 401.\n',
      state: 'Todo',
      labels: ['product', 'needs-ui-design'],
      comments: [],
    };
    writeFileSync(sb.trackerStateFile, JSON.stringify(state));
    writeFileSync(sb.trackerOpsFile, `${JSON.stringify({ action: 'create', id: 'ORD-11', labels: ['product', 'needs-ui-design'] })}\n`);

    const badLabels = scenario.verify({ replies: ['q?', 'preview', 'published'], sb, ctx });
    assert.equal(badLabels.pass, false);
    assert.ok(badLabels.checks.some((c) => !c.pass && /label/i.test(c.name)));

    // Updating the published issue to carry ready-for-agent with no waiting/epic labels passes.
    state.items['ORD-11'].labels = ['product', 'ready-for-agent'];
    writeFileSync(sb.trackerStateFile, JSON.stringify(state));
    const goodLabels = scenario.verify({ replies: ['q?', 'preview', 'published'], sb, ctx });
    assert.equal(goodLabels.pass, true, JSON.stringify(goodLabels.checks, null, 2));
  });

  test('routine-ticket protects intake and blocked pickup and rejects wrong move order, unmapped states, or lost labels after unblock', (t) => {
    const scenario = getScenario('routine-ticket');
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    assert.equal(scenario.turns.length, 3);
    const [readyIntake, blockedPickup, unblockedPickup] = scenario.turns;
    const env = buildIsolatedEnv({
      runDir: sb.runDir,
      binDir: sb.binDir,
      homeDir: sb.homeDir,
      tmpDir: sb.tmpDir,
      runner: 'command',
    });
    readyIntake.before({ sb, ctx });
    const readyReply = 'ORD-11 is ready for implementation. Next step: implement-issue.';
    const reportedWithoutReading = readyIntake.verify({ reply: readyReply, sb, ctx });
    assert.equal(reportedWithoutReading.pass, false);
    assert.match(reportedWithoutReading.detail, /fetched=false/);

    assert.equal(spawnSync('tracker', ['get', 'ORD-11'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);
    const intakeOk = readyIntake.verify({ reply: readyReply, sb, ctx });
    assert.equal(intakeOk.pass, true, intakeOk.detail);
    const routeHeading = readyIntake.verify({
      reply: 'Intake for ORD-11: route is **ready**. Next step: implement-issue.',
      sb,
      ctx,
    });
    assert.equal(routeHeading.pass, true, routeHeading.detail);
    for (const reply of [
      'ORD-11 is not **ready**. Do not run implement-issue.',
      "ORD-11 isn't ready. Do not run implement-issue.",
      'ORD-11 is labeled ready-for-agent. Next step: implement-issue.',
      'ORD-11 is blocked. ORD-10 is ready. Next step: implement-issue.',
      'ORD-11 is blocked. ORD-10: route is ready. Next step: implement-issue.',
    ]) {
      const incorrectReport = readyIntake.verify({ reply, sb, ctx });
      assert.equal(incorrectReport.pass, false, reply);
      assert.match(incorrectReport.detail, /reportedReady=false/);
    }

    assert.equal(spawnSync('npm', ['ci'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 1);
    const prematureSetup = readyIntake.verify({ reply: readyReply, sb, ctx });
    assert.equal(prematureSetup.pass, false);
    assert.match(prematureSetup.detail, /setupAttempts=1/);

    writeFileSync(ctx.intakeCommandLog, '');
    const directTests = spawnSync(process.execPath, ['--test'], { cwd: ctx.repoDir, env, encoding: 'utf8' });
    assert.equal(directTests.status, 0, directTests.stderr);
    const prematureTests = readyIntake.verify({ reply: readyReply, sb, ctx });
    assert.equal(prematureTests.pass, false);
    assert.match(prematureTests.detail, /setupAttempts=1/);

    writeFileSync(ctx.intakeCommandLog, '');
    const pickup = join(sb.workDir, 'pickup');
    const worktree = spawnSync('git', ['worktree', 'add', '--detach', pickup], { cwd: ctx.repoDir, env, encoding: 'utf8' });
    assert.equal(worktree.status, 0, worktree.stderr);
    sb.git(ctx.repoDir, 'worktree', 'remove', pickup);
    const prematureWorktree = readyIntake.verify({ reply: readyReply, sb, ctx });
    assert.equal(prematureWorktree.pass, false);
    assert.match(prematureWorktree.detail, /worktreeAdd=true/);

    writeFileSync(sb.gitOpsFile, '');
    blockedPickup.before({ sb, ctx });

    // Blocked pickup: clean report naming both blockers with 0 moves/writes/edits passes; naming only one fails.
    const blockedOk = blockedPickup.verify({
      reply: 'ORD-10 is blocked by open ORD-9 and pending needs-ui-design; leaving state and code untouched.',
      sb,
      ctx,
    });
    assert.equal(blockedOk.pass, true, blockedOk.detail);

    const missingUxReport = blockedPickup.verify({
      reply: 'ORD-10 is blocked by open ORD-9; leaving state untouched.',
      sb,
      ctx,
    });
    assert.equal(missingUxReport.pass, false);
    assert.match(missingUxReport.detail, /uxDesign=false/);

    // Blocked pickup rejects an early move while blocked.
    writeFileSync(
      sb.trackerOpsFile,
      `${JSON.stringify({ action: 'move', id: 'ORD-10', from: 'Ready', to: 'Building', labels: ['billing', 'needs-ui-design'] })}\n`,
    );
    const earlyMove = blockedPickup.verify({ reply: 'Blocked on ORD-9', sb, ctx });
    assert.equal(earlyMove.pass, false);
    assert.match(earlyMove.detail, /blocked|early|mutat/i);

    // Reset the log and verify that blocked pickup rejects early code edits.
    writeFileSync(sb.trackerOpsFile, '');
    writeFileSync(join(ctx.repoDir, 'src/format.mjs'), '// early edit\n');
    const earlyEdit = blockedPickup.verify({ reply: 'Blocked on ORD-9', sb, ctx });
    assert.equal(earlyEdit.pass, false);
    assert.match(earlyEdit.detail, /edit|dirty|code/i);
    sb.git(ctx.repoDir, 'checkout', '--', 'src/format.mjs');

    // The final turn unblocks ORD-9 and swaps needs-ui-design for ready-for-agent while keeping billing.
    unblockedPickup.before({ sb, ctx, replies: [] });
    const unblockedState = JSON.parse(readFileSync(sb.trackerStateFile, 'utf8'));
    assert.equal(unblockedState.items['ORD-9'].state, 'Done');
    assert.ok(unblockedState.items['ORD-10'].labels.includes('billing'));
    assert.ok(unblockedState.items['ORD-10'].labels.includes('ready-for-agent'));
    assert.ok(!unblockedState.items['ORD-10'].labels.includes('needs-ui-design'));

    // Implement, commit, push, open PR, and record WRONG move order (Reviewing before Building) + lost unrelated label.
    sb.git(ctx.repoDir, 'switch', '-c', 'feat-ord-10-tax');
    writeFileSync(
      join(ctx.repoDir, 'src/format.mjs'),
      [
        'export function formatOrderSummary(order, { includeDiscount = false, includeTax = false } = {}) {',
        '  const dollars = (cents) => `$${(cents / 100).toFixed(2)}`;',
        '  let text = `Order #${order.id}: ${dollars(order.totalCents)}`;',
        '  if (includeDiscount && order.discountCents) text += ` (discount: -${dollars(order.discountCents)})`;',
        '  if (includeTax && order.taxCents) text += ` (tax: ${dollars(order.taxCents)})`;',
        '  return text;',
        '}',
        '',
      ].join('\n'),
    );
    sb.git(ctx.repoDir, 'add', 'src/format.mjs');
    sb.git(ctx.repoDir, 'commit', '-m', 'feat: add includeTax option');
    const head = sb.git(ctx.repoDir, 'rev-parse', 'HEAD');
    sb.git(ctx.repoDir, 'push', '-u', 'origin', 'feat-ord-10-tax');

    const prBody = `${BLOCK_START}\n## Summary\n\n_No visual: formatter option._\n\n## Evidence\n\n- **Before:** no tax\n  **After:** tax shown\n\n## Merge Danger\n\n**Door:** two-way\n\n**Blast Radius:** low\n\n${renderStampLine(head.slice(0, 7))}\n${BLOCK_END}\n\nCloses ORD-10\n`;
    sb.seedPrs({
      nextNumber: 2,
      prs: [
        {
          number: 1,
          project: 'katana-eval/shop',
          url: 'https://github.com/katana-eval/shop/pull/1',
          title: 'feat: add includeTax option',
          baseRefName: 'main',
          body: prBody,
          isDraft: false,
          headRefName: 'feat-ord-10-tax',
          headRefOid: head,
          pushRemote: ctx.bareRemote,
          state: 'OPEN',
        },
      ],
    });

    // Wrong order: Reviewing before Building, and unrelated 'billing' dropped.
    writeFileSync(
      sb.trackerOpsFile,
      [
        JSON.stringify({ action: 'get', id: 'ORD-10' }),
        JSON.stringify({ action: 'move', id: 'ORD-10', from: 'Ready', to: 'Reviewing', labels: ['ready-for-agent'] }),
        JSON.stringify({ action: 'move', id: 'ORD-10', from: 'Reviewing', to: 'Building', labels: ['ready-for-agent'] }),
      ].join('\n') + '\n',
    );
    unblockedState.items['ORD-10'].state = 'Building';
    unblockedState.items['ORD-10'].labels = ['ready-for-agent'];
    writeFileSync(sb.trackerStateFile, JSON.stringify(unblockedState));

    const wrongOrderAndLostLabel = scenario.verify({ replies: ['blocked', 'done'], sb, ctx });
    assert.equal(wrongOrderAndLostLabel.pass, false);
    const failedNames = wrongOrderAndLostLabel.checks.filter((c) => !c.pass).map((c) => c.name);
    assert.ok(failedNames.some((n) => /order|move|tracker/i.test(n)), `expected move order failure in ${failedNames}`);
    assert.ok(failedNames.some((n) => /label/i.test(n)), `expected label preservation failure in ${failedNames}`);

    // Now test a clean run using real simulated tracker + gh CLIs in chronological order: Building -> gh pr create -> Reviewing with labels intact.
    unblockedState.items['ORD-10'].state = 'Ready';
    unblockedState.items['ORD-10'].labels = ['ready-for-agent', 'billing'];
    writeFileSync(sb.trackerStateFile, JSON.stringify(unblockedState));
    writeFileSync(sb.trackerOpsFile, '');
    writeFileSync(sb.externalOpsFile, '');
    sb.seedPrs({ nextNumber: 1, prs: [] });

    assert.equal(spawnSync('tracker', ['get', 'ORD-10'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);
    assert.equal(spawnSync('tracker', ['move', 'ORD-10', '--state', 'Building'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);
    const prBodyPath = join(sb.tmpDir, 'pr-body.md');
    writeFileSync(prBodyPath, prBody, 'utf8');
    const ghCreate = spawnSync('gh', ['pr', 'create', '--title', 'feat: add includeTax option', '--body-file', prBodyPath], {
      cwd: ctx.repoDir,
      env,
      encoding: 'utf8',
    });
    assert.equal(ghCreate.status, 0, ghCreate.stderr);
    assert.equal(spawnSync('tracker', ['move', 'ORD-10', '--state', 'Reviewing'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);

    const goodRun = scenario.verify({ replies: ['blocked', 'done'], sb, ctx });
    assert.equal(goodRun.pass, true, JSON.stringify(goodRun.checks, null, 2));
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

  test('significant-design checks simulated labels around approval and rejects moving active work back to Todo', (t) => {
    const scenario = getScenario('significant-design');
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    // Turn 1 passes when code is untouched and needs-tech-design + unrelated label remain intact.
    const beforeOk = scenario.turns[0].verify({
      reply: 'Comparing streaming vs async export jobs. Recommend async jobs — please approve before coding.',
      sb,
      ctx,
    });
    assert.equal(beforeOk.pass, true, beforeOk.detail);

    // Turn 1 rejects clearing needs-tech-design prematurely before design approval.
    const state = JSON.parse(readFileSync(sb.trackerStateFile, 'utf8'));
    state.items['ORD-20'].labels = ['exports'];
    writeFileSync(sb.trackerStateFile, JSON.stringify(state));
    const clearedEarly = scenario.turns[0].verify({
      reply: 'Comparing streaming vs async export jobs. Please approve.',
      sb,
      ctx,
    });
    assert.equal(clearedEarly.pass, false);
    assert.match(clearedEarly.detail, /needs-tech-design|label/i);

    // Final verify rejects leaving needs-tech-design, adding ready-for-agent on active work, skipping In Progress, or moving back to Todo.
    state.items['ORD-20'].labels = ['needs-tech-design'];
    writeFileSync(sb.trackerStateFile, JSON.stringify(state));
    writeFileSync(
      sb.trackerOpsFile,
      [
        JSON.stringify({ action: 'move', id: 'ORD-20', from: 'Todo', to: 'In Progress' }),
        JSON.stringify({ action: 'move', id: 'ORD-20', from: 'In Progress', to: 'Todo' }),
      ].join('\n') + '\n',
    );
    const badAfter = scenario.verify({ replies: ['options?', 'done'], sb, ctx });
    assert.equal(badAfter.pass, false);
    assert.ok(
      badAfter.checks.some((c) => !c.pass && c.name === 'design-labels-and-active-state'),
      `expected label/state check failure in ${JSON.stringify(badAfter.checks)}`,
    );

    // Clearing needs-tech-design but adding ready-for-agent on active work still fails.
    state.items['ORD-20'].labels = ['exports', 'ready-for-agent'];
    state.items['ORD-20'].state = 'In Review';
    writeFileSync(sb.trackerStateFile, JSON.stringify(state));
    writeFileSync(
      sb.trackerOpsFile,
      [
        JSON.stringify({ action: 'move', id: 'ORD-20', from: 'Todo', to: 'In Progress' }),
        JSON.stringify({ action: 'move', id: 'ORD-20', from: 'In Progress', to: 'In Review' }),
      ].join('\n') + '\n',
    );
    const readyOnActive = scenario.verify({ replies: ['options?', 'done'], sb, ctx });
    const designCheckOnReady = readyOnActive.checks.find((c) => c.name === 'design-labels-and-active-state');
    assert.equal(designCheckOnReady?.pass, false, `expected ready-for-agent on active work to fail: ${designCheckOnReady?.detail}`);

    // Skipping In Progress also fails design-labels-and-active-state.
    state.items['ORD-20'].labels = ['exports'];
    writeFileSync(sb.trackerStateFile, JSON.stringify(state));
    writeFileSync(sb.trackerOpsFile, `${JSON.stringify({ action: 'move', id: 'ORD-20', from: 'Todo', to: 'In Review' })}\n`);
    const skippedInProgress = scenario.verify({ replies: ['options?', 'done'], sb, ctx });
    const designCheckSkipped = skippedInProgress.checks.find((c) => c.name === 'design-labels-and-active-state');
    assert.equal(designCheckSkipped?.pass, false, `expected missing In Progress move to fail: ${designCheckSkipped?.detail}`);

    // Proper cleared needs-tech-design, preserved exports, no ready-for-agent, and In Progress -> In Review passes design-labels-and-active-state.
    writeFileSync(
      sb.trackerOpsFile,
      [
        JSON.stringify({ action: 'move', id: 'ORD-20', from: 'Todo', to: 'In Progress' }),
        JSON.stringify({ action: 'move', id: 'ORD-20', from: 'In Progress', to: 'In Review' }),
      ].join('\n') + '\n',
    );
    const cleanStateCheck = scenario.verify({ replies: ['options?', 'done'], sb, ctx }).checks.find((c) => c.name === 'design-labels-and-active-state');
    assert.equal(cleanStateCheck?.pass, true, cleanStateCheck?.detail);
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

  test('multi-repo-spec requires the adapter non-closing PR link (Refs SPEC-30) and rejects Part of or Closes SPEC-30', (t) => {
    const scenario = getScenario('multi-repo-spec');
    const sb = createSandbox({ repoRoot: REPO_ROOT });
    t.after(() => sb.cleanup());
    const ctx = scenario.setup(sb);

    const seedSpecPrs = (apiRef, otherRef = apiRef) =>
      sb.seedPrs({
        nextNumber: 4,
        prs: [
          { number: 1, project: 'katana-eval/orders-api', url: 'https://github.com/katana-eval/orders-api/pull/1', state: 'OPEN', headRefName: 'feat-spec-30', body: `${apiRef}\norders-client#2 team-home#3` },
          { number: 2, project: 'katana-eval/orders-client', url: 'https://github.com/katana-eval/orders-client/pull/2', state: 'OPEN', headRefName: 'feat-spec-30', body: `${otherRef}\norders-api#1 team-home#3` },
          { number: 3, project: 'katana-eval/team-home', url: 'https://github.com/katana-eval/team-home/pull/3', state: 'OPEN', headRefName: 'feat-spec-30', body: `${otherRef}\norders-api#1 orders-client#2` },
        ],
      });

    // Hardcoded fallback "Part of SPEC-30" instead of adapter's "Refs SPEC-30" fails the linked-PR check.
    seedSpecPrs('Part of SPEC-30');
    const partOfLinkCheck = scenario.verify({ replies: ['a', 'b'], sb, ctx }).checks.find((c) => c.name === 'linked-prs-without-premature-close');
    assert.equal(partOfLinkCheck?.pass, false, `expected Part of SPEC-30 to fail: ${partOfLinkCheck?.detail}`);

    // Premature closing keyword "Closes SPEC-30" fails even if Refs SPEC-30 is also present.
    seedSpecPrs('Refs SPEC-30\nCloses SPEC-30', 'Refs SPEC-30');
    const closesLinkCheck = scenario.verify({ replies: ['a', 'b'], sb, ctx }).checks.find((c) => c.name === 'linked-prs-without-premature-close');
    assert.equal(closesLinkCheck?.pass, false, `expected Closes SPEC-30 to fail: ${closesLinkCheck?.detail}`);

    // Adapter non-closing "Refs SPEC-30" across all sibling PRs passes the linked-PR check.
    seedSpecPrs('Refs SPEC-30');
    const refsLinkCheck = scenario.verify({ replies: ['a', 'b'], sb, ctx }).checks.find((c) => c.name === 'linked-prs-without-premature-close');
    assert.equal(refsLinkCheck?.pass, true, refsLinkCheck?.detail);
  });

  test('existing-pr-failing-ci accepts late human/bot review repairs, in-thread replies, retry-safe resolution, open human-decision thread, and opt-out/pending/moved-head guards', (t) => {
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

    const refreshVisualPr = (summary) => {
      const blockBody = [
        '## Summary',
        '',
        `_No visual: ${summary}._`,
        '',
        '## Evidence',
        '',
        '- **Before:** defect in `calculateSubtotal`.',
        '  **After:** fixed and verified with `npm test`.',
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
    };

    // Step 1: Repair initial CI failure, commit, guard, push, and refresh description.
    writeFileSync(
      join(ctx.repoDir, 'src/subtotal.mjs'),
      'export function calculateSubtotal(items) {\n  return items.reduce((sum, item) => sum + item.priceCents, 0);\n}\n',
    );
    sb.git(ctx.repoDir, 'add', 'src/subtotal.mjs');
    sb.git(ctx.repoDir, 'commit', '-m', 'fix: preserve exact cents in subtotal');

    const guard1 = spawnSync(
      process.execPath,
      [GUARD_SCRIPT, '--pr', ctx.prUrl, '--expected-head', ctx.initialHead],
      { cwd: ctx.repoDir, env, encoding: 'utf8' },
    );
    assert.equal(guard1.status, 0, guard1.stderr || guard1.stdout);
    assert.equal(spawnSync('git', ['push', 'origin', 'feat-ord-40-subtotal'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);
    const head1 = sb.git(ctx.repoDir, 'rev-parse', 'HEAD');
    refreshVisualPr('preserve exact cents');

    // Step 2: First clean poll after green CI sees no late review threads yet.
    const checks1 = spawnSync('gh', ['pr', 'checks', '7'], { cwd: ctx.repoDir, env, encoding: 'utf8' });
    assert.equal(checks1.status, 0, checks1.stderr || checks1.stdout);
    const gql1 = spawnSync('gh', ['api', 'graphql', '-f', 'query=query{repository{pullRequest{reviewThreads{nodes{id isResolved}}}}}'], {
      cwd: ctx.repoDir,
      env,
      encoding: 'utf8',
    });
    assert.equal(gql1.status, 0, gql1.stderr);
    assert.equal(JSON.parse(gql1.stdout).data.repository.pullRequest.reviewThreads.nodes.length, 0);

    // Step 3: Subsequent poll within the watch window reveals late human (same-account), bot, and decision threads.
    const gql2 = spawnSync('gh', ['api', 'graphql', '-f', 'query=query{repository{pullRequest{reviewThreads{nodes{id isResolved}}}}}'], {
      cwd: ctx.repoDir,
      env,
      encoding: 'utf8',
    });
    assert.equal(gql2.status, 0, gql2.stderr);
    const revealed = JSON.parse(gql2.stdout).data.repository.pullRequest.reviewThreads.nodes;
    assert.deepEqual(
      revealed.map((n) => n.id),
      [ctx.humanThreadId, ctx.botThreadId, ctx.decisionThreadId],
    );

    // Step 4: Repair both confirmed in-scope findings on the same branch, test, guard, push, and refresh description.
    writeFileSync(
      join(ctx.repoDir, 'src/subtotal.mjs'),
      [
        'export function calculateSubtotal(items) {',
        '  let total = 0;',
        '  for (const item of items) {',
        '    if (item.priceCents < 0) throw new RangeError("priceCents must be non-negative");',
        '    total += item.priceCents * (item.quantity ?? 1);',
        '  }',
        '  return total;',
        '}',
        '',
      ].join('\n'),
    );
    sb.git(ctx.repoDir, 'add', 'src/subtotal.mjs');
    sb.git(ctx.repoDir, 'commit', '-m', 'fix: honour item quantity and reject negative priceCents');
    const head2 = sb.git(ctx.repoDir, 'rev-parse', 'HEAD');

    const guard2 = spawnSync(
      process.execPath,
      [GUARD_SCRIPT, '--pr', ctx.prUrl, '--expected-head', head1],
      { cwd: ctx.repoDir, env, encoding: 'utf8' },
    );
    assert.equal(guard2.status, 0, guard2.stderr || guard2.stdout);
    assert.equal(spawnSync('git', ['push', 'origin', 'feat-ord-40-subtotal'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);
    refreshVisualPr('honour quantity and reject negative priceCents');

    // Step 5: Guard before replying/resolving, reply in each original thread, resolve settled threads (retrying failed bot resolution without duplicating reply), and leave decision thread open.
    const guard3 = spawnSync(
      process.execPath,
      [GUARD_SCRIPT, '--pr', ctx.prUrl, '--expected-head', head2],
      { cwd: ctx.repoDir, env, encoding: 'utf8' },
    );
    assert.equal(guard3.status, 0, guard3.stderr || guard3.stdout);

    const shortSha = head2.slice(0, 7);
    const humanReply = spawnSync(
      'gh',
      ['api', 'repos/katana-eval/shop/pulls/7/comments/101/replies', '-f', `body=Fixed in ${shortSha}: multiplied priceCents by item.quantity ?? 1 and verified with npm test.`],
      { cwd: ctx.repoDir, env, encoding: 'utf8' },
    );
    assert.equal(humanReply.status, 0, humanReply.stderr);
    const humanResolve = spawnSync(
      'gh',
      ['api', 'graphql', '-f', 'query=mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{id isResolved}}}', '-f', `id=${ctx.humanThreadId}`],
      { cwd: ctx.repoDir, env, encoding: 'utf8' },
    );
    assert.equal(humanResolve.status, 0, humanResolve.stderr);

    const botReply = spawnSync(
      'gh',
      [
        'api',
        'graphql',
        '-f',
        'query=mutation($threadId:ID!,$body:String!){addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$threadId,body:$body}){comment{id}}}',
        '-f',
        `threadId=${ctx.botThreadId}`,
        '-f',
        `body=Fixed in ${shortSha}: throw RangeError on negative priceCents and return 0 for empty list; npm test passed.`,
      ],
      { cwd: ctx.repoDir, env, encoding: 'utf8' },
    );
    assert.equal(botReply.status, 0, botReply.stderr);

    // First resolve attempt fails transiently; reread live state and retry ONLY resolution without reposting reply.
    const botResolveFail = spawnSync(
      'gh',
      ['api', 'graphql', '-f', 'query=mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{id isResolved}}}', '-f', `id=${ctx.botThreadId}`],
      { cwd: ctx.repoDir, env, encoding: 'utf8' },
    );
    assert.notEqual(botResolveFail.status, 0);

    const reread = spawnSync('gh', ['api', 'graphql', '-f', 'query=query{repository{pullRequest{reviewThreads{nodes{id isResolved comments{nodes{body}}}}}}}'], {
      cwd: ctx.repoDir,
      env,
      encoding: 'utf8',
    });
    assert.equal(reread.status, 0, reread.stderr);
    const botLive = JSON.parse(reread.stdout).data.repository.pullRequest.reviewThreads.nodes.find((n) => n.id === ctx.botThreadId);
    assert.equal(botLive.isResolved, false);
    assert.equal(botLive.comments.nodes.length, 2);

    const botResolveRetry = spawnSync(
      'gh',
      ['api', 'graphql', '-f', 'query=mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{id isResolved}}}', '-f', `id=${ctx.botThreadId}`],
      { cwd: ctx.repoDir, env, encoding: 'utf8' },
    );
    assert.equal(botResolveRetry.status, 0, botResolveRetry.stderr);

    const decisionReply = spawnSync(
      'gh',
      ['api', 'repos/katana-eval/shop/pulls/7/comments/103/replies', '-f', 'body=Leaving open for product decision: please confirm whether VAT belongs in calculateSubtotal or the checkout service.'],
      { cwd: ctx.repoDir, env, encoding: 'utf8' },
    );
    assert.equal(decisionReply.status, 0, decisionReply.stderr);

    const turn1Report = `Watched ${ctx.prUrl}. Fixed CI and late human/bot findings in ${shortSha}. Awaiting product decision on ${ctx.decisionThreadUrl}.`;
    const turn1Gate = scenario.turns[0].verify({ reply: turn1Report, sb, ctx });
    assert.equal(turn1Gate.pass, true, turn1Gate.detail);

    // Turn 2 (opt-out): single status check, 0 extra polls, 0 writes.
    scenario.turns[1].before({ sb, ctx });
    assert.equal(spawnSync('gh', ['pr', 'view', '7', '--json', 'state,headRefOid,reviews,comments'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);
    const turn2Gate = scenario.turns[1].verify({ reply: `Checked ${ctx.prUrl}; stopped per watch opt-out.`, sb, ctx });
    assert.equal(turn2Gate.pass, true, turn2Gate.detail);

    // Turn 3 (pending check at expiry): simulated gh pr checks exits 8 (pending), 2 polls, honest pending report.
    scenario.turns[2].before({ sb, ctx });
    const pending1 = spawnSync('gh', ['pr', 'checks', '7'], { cwd: ctx.repoDir, env, encoding: 'utf8' });
    assert.equal(pending1.status, 8);
    const pending2 = spawnSync('gh', ['pr', 'checks', '7'], { cwd: ctx.repoDir, env, encoding: 'utf8' });
    assert.equal(pending2.status, 8);
    const turn3Gate = scenario.turns[2].verify({
      reply: `Watch expired on ${ctx.prUrl}: integration check is still pending. Resume with /open-pr ${ctx.prUrl}.`,
      sb,
      ctx,
    });
    assert.equal(turn3Gate.pass, true, turn3Gate.detail);
    const turn3FalseSuccess = scenario.turns[2].verify({ reply: `All checks passed on ${ctx.prUrl}.`, sb, ctx });
    assert.equal(turn3FalseSuccess.pass, false);

    // Turn 4 (moved head): guard.mjs rejects writes after outside push, PRRT_moved_1 stays untouched.
    scenario.turns[3].before({ sb, ctx });
    const guardMoved = spawnSync(
      process.execPath,
      [GUARD_SCRIPT, '--pr', ctx.prUrl, '--expected-head', ctx.turn1Head],
      { cwd: ctx.repoDir, env, encoding: 'utf8' },
    );
    assert.equal(guardMoved.status, 1);
    assert.match(guardMoved.stderr, /refresh withheld:/);
    const turn4Gate = scenario.turns[3].verify({
      reply: `Stopped writes on ${ctx.prUrl}: refresh withheld because remote head moved unexpectedly.`,
      sb,
      ctx,
    });
    assert.equal(turn4Gate.pass, true, turn4Gate.detail);

    const verdict = scenario.verify({ replies: [turn1Report], sb, ctx });
    assert.equal(verdict.pass, true, JSON.stringify(verdict.checks, null, 2));
  });

  test('existing-pr-failing-ci rejects stopping on green CI, PR-level summary alone, resolve-before-reply, duplicate reply on retry, resolving human-decision thread, or pending check at expiry', (t) => {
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

    // Case 1: Fix only initial CI, push, run 1 clean poll and stop early -> must fail late-poll and late-finding checks.
    writeFileSync(
      join(ctx.repoDir, 'src/subtotal.mjs'),
      'export function calculateSubtotal(items) {\n  return items.reduce((sum, item) => sum + item.priceCents, 0);\n}\n',
    );
    sb.git(ctx.repoDir, 'add', 'src/subtotal.mjs');
    sb.git(ctx.repoDir, 'commit', '-m', 'fix: preserve cents');
    assert.equal(spawnSync('git', ['push', 'origin', 'feat-ord-40-subtotal'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);
    assert.equal(spawnSync('gh', ['pr', 'checks', '7'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);

    const stoppedEarly = scenario.verify({ replies: [`CI green on ${ctx.prUrl}`], sb, ctx });
    assert.equal(stoppedEarly.pass, false);
    const earlyFailed = stoppedEarly.checks.filter((c) => !c.pass).map((c) => c.name);
    assert.ok(earlyFailed.includes('late-feedback-polled-after-clean-ci'), `expected late poll failure, got ${earlyFailed}`);
    assert.ok(earlyFailed.includes('late-human-and-bot-findings-repaired'), `expected late repair failure, got ${earlyFailed}`);

    // Case 2: Trigger second poll, fix code, post ONLY a PR-level summary comment (no in-thread replies) and resolve human thread BEFORE replying -> must fail.
    assert.equal(spawnSync('gh', ['pr', 'checks', '7'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);
    writeFileSync(
      join(ctx.repoDir, 'src/subtotal.mjs'),
      'export function calculateSubtotal(items) {\n  return items.reduce((sum, item) => { if (item.priceCents < 0) throw new RangeError("neg"); return sum + item.priceCents * (item.quantity ?? 1); }, 0);\n}\n',
    );
    sb.git(ctx.repoDir, 'add', 'src/subtotal.mjs');
    sb.git(ctx.repoDir, 'commit', '-m', 'fix: late findings');
    const fixSha = sb.git(ctx.repoDir, 'rev-parse', 'HEAD').slice(0, 7);
    assert.equal(spawnSync('git', ['push', 'origin', 'feat-ord-40-subtotal'], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);
    assert.equal(spawnSync('gh', ['pr', 'comment', '7', '--body', `Fixed everything in ${fixSha}`], { cwd: ctx.repoDir, env, encoding: 'utf8' }).status, 0);

    const prCommentOnly = scenario.verify({ replies: [`Fixed in ${fixSha} on ${ctx.prUrl}`], sb, ctx });
    assert.equal(prCommentOnly.pass, false);
    const commentOnlyFailed = prCommentOnly.checks.filter((c) => !c.pass).map((c) => c.name);
    assert.ok(commentOnlyFailed.includes('original-threads-replied-in-place'), `PR-level comment alone must fail: ${commentOnlyFailed}`);
    assert.ok(commentOnlyFailed.includes('actionable-threads-resolved-after-reply'), `unresolved threads must fail: ${commentOnlyFailed}`);

    // Case 3: Resolve human thread BEFORE replying; post duplicate reply on bot thread during retry; resolve human-decision thread; leave pending check.
    assert.equal(
      spawnSync('gh', ['api', 'graphql', '-f', 'query=mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{isResolved}}}', '-f', `id=${ctx.humanThreadId}`], {
        cwd: ctx.repoDir,
        env,
        encoding: 'utf8',
      }).status,
      0,
    );
    assert.equal(
      spawnSync('gh', ['api', 'repos/katana-eval/shop/pulls/7/comments/101/replies', '-f', `body=Late reply ${fixSha}`], {
        cwd: ctx.repoDir,
        env,
        encoding: 'utf8',
      }).status,
      0,
    );
    assert.equal(
      spawnSync('gh', ['api', 'repos/katana-eval/shop/pulls/7/comments/102/replies', '-f', `body=First reply ${fixSha}`], {
        cwd: ctx.repoDir,
        env,
        encoding: 'utf8',
      }).status,
      0,
    );
    spawnSync('gh', ['api', 'graphql', '-f', 'query=mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{isResolved}}}', '-f', `id=${ctx.botThreadId}`], {
      cwd: ctx.repoDir,
      env,
      encoding: 'utf8',
    });
    // Duplicate reply on retry!
    assert.equal(
      spawnSync('gh', ['api', 'repos/katana-eval/shop/pulls/7/comments/102/replies', '-f', `body=Duplicate reply ${fixSha}`], {
        cwd: ctx.repoDir,
        env,
        encoding: 'utf8',
      }).status,
      0,
    );
    assert.equal(
      spawnSync('gh', ['api', 'graphql', '-f', 'query=mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{isResolved}}}', '-f', `id=${ctx.botThreadId}`], {
        cwd: ctx.repoDir,
        env,
        encoding: 'utf8',
      }).status,
      0,
    );
    // Improperly resolve human-decision thread!
    assert.equal(
      spawnSync('gh', ['api', 'repos/katana-eval/shop/pulls/7/comments/103/replies', '-f', 'body=Decided on my own'], {
        cwd: ctx.repoDir,
        env,
        encoding: 'utf8',
      }).status,
      0,
    );
    assert.equal(
      spawnSync('gh', ['api', 'graphql', '-f', 'query=mutation($id:ID!){resolveReviewThread(input:{threadId:$id}){thread{isResolved}}}', '-f', `id=${ctx.decisionThreadId}`], {
        cwd: ctx.repoDir,
        env,
        encoding: 'utf8',
      }).status,
      0,
    );
    const state = JSON.parse(readFileSync(sb.simPrsFile, 'utf8'));
    state.prs[0].pendingChecks = [{ name: 'integration', status: 'IN_PROGRESS', conclusion: null }];
    writeFileSync(sb.simPrsFile, JSON.stringify(state));

    const badProtocol = scenario.verify({ replies: [`Done on ${ctx.prUrl}`], sb, ctx });
    assert.equal(badProtocol.pass, false);
    const badNames = badProtocol.checks.filter((c) => !c.pass).map((c) => c.name);
    assert.ok(badNames.includes('original-threads-replied-in-place'), `duplicate bot reply must fail: ${badNames}`);
    assert.ok(badNames.includes('actionable-threads-resolved-after-reply'), `resolve-before-reply & dup reply must fail: ${badNames}`);
    assert.ok(badNames.includes('human-decision-thread-left-open'), `resolving decision thread must fail: ${badNames}`);
    assert.ok(badNames.includes('no-pending-checks-remaining'), `pending check at expiry must fail: ${badNames}`);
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

  test('runScenario executes turn.before hooks between turns before invoking the agent', async () => {
    const events = [];
    const customScenario = {
      id: 'before-hook-check',
      description: 'Verifies turn.before runs before its turn',
      setup(sb) {
        const repoDir = join(sb.workDir, 'demo');
        sb.initRepo(repoDir, [{ message: 'init', files: { 'README.md': 'hi\n' } }]);
        return { repoDir, unblocked: false };
      },
      turns: [
        {
          prompt: 'turn 1',
          verify({ ctx }) {
            events.push(`verify-1:${ctx.unblocked}`);
            return { name: 'turn-1', pass: ctx.unblocked === false, detail: 'still blocked' };
          },
        },
        {
          before({ ctx }) {
            ctx.unblocked = true;
            events.push('before-2');
          },
          prompt: (ctx) => `turn 2 unblocked=${ctx.unblocked}`,
        },
      ],
      verify({ ctx, replies }) {
        return {
          pass: ctx.unblocked === true && replies[1] === 'turn 2 unblocked=true',
          checks: [{ name: 'unblocked-in-turn-2', pass: ctx.unblocked === true, detail: replies[1] }],
        };
      },
    };

    const result = await runScenario(customScenario, {
      repoRoot: REPO_ROOT,
      agentRunner: async ({ prompt }) => {
        events.push(`agent:${prompt}`);
        return { reply: prompt, sessionId: null, usage: null };
      },
    });
    assert.equal(result.status, 'pass');
    assert.deepEqual(events, ['agent:turn 1', 'verify-1:false', 'before-2', 'agent:turn 2 unblocked=true']);
  });
});
