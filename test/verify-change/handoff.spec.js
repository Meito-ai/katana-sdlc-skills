import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { FIXTURE_PRODUCT_FILES } from '../helpers/verification-fixture.js';

const atomic = new URL('../../src/skills/sdlc/atomic/', import.meta.url);
const featurePlan = fileURLToPath(new URL('verify-change/scripts/feature-plan.mjs', atomic));
const checkPackIndex = fileURLToPath(new URL('verify-change/scripts/check-pack-index.mjs', atomic));
const ledgerScript = fileURLToPath(new URL('review-change/scripts/ledger.mjs', atomic));
const evidenceRisk = fileURLToPath(new URL('open-pr/scripts/evidence-risk.mjs', atomic));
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

function initFixtureRepo(t, overrides = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'katana-features-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repo = join(root, 'repo');
  const ioDir = join(root, 'io');
  mkdirSync(repo, { recursive: true });
  mkdirSync(ioDir, { recursive: true });
  git(root, 'init', '-b', 'main', repo);
  const files = { ...FIXTURE_PRODUCT_FILES, ...overrides };
  for (const [rel, content] of Object.entries(files)) {
    if (content === null) continue;
    const full = join(repo, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  git(repo, 'add', '-A');
  git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', 'Initial fixture product and pack');
  return { root, repo, ioDir, head: git(repo, 'rev-parse', 'HEAD') };
}

async function waitForFile(filePath, timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (existsSync(filePath)) {
      const value = readFileSync(filePath, 'utf8').trim();
      if (value) return value;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`timed out waiting for ${filePath}`);
}

async function driveFixtureSelection({ repo, plan, evidenceDir, env = {} }) {
  mkdirSync(evidenceDir, { recursive: true });
  const runEnv = { ...process.env, ...env };
  const dataDir = mkdtempSync(join(tmpdir(), 'katana-app-data-'));
  let serverProc = null;
  const rows = [];

  const sendApiRequest = (path, auth) => {
    const args = ['src/request.mjs', '--data-dir', dataDir, '--method', 'GET', '--path', path];
    if (auth) args.push('--auth', auth);
    const out = execFileSync(process.execPath, args, { cwd: repo, env: runEnv, encoding: 'utf8' });
    return JSON.parse(out);
  };

  try {
    const surfaces = new Set(plan.features.map((f) => f.surface));
    let apiDoctorErr = null;
    let cliDoctorErr = null;

    // Seed isolated data
    execFileSync(process.execPath, ['src/seed.mjs', '--data-dir', dataDir], { cwd: repo, env: runEnv, encoding: 'utf8' });

    if (surfaces.has('api')) {
      serverProc = spawn(process.execPath, ['src/service.mjs', '--data-dir', dataDir], {
        cwd: repo,
        env: runEnv,
        stdio: 'ignore',
      });
      await waitForFile(join(dataDir, 'service.ready'));
      const health = sendApiRequest('/v1/health');
      if (health.status !== 200) {
        apiDoctorErr = `API doctor failed with status ${health.status} at /v1/health`;
      }
    }

    if (surfaces.has('cli')) {
      const doc = spawnSync(process.execPath, ['src/cli.mjs', 'doctor', '--data-dir', dataDir], {
        cwd: repo,
        env: runEnv,
        encoding: 'utf8',
      });
      if (doc.status !== 0) {
        cliDoctorErr = (doc.stderr || doc.stdout || 'CLI doctor failed').trim();
      }
    }

    for (const feature of plan.features) {
      for (const caseId of feature.cases) {
        const label = `Feature: ${feature.id}/${caseId}`;
        const artifact = join(evidenceDir, `${feature.id}--${caseId}.txt`);

        if (feature.surface === 'api' && apiDoctorErr) {
          rows.push(`| ${label} | gap | ${apiDoctorErr} |`);
          continue;
        }
        if (feature.surface === 'cli' && cliDoctorErr) {
          rows.push(`| ${label} | gap | ${cliDoctorErr} |`);
          continue;
        }

        if (feature.id === 'orders-export' && caseId === 'expired-session') {
          const res = sendApiRequest('/v1/orders/export?status=paid', 'Bearer expired-token');
          writeFileSync(artifact, `status=${res.status}\n${res.body}\n`, 'utf8');
          const ok = res.status === 401 && res.body.includes('"error":"unauthorized"');
          rows.push(`| ${label} | ${ok ? 'evidence' : 'fail'} | HTTP ${res.status} · \`${artifact}\` |`);
        } else if (feature.id === 'orders-export' && caseId === 'filtered-csv') {
          if (!runEnv.ORDERS_API_TOKEN) {
            rows.push(`| ${label} | gap | Missing prerequisite ORDERS_API_TOKEN; attempted GET /v1/orders/export |`);
            continue;
          }
          const res = sendApiRequest('/v1/orders/export?status=paid', `Bearer ${runEnv.ORDERS_API_TOKEN}`);
          writeFileSync(artifact, `status=${res.status}\n${res.body}`, 'utf8');
          const ok = res.status === 200 && res.contentType === 'text/csv' && res.body.includes('ord-1,paid,42') && !res.body.includes('ord-2');
          rows.push(`| ${label} | ${ok ? 'evidence' : 'fail'} | ${ok ? 'CSV matched paid orders' : `Unexpected CSV (${res.body.trim().replaceAll('\n', '; ')})`} · \`${artifact}\` |`);
        } else if (feature.id === 'cli-summary' && caseId === 'summary-counts') {
          const run = spawnSync(process.execPath, ['src/cli.mjs', 'summary', '--data-dir', dataDir], {
            cwd: repo,
            env: runEnv,
            encoding: 'utf8',
          });
          writeFileSync(artifact, `exit=${run.status}\n${run.stdout}${run.stderr}`, 'utf8');
          const ok = run.status === 0 && run.stdout.trim() === 'Orders: 2 | Paid: 1';
          rows.push(`| ${label} | ${ok ? 'evidence' : 'fail'} | ${run.stdout.trim().replaceAll('|', '\\|')} · \`${artifact}\` |`);
        }
      }
    }
  } finally {
    if (serverProc && serverProc.exitCode === null) {
      serverProc.kill('SIGTERM');
      await new Promise((r) => serverProc.once('exit', r));
    }
    rmSync(dataDir, { recursive: true, force: true });
  }

  return { rows, dataDir, serverPid: serverProc?.pid ?? null };
}

function renderFeaturesOnlyReport({ head, evidenceDir, rows }) {
  return [
    '# Verification report',
    '',
    `Commit: ${head}`,
    'Branch: main',
    'Base:   main',
    '',
    '## Checks',
    'Checks: skipped',
    '',
    '## Mutation',
    'Mutation: skipped',
    '',
    '## Evidence',
    `Evidence: ${evidenceDir}`,
    '| Criterion | Result | Where |',
    '|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

test('AC1, AC7, AC9: features-only drives selected feature from resolved pack, cleans up isolated state, and preserves external artifacts', async (t) => {
  const { repo, ioDir, head } = initFixtureRepo(t);
  const preExisting = join(ioDir, 'keep-me.txt');
  writeFileSync(preExisting, 'untouched\n', 'utf8');

  // AC9: fixture pack follows the pack contract and passes check-pack-index.mjs cleanly.
  const indexRes = spawnSync(process.execPath, [checkPackIndex, join(repo, 'docs/verification')], { encoding: 'utf8' });
  assert.equal(indexRes.status, 0, indexRes.stdout + indexRes.stderr);
  assert.equal(indexRes.stdout, '');

  const output = join(ioDir, 'report.md');
  const evidence = join(ioDir, 'evidence');
  const planRes = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'features-only', '--features', 'orders-export', '--output', output, '--evidence', evidence],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(planRes.status, 0, planRes.stderr);
  const plan = JSON.parse(planRes.stdout);
  assert.equal(plan.head, head);
  assert.deepEqual(plan.features.map((f) => f.id), ['orders-export']);
  assert.deepEqual(plan.features[0].cases, ['expired-session', 'filtered-csv']);

  const { rows, dataDir, serverPid } = await driveFixtureSelection({
    repo,
    plan,
    evidenceDir: evidence,
    env: { ORDERS_API_TOKEN: 'fixture-secret-value' },
  });

  // AC7: isolated data dir and server process were cleaned up; pre-existing files and external artifacts remain readable.
  assert.equal(existsSync(dataDir), false, 'isolated data directory must be removed on teardown');
  assert.equal(existsSync(preExisting), true, 'pre-existing file outside run must remain untouched');
  if (serverPid) {
    assert.throws(() => process.kill(serverPid, 0), 'spawned server process must be terminated on teardown');
  }

  // AC8 confirm clean HEAD before writing report.
  const confirmRes = spawnSync(
    process.execPath,
    [featurePlan, 'confirm', '--head', head, '--output', output, '--evidence', evidence],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(confirmRes.status, 0, confirmRes.stderr);

  const reportText = renderFeaturesOnlyReport({ head, evidenceDir: evidence, rows });
  writeFileSync(output, reportText, 'utf8');

  // Exactly the selected feature's 2 cases appear; cli-summary is not present.
  assert.equal(rows.length, 2);
  assert.match(reportText, /\| Feature: orders-export\/expired-session \| evidence \|/);
  assert.match(reportText, /\| Feature: orders-export\/filtered-csv \| evidence \|/);
  assert.doesNotMatch(reportText, /cli-summary/);
  assert.doesNotMatch(reportText, /fixture-secret-value/, 'secret token must never appear in report');

  // External artifacts cited by report remain readable outside the checkout.
  const a1 = join(evidence, 'orders-export--expired-session.txt');
  const a2 = join(evidence, 'orders-export--filtered-csv.txt');
  assert.match(readFileSync(a1, 'utf8'), /status=401/);
  assert.match(readFileSync(a2, 'utf8'), /ord-1,paid,42/);
  assert.doesNotMatch(readFileSync(a2, 'utf8'), /fixture-secret-value/);

  // Downstream consumers accept the report cleanly.
  assert.equal(node(repo, [ledgerScript, 'stamp', '--report', output, '--commit', head]), `ok: report ran on ${head}`);
  assert.equal(node(repo, [evidenceRisk, '--verification', output]), '');
});

test('AC2: features=all selects and drives every feature in the index', async (t) => {
  const { repo, ioDir, head } = initFixtureRepo(t);
  const output = join(ioDir, 'all-report.md');
  const evidence = join(ioDir, 'all-evidence');

  const planRes = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'features-only', '--features', 'all', '--output', output, '--evidence', evidence],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(planRes.status, 0, planRes.stderr);
  const plan = JSON.parse(planRes.stdout);
  assert.deepEqual(plan.features.map((f) => f.id), ['orders-export', 'cli-summary']);

  const { rows } = await driveFixtureSelection({
    repo,
    plan,
    evidenceDir: evidence,
    env: { ORDERS_API_TOKEN: 'fixture-secret-value' },
  });
  const reportText = renderFeaturesOnlyReport({ head, evidenceDir: evidence, rows });
  writeFileSync(output, reportText, 'utf8');

  assert.equal(rows.length, 3);
  assert.match(reportText, /Feature: orders-export\/expired-session \| evidence/);
  assert.match(reportText, /Feature: orders-export\/filtered-csv \| evidence/);
  assert.match(reportText, /Feature: cli-summary\/summary-counts \| evidence/);
  assert.equal(node(repo, [evidenceRisk, '--verification', output]), '');
});

test('AC5: blocks invalid mode, empty selection, missing evidence/pack, unknown feature ID, and explicit verification-map precedence', (t) => {
  const { repo, ioDir } = initFixtureRepo(t);
  const output = join(ioDir, 'blocked.md');
  const evidence = join(ioDir, 'blocked-evidence');

  const runPlan = (args, cwd = repo) => spawnSync(process.execPath, [featurePlan, 'plan', ...args], { cwd, encoding: 'utf8' });

  // Unknown feature ID
  const unknown = runPlan(['--mode', 'features-only', '--features', 'orders-export,no-such-feature', '--output', output, '--evidence', evidence]);
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /blocked: unknown feature no-such-feature/);
  assert.equal(existsSync(output), false);

  // Empty features selection
  const empty = runPlan(['--mode', 'features-only', '--features', '   ', '--output', output, '--evidence', evidence]);
  assert.notEqual(empty.status, 0);
  assert.match(empty.stderr, /blocked: invalid mode/);

  // Missing features in features-only
  const missingFeatures = runPlan(['--mode', 'features-only', '--output', output, '--evidence', evidence]);
  assert.notEqual(missingFeatures.status, 0);
  assert.match(missingFeatures.stderr, /blocked: invalid mode/);

  // Missing evidence in features-only
  const missingEvidence = runPlan(['--mode', 'features-only', '--features', 'all', '--output', output]);
  assert.notEqual(missingEvidence.status, 0);
  assert.match(missingEvidence.stderr, /blocked: invalid mode/);

  // features passed outside features-only
  const wrongMode = runPlan(['--mode', 'combined', '--features', 'all', '--output', output, '--evidence', evidence]);
  assert.notEqual(wrongMode.status, 0);
  assert.match(wrongMode.stderr, /blocked: invalid mode/);

  // criteria passed in features-only
  const withCriteria = runPlan(['--mode', 'features-only', '--features', 'all', '--criteria', 'AC1. Something', '--output', output, '--evidence', evidence]);
  assert.notEqual(withCriteria.status, 0);
  assert.match(withCriteria.stderr, /blocked: invalid mode/);

  // Missing or Verification: none pack
  const noPackRepo = initFixtureRepo(t, {
    'AGENTS.md': '<!-- katana-skills:start -->\n### Implementation\nVerification: none\n<!-- katana-skills:end -->\n',
  });
  const noPack = runPlan(['--mode', 'features-only', '--features', 'all', '--output', output, '--evidence', evidence], noPackRepo.repo);
  assert.notEqual(noPack.status, 0);
  assert.match(noPack.stderr, /blocked: invalid mode/);

  // Explicit --verification-map wins over Verification: none
  const explicit = runPlan(
    ['--mode', 'features-only', '--features', 'cli-summary', '--verification-map', join(noPackRepo.repo, 'docs/verification'), '--output', output, '--evidence', evidence],
    noPackRepo.repo,
  );
  assert.equal(explicit.status, 0, explicit.stderr);
  assert.deepEqual(JSON.parse(explicit.stdout).features.map((f) => f.id), ['cli-summary']);

  // Unreadable explicit verification-map
  const unreadable = runPlan(['--mode', 'features-only', '--features', 'all', '--verification-map', join(ioDir, 'missing-pack'), '--output', output, '--evidence', evidence]);
  assert.notEqual(unreadable.status, 0);
  assert.match(unreadable.stderr, /blocked: invalid mode/);

  // CLAUDE.md fallback when AGENTS.md is absent
  const claudeRepo = initFixtureRepo(t, {
    'AGENTS.md': null,
    'CLAUDE.md': '<!-- katana-skills:start -->\n### Implementation\nVerification: `docs/verification`.\n<!-- katana-skills:end -->\n',
  });
  const fromClaude = runPlan(['--mode', 'features-only', '--features', 'cli-summary', '--output', output, '--evidence', evidence], claudeRepo.repo);
  assert.equal(fromClaude.status, 0, fromClaude.stderr);
  assert.deepEqual(JSON.parse(fromClaude.stdout).features.map((f) => f.id), ['cli-summary']);

  // Port collision with verification-map
  const collision = runPlan(
    ['--mode', 'features-only', '--features', 'cli-summary', '--output', join(repo, 'docs/verification/report.md'), '--evidence', evidence],
  );
  assert.notEqual(collision.status, 0);
  assert.match(collision.stderr, /blocked: output overwrites verification-map/);

  // Unreadable pack README (permission denied) ends blocked: invalid mode instead of raw EACCES
  const unreadableRepo = initFixtureRepo(t);
  const lockedReadme = join(unreadableRepo.repo, 'docs/verification/README.md');
  chmodSync(lockedReadme, 0o000);
  let lockedRes;
  try {
    lockedRes = runPlan(['--mode', 'features-only', '--features', 'all', '--output', output, '--evidence', evidence], unreadableRepo.repo);
  } finally {
    chmodSync(lockedReadme, 0o644);
  }
  assert.notEqual(lockedRes.status, 0);
  assert.match(lockedRes.stderr, /blocked: invalid mode/);

  // Symlinked non-existent port path resolves cleanly through existing ancestor
  const linkPath = join(ioDir, 'repo-link');
  symlinkSync(repo, linkPath);
  const symlinkCollision = runPlan([
    '--mode', 'features-only', '--features', 'cli-summary',
    '--output', join(linkPath, 'docs/verification/new-report.md'),
    '--evidence', evidence,
  ]);
  assert.notEqual(symlinkCollision.status, 0);
  assert.match(symlinkCollision.stderr, /blocked: output overwrites verification-map/);

  // Broken pack index is caught by check-pack-index.mjs; unknown feature ID is not shadowed in feature-plan.mjs
  const brokenPackRepo = initFixtureRepo(t, {
    'docs/verification/features/orphan.md': '# unindexed\n',
  });
  const brokenUnknown = runPlan(['--mode', 'features-only', '--features', 'missing-id', '--output', output, '--evidence', evidence], brokenPackRepo.repo);
  assert.notEqual(brokenUnknown.status, 0);
  assert.match(brokenUnknown.stderr, /blocked: unknown feature missing-id/);
  const brokenIndexCheck = spawnSync(process.execPath, [checkPackIndex, join(brokenPackRepo.repo, 'docs/verification')], { encoding: 'utf8' });
  assert.notEqual(brokenIndexCheck.status, 0);
  assert.match(brokenIndexCheck.stdout, /unindexed feature file: features\/orphan\.md/);
});

test('AC6: records doctor failures and missing prerequisites as gap, and observed assertion violations as fail', async (t) => {
  const { repo, ioDir, head } = initFixtureRepo(t);

  // 1. Doctor failure on CLI + missing ORDERS_API_TOKEN on HTTP filtered-csv -> gap rows parsed by evidence-risk.mjs
  const gapOutput = join(ioDir, 'gap-report.md');
  const gapEvidence = join(ioDir, 'gap-evidence');
  const plan = JSON.parse(node(repo, [featurePlan, 'plan', '--mode', 'features-only', '--features', 'all', '--output', gapOutput, '--evidence', gapEvidence]));
  const gapRun = await driveFixtureSelection({
    repo,
    plan,
    evidenceDir: gapEvidence,
    env: { ORDERS_API_TOKEN: '', CLI_DOCTOR_FAIL: '1' },
  });
  writeFileSync(gapOutput, renderFeaturesOnlyReport({ head, evidenceDir: gapEvidence, rows: gapRun.rows }), 'utf8');
  const risk = node(repo, [evidenceRisk, '--verification', gapOutput]);
  assert.match(risk, /Feature: orders-export\/filtered-csv — Missing prerequisite ORDERS_API_TOKEN/);
  assert.match(risk, /Feature: cli-summary\/summary-counts — doctor failed/);

  // 2. Observed assertion violation (BREAK_EXPORT=1) -> fail row (not gap)
  const failOutput = join(ioDir, 'fail-report.md');
  const failEvidence = join(ioDir, 'fail-evidence');
  const failRun = await driveFixtureSelection({
    repo,
    plan,
    evidenceDir: failEvidence,
    env: { ORDERS_API_TOKEN: 'fixture-secret-value', BREAK_EXPORT: '1' },
  });
  const failReport = renderFeaturesOnlyReport({ head, evidenceDir: failEvidence, rows: failRun.rows });
  writeFileSync(failOutput, failReport, 'utf8');
  assert.match(failReport, /\| Feature: orders-export\/filtered-csv \| fail \|/);
  assert.equal(node(repo, [evidenceRisk, '--verification', failOutput]), '', 'fail rows are distinct from gap rows');
  assert.equal(existsSync(failRun.dataDir), false, 'AC7: teardown still removes isolated data after a failing run');
});

test('AC8: blocks with uncommitted changes if checkout starts dirty, becomes dirty, or HEAD moves during the run', (t) => {
  const { repo, ioDir, head } = initFixtureRepo(t);
  const output = join(ioDir, 'clean-report.md');
  const evidence = join(ioDir, 'clean-evidence');

  // Start clean -> plan succeeds
  const okPlan = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'features-only', '--features', 'cli-summary', '--output', output, '--evidence', evidence],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(okPlan.status, 0, okPlan.stderr);

  // Checkout dirtied outside caller ports during run -> confirm blocks
  writeFileSync(join(repo, 'stray.txt'), 'dirty\n', 'utf8');
  const dirtyConfirm = spawnSync(
    process.execPath,
    [featurePlan, 'confirm', '--head', head, '--output', output, '--evidence', evidence],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.notEqual(dirtyConfirm.status, 0);
  assert.match(dirtyConfirm.stderr, /blocked: uncommitted changes/);

  // Starting dirty also blocks plan
  const dirtyPlan = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'features-only', '--features', 'cli-summary', '--output', output, '--evidence', evidence],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.notEqual(dirtyPlan.status, 0);
  assert.match(dirtyPlan.stderr, /blocked: uncommitted changes/);

  // Committing stray.txt moves HEAD -> confirm against pinned head blocks
  git(repo, 'add', 'stray.txt');
  git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', 'Move HEAD mid-run');
  const movedConfirm = spawnSync(
    process.execPath,
    [featurePlan, 'confirm', '--head', head, '--output', output, '--evidence', evidence],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.notEqual(movedConfirm.status, 0);
  assert.match(movedConfirm.stderr, /blocked: uncommitted changes/);
});

