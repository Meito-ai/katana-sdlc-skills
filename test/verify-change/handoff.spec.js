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

function commitFiles(repo, files, message) {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(repo, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
  }
  git(repo, 'add', '-A');
  git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', message);
  return git(repo, 'rev-parse', 'HEAD');
}

test('MEI-291 AC1, AC2, AC3: issue verification resolves pack, selects affected journeys with reasons and base SHA, and builds traceable rows', async (t) => {
  const { repo, ioDir, head: baseSha } = initFixtureRepo(t);
  git(repo, 'checkout', '-b', 'feat-shared-seed');
  // Touch shared dependency `src/seed.mjs` (affects both orders-export and cli-summary)
  const updatedSeed = FIXTURE_PRODUCT_FILES['src/seed.mjs'].replace('seeded 2 orders', 'seeded 2 fixture orders');
  const headSha = commitFiles(repo, { 'src/seed.mjs': updatedSeed }, 'chore: tweak shared seed log');

  const output = join(ioDir, 'issue-verification.md');
  const evidence = join(ioDir, 'issue-evidence');
  const planRes = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'e2e-only', '--base', 'main', '--output', output, '--evidence', evidence],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(planRes.status, 0, planRes.stderr);
  const plan = JSON.parse(planRes.stdout);

  assert.equal(plan.mode, 'e2e-only');
  assert.equal(plan.head, headSha);
  assert.equal(plan.baseSha, baseSha);
  assert.equal(plan.pack.status, 'ready');
  assert.deepEqual(plan.changedFiles, ['src/seed.mjs']);

  // Both features depend on src/seed.mjs so both are selected with explicit reasons.
  assert.deepEqual(plan.affected.map((f) => f.id), ['orders-export', 'cli-summary']);
  for (const affected of plan.affected) {
    assert.ok(
      affected.reasons.some((r) => /shared dependency.*src\/seed\.mjs|source path.*src\/seed\.mjs/i.test(r)),
      `expected reason naming src/seed.mjs for ${affected.id}, got: ${JSON.stringify(affected.reasons)}`,
    );
  }

  // Exercise the selected cases against the real fixture product and verify report traceability + downstream parsers.
  const { rows } = await driveFixtureSelection({
    repo,
    plan: { features: plan.features },
    evidenceDir: evidence,
    env: { ORDERS_API_TOKEN: 'fixture-secret-value' },
  });
  const expiredArtifact = join(evidence, 'orders-export--expired-session.txt');
  const summaryArtifact = join(evidence, 'cli-summary--summary-counts.txt');
  assert.equal(rows.length, 3);

  const issueReport = [
    '# Verification report',
    '',
    `Commit: ${headSha}`,
    'Branch: feat-shared-seed',
    'Base:   main',
    '',
    '## Checks',
    'Checks: skipped',
    '',
    '## Mutation',
    'Mutation: skipped',
    '',
    '## Evidence',
    `Evidence: ${evidence}`,
    `Verification pack: ${plan.pack.path}`,
    `Base SHA: ${plan.baseSha}`,
    '| Criterion | Result | Where |',
    '|---|---|---|',
    `| AC1 (R10) | evidence | orders-export/expired-session · HTTP 401 · \`${expiredArtifact}\` · commit ${headSha} |`,
    `| Feature: cli-summary/summary-counts | evidence | ${plan.affected[1].reasons[0]} · Orders: 2 \\| Paid: 1 · \`${summaryArtifact}\` · commit ${headSha} |`,
    '',
  ].join('\n');
  writeFileSync(output, issueReport, 'utf8');

  assert.equal(node(repo, [ledgerScript, 'stamp', '--report', output, '--commit', headSha]), `ok: report ran on ${headSha}`);
  assert.equal(node(repo, [evidenceRisk, '--verification', output]), '');
});

test('MEI-291 AC5, AC6: missing or disabled pack leaves issue mode unchanged; unreadable configured pack reports gap without blocking', (t) => {
  // 1. Missing pack (no Verification: line)
  const missingRepo = initFixtureRepo(t, {
    'AGENTS.md': '<!-- katana-skills:start -->\n### Implementation\nChecks: `node --check src/service.mjs`\n<!-- katana-skills:end -->\n',
  });
  const out1 = join(missingRepo.ioDir, 'missing.md');
  const ev1 = join(missingRepo.ioDir, 'missing-ev');
  const missingPlanRes = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'e2e-only', '--output', out1, '--evidence', ev1],
    { cwd: missingRepo.repo, encoding: 'utf8' },
  );
  assert.equal(missingPlanRes.status, 0, missingPlanRes.stderr);
  const missingPlan = JSON.parse(missingPlanRes.stdout);
  assert.equal(missingPlan.pack.status, 'none');
  assert.deepEqual(missingPlan.features, []);
  assert.deepEqual(missingPlan.affected, []);

  // 2. Disabled pack (Verification: none)
  const disabledRepo = initFixtureRepo(t, {
    'AGENTS.md': '<!-- katana-skills:start -->\n### Implementation\nChecks: `node --check src/service.mjs`\nVerification: none\n<!-- katana-skills:end -->\n',
  });
  const out2 = join(disabledRepo.ioDir, 'disabled.md');
  const ev2 = join(disabledRepo.ioDir, 'disabled-ev');
  const disabledPlanRes = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'combined', '--output', out2, '--evidence', ev2],
    { cwd: disabledRepo.repo, encoding: 'utf8' },
  );
  assert.equal(disabledPlanRes.status, 0, disabledPlanRes.stderr);
  const disabledPlan = JSON.parse(disabledPlanRes.stdout);
  assert.equal(disabledPlan.pack.status, 'none');
  assert.deepEqual(disabledPlan.affected, []);

  // 3. Unreadable configured pack (missing directory) -> status unreadable (does NOT block in issue mode)
  const unreadableRepo = initFixtureRepo(t, {
    'AGENTS.md': '<!-- katana-skills:start -->\n### Implementation\nVerification: docs/missing-pack\n<!-- katana-skills:end -->\n',
  });
  const out3 = join(unreadableRepo.ioDir, 'unreadable.md');
  const ev3 = join(unreadableRepo.ioDir, 'unreadable-ev');
  const unreadableRes = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'e2e-only', '--output', out3, '--evidence', ev3],
    { cwd: unreadableRepo.repo, encoding: 'utf8' },
  );
  assert.equal(unreadableRes.status, 0, unreadableRes.stderr);
  const unreadablePlan = JSON.parse(unreadableRes.stdout);
  assert.equal(unreadablePlan.pack.status, 'unreadable');
  assert.ok(unreadablePlan.pack.reason, 'unreadable pack must report a reason for the gap row');

  // 4. Unreadable configured pack with broken index -> also status unreadable with findings
  const brokenIndexRepo = initFixtureRepo(t, {
    'docs/verification/features/orphan.md': '# unindexed\n',
  });
  const out4 = join(brokenIndexRepo.ioDir, 'broken.md');
  const ev4 = join(brokenIndexRepo.ioDir, 'broken-ev');
  const brokenRes = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'e2e-only', '--output', out4, '--evidence', ev4],
    { cwd: brokenIndexRepo.repo, encoding: 'utf8' },
  );
  assert.equal(brokenRes.status, 0, brokenRes.stderr);
  const brokenPlan = JSON.parse(brokenRes.stdout);
  assert.equal(brokenPlan.pack.status, 'unreadable');
  assert.match(brokenPlan.pack.reason, /unindexed feature file/);

  // 5. Permission-denied feature file in configured pack -> status unreadable without crashing
  const lockedFeatureRepo = initFixtureRepo(t);
  const externalPack = join(lockedFeatureRepo.ioDir, 'locked-pack');
  mkdirSync(join(externalPack, 'features'), { recursive: true });
  writeFileSync(join(externalPack, 'README.md'), FIXTURE_PRODUCT_FILES['docs/verification/README.md'], 'utf8');
  const lockedFeature = join(externalPack, 'features/orders-export.md');
  writeFileSync(lockedFeature, FIXTURE_PRODUCT_FILES['docs/verification/features/orders-export.md'], 'utf8');
  writeFileSync(
    join(externalPack, 'features/cli-summary.md'),
    FIXTURE_PRODUCT_FILES['docs/verification/features/cli-summary.md'],
    'utf8',
  );
  chmodSync(lockedFeature, 0o000);
  let lockedFeatureRes;
  try {
    lockedFeatureRes = spawnSync(
      process.execPath,
      [
        featurePlan, 'plan', '--mode', 'e2e-only',
        '--verification-map', externalPack,
        '--output', join(lockedFeatureRepo.ioDir, 'lf.md'),
        '--evidence', join(lockedFeatureRepo.ioDir, 'lf-ev'),
      ],
      { cwd: lockedFeatureRepo.repo, encoding: 'utf8' },
    );
  } finally {
    chmodSync(lockedFeature, 0o644);
  }
  assert.equal(lockedFeatureRes.status, 0, lockedFeatureRes.stderr);
  const lockedFeaturePlan = JSON.parse(lockedFeatureRes.stdout);
  assert.equal(lockedFeaturePlan.pack.status, 'unreadable');
  assert.match(lockedFeaturePlan.pack.reason, /unreadable file/i);
});

test('MEI-291 AC7: invariant-derived property-test-only criterion row cites scripted check and is accepted cleanly by downstream parsers', (t) => {
  const { repo, ioDir, head } = initFixtureRepo(t);
  const reportPath = join(ioDir, 'invariant-report.md');
  const evidenceDir = join(ioDir, 'invariant-evidence');
  mkdirSync(evidenceDir, { recursive: true });
  const artifact = join(evidenceDir, 'AC1.txt');
  writeFileSync(artifact, 'status=401\n', 'utf8');

  // 1. Property-test-only internal invariant recorded as not user-visible citing its scripted property test.
  const propReport = [
    '# Verification report',
    '',
    `Commit: ${head}`,
    'Branch: main',
    'Base:   main',
    '',
    '## Checks',
    '| Command | Exit | Result |',
    '|---|---|---|',
    '| `node --test test/lease.prop.test.js` | 0 | pass |',
    'Checks left changes: none',
    '',
    '## Mutation',
    'Surviving mutants: not recorded',
    '',
    '## Evidence',
    `Evidence: ${evidenceDir}`,
    '| Criterion | Result | Where |',
    '|---|---|---|',
    `| AC1 (R10) | evidence | orders-export/expired-session · HTTP 401 · \`${artifact}\` · commit ${head} |`,
    `| AC2 (R14) | not user-visible | invariant checked by property test \`node --test test/lease.prop.test.js\` (exit 0, pass) · commit ${head} |`,
    '',
  ].join('\n');
  writeFileSync(reportPath, propReport, 'utf8');
  assert.equal(node(repo, [ledgerScript, 'stamp', '--report', reportPath, '--commit', head]), `ok: report ran on ${head}`);
  assert.equal(node(repo, [evidenceRisk, '--verification', reportPath]), '');

  // 2. Bounded model result alone with no property test or runtime check -> recorded as gap (never evidence), surfaced by evidence-risk.mjs.
  const modelOnlyPath = join(ioDir, 'model-only-report.md');
  writeFileSync(
    modelOnlyPath,
    propReport.replace(
      `| AC2 (R14) | not user-visible | invariant checked by property test \`node --test test/lease.prop.test.js\` (exit 0, pass) · commit ${head} |`,
      `| AC2 (R14) | gap | bounded TLA+ model result alone supplies no evidence; no property test or runtime check ran · commit ${head} |`,
    ),
    'utf8',
  );
  const risk = node(repo, [evidenceRisk, '--verification', modelOnlyPath]);
  assert.match(risk, /AC2 \(R14\) — bounded TLA\+ model result alone supplies no evidence/);
});

test('MEI-291 AC8: recheck reruns prior failures, gaps, missing artifacts, stale stamps, and changed cases, while carrying forward unaffected passes', (t) => {
  const { repo, ioDir, head: baseSha } = initFixtureRepo(t);
  git(repo, 'checkout', '-b', 'feat-recheck');

  // Round 0 commit modifies src/service.mjs (orders-export only; cli-summary untouched)
  const round0Sha = commitFiles(
    repo,
    { 'src/service.mjs': FIXTURE_PRODUCT_FILES['src/service.mjs'].replace('data not seeded', 'orders not seeded') },
    'feat: tweak service error message',
  );
  const ev0 = join(ioDir, 'ev0');
  mkdirSync(ev0, { recursive: true });
  const aExpired = join(ev0, 'orders-export--expired-session.txt');
  const aSummary = join(ev0, 'cli-summary--summary-counts.txt');
  const aMissing = join(ev0, 'orders-export--missing.txt');
  writeFileSync(aExpired, 'status=401\n', 'utf8');
  writeFileSync(aSummary, 'Orders: 2 | Paid: 1\n', 'utf8');
  // Deliberately do NOT write aMissing to test missing artifact rerun.

  const prevReport = join(ioDir, 'verification-0.md');
  writeFileSync(
    prevReport,
    [
      '# Verification report',
      '',
      `Commit: ${round0Sha}`,
      'Branch: feat-recheck',
      'Base:   main',
      '',
      '## Checks',
      'Checks: skipped',
      '',
      '## Mutation',
      'Mutation: skipped',
      '',
      '## Evidence',
      `Evidence: ${ev0}`,
      '| Criterion | Result | Where |',
      '|---|---|---|',
      `| AC1 (R10) | evidence | orders-export/expired-session · HTTP 401 · \`${aExpired}\` · commit ${round0Sha} |`,
      `| AC2 (R10) | evidence | orders-export/expired-session · HTTP 401 · \`${aMissing}\` · commit ${round0Sha} |`,
      `| Feature: orders-export/filtered-csv | fail | Unexpected CSV · \`${aExpired}\` · commit ${round0Sha} |`,
      `| Feature: orders-export/extra-gap | gap | Missing ORDERS_API_TOKEN · commit ${round0Sha} |`,
      `| Feature: cli-summary/summary-counts | evidence | source path · Orders: 2 \\| Paid: 1 · \`${aSummary}\` · commit ${round0Sha} |`,
      '',
    ].join('\n'),
    'utf8',
  );

  // Round 1 commit fixes src/service.mjs (orders-export changes; cli-summary stays untouched)
  commitFiles(
    repo,
    { 'src/service.mjs': FIXTURE_PRODUCT_FILES['src/service.mjs'].replace('data not seeded', 'orders store not seeded') },
    'fix: update orders-export service',
  );

  const out1 = join(ioDir, 'verification-1.md');
  const ev1 = join(ioDir, 'ev1');
  const recheckRes = spawnSync(
    process.execPath,
    [
      featurePlan, 'plan', '--mode', 'e2e-only', '--base', 'main',
      '--previous-evidence', prevReport, '--output', out1, '--evidence', ev1,
    ],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(recheckRes.status, 0, recheckRes.stderr);
  const plan = JSON.parse(recheckRes.stdout);
  assert.equal(plan.baseSha, baseSha);
  assert.equal(plan.recheck.canConfirm, true);
  assert.equal(plan.recheck.previousCommit, round0Sha);

  const byCriterion = new Map(plan.recheck.cases.map((c) => [c.criterion, c]));
  // AC1 references orders-export whose src/service.mjs changed -> must rerun
  assert.equal(byCriterion.get('AC1 (R10)').action, 'rerun');
  assert.match(byCriterion.get('AC1 (R10)').reason, /src\/service\.mjs/);
  // AC2's artifact is missing -> must rerun
  assert.equal(byCriterion.get('AC2 (R10)').action, 'rerun');
  assert.match(byCriterion.get('AC2 (R10)').reason, /artifact/i);
  // Prior fail -> must rerun
  assert.equal(byCriterion.get('Feature: orders-export/filtered-csv').action, 'rerun');
  assert.match(byCriterion.get('Feature: orders-export/filtered-csv').reason, /prior failure/i);
  // Prior gap -> must rerun
  assert.equal(byCriterion.get('Feature: orders-export/extra-gap').action, 'rerun');
  assert.match(byCriterion.get('Feature: orders-export/extra-gap').reason, /prior gap/i);
  // cli-summary untouched and artifact readable -> eligible for carry-forward citing original SHA and artifact
  const carried = byCriterion.get('Feature: cli-summary/summary-counts');
  assert.equal(carried.action, 'carry-forward');
  assert.equal(carried.originalCommit, round0Sha);
  assert.equal(carried.artifact, aSummary);

  // Stale / unknown commit stamp in previous-evidence -> cannotConfirm, all cases must rerun
  const staleReport = join(ioDir, 'stale-prev.md');
  writeFileSync(staleReport, readFileSync(prevReport, 'utf8').replaceAll(round0Sha, 'f'.repeat(40)), 'utf8');
  const staleRes = spawnSync(
    process.execPath,
    [
      featurePlan, 'plan', '--mode', 'e2e-only', '--base', 'main',
      '--previous-evidence', staleReport, '--output', out1, '--evidence', ev1,
    ],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(staleRes.status, 0, staleRes.stderr);
  const stalePlan = JSON.parse(staleRes.stdout);
  assert.equal(stalePlan.recheck.canConfirm, false);
  assert.ok(stalePlan.recheck.cases.every((c) => c.action === 'rerun'), 'stale commit stamp must force rerun of all cases');

  // Feature expectation/recipe change (feature file edited) forces rerun of that feature only;
  // pack runbook edit forces rerun of all mapped cases.
  const updatedCliFeature = FIXTURE_PRODUCT_FILES['docs/verification/features/cli-summary.md'].replace(
    'Orders: 2 | Paid: 1',
    'Orders: 2 | Paid: 1 (v2)',
  );
  commitFiles(repo, { 'docs/verification/features/cli-summary.md': updatedCliFeature }, 'docs: update cli-summary expectation');
  const expectationRes = spawnSync(
    process.execPath,
    [
      featurePlan, 'plan', '--mode', 'e2e-only', '--base', 'main',
      '--previous-evidence', prevReport, '--output', out1, '--evidence', ev1,
    ],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(expectationRes.status, 0, expectationRes.stderr);
  const expectationPlan = JSON.parse(expectationRes.stdout);
  const cliRow = expectationPlan.recheck.cases.find((c) => c.criterion === 'Feature: cli-summary/summary-counts');
  assert.equal(cliRow.action, 'rerun');
  assert.match(cliRow.reason, /feature file/i);

  // Backticked repo source path in Where must not spoof a missing evidence artifact
  const spoofReport = join(ioDir, 'spoof-prev.md');
  writeFileSync(
    spoofReport,
    readFileSync(prevReport, 'utf8').replace(
      `source path · Orders: 2 \\| Paid: 1 · \`${aSummary}\``,
      `source path \`src/cli.mjs\` · Orders: 2 \\| Paid: 1 · \`${join(ev0, 'deleted.txt')}\``,
    ),
    'utf8',
  );
  const spoofRes = spawnSync(
    process.execPath,
    [
      featurePlan, 'plan', '--mode', 'e2e-only', '--base', 'main',
      '--previous-evidence', spoofReport, '--output', out1, '--evidence', ev1,
    ],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(spoofRes.status, 0, spoofRes.stderr);
  const spoofPlan = JSON.parse(spoofRes.stdout);
  const spoofCli = spoofPlan.recheck.cases.find((c) => c.criterion === 'Feature: cli-summary/summary-counts');
  assert.equal(spoofCli.action, 'rerun');
  assert.match(spoofCli.reason, /artifact/i);
  // Multi-round carry-forward preserves the original pass's SHA; unknown prior result forces rerun
  const multiRoundReport = join(ioDir, 'multi-round.md');
  const currentHead = git(repo, 'rev-parse', 'HEAD');
  writeFileSync(
    multiRoundReport,
    [
      '# Verification report',
      '',
      `Commit: ${currentHead}`,
      '',
      '## Evidence',
      `Evidence: ${ev0}`,
      '| Criterion | Result | Where |',
      '|---|---|---|',
      `| Feature: cli-summary/summary-counts | evidence | carried forward from ${round0Sha} (unchanged) · \`${aSummary}\` |`,
      `| AC3 | unexpected-status | \`${aSummary}\` |`,
      '',
    ].join('\n'),
    'utf8',
  );
  const multiRes = spawnSync(
    process.execPath,
    [
      featurePlan, 'plan', '--mode', 'e2e-only', '--base', 'main',
      '--previous-evidence', multiRoundReport, '--output', out1, '--evidence', ev1,
    ],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(multiRes.status, 0, multiRes.stderr);
  const multiPlan = JSON.parse(multiRes.stdout);
  const multiCli = multiPlan.recheck.cases.find((c) => c.criterion === 'Feature: cli-summary/summary-counts');
  assert.equal(multiCli.action, 'carry-forward');
  assert.equal(multiCli.originalCommit, round0Sha);
  const unknownStatus = multiPlan.recheck.cases.find((c) => c.criterion === 'AC3');
  assert.equal(unknownStatus.action, 'rerun');
  assert.match(unknownStatus.reason, /unrecognized/i);
});

test('MEI-291 AC2: selects affected journeys independently by entry point, glob source path, or shared dependency', (t) => {
  const { repo, ioDir } = initFixtureRepo(t, {
    'src/shared-auth.mjs': 'export const checkAuth = () => true;\n',
    'src/entry-cli.mjs': 'export const run = () => "ok";\n',
    'src/orders/export.mjs': 'export const fmt = () => "csv";\n',
    'docs/verification/features/orders-export.md': FIXTURE_PRODUCT_FILES['docs/verification/features/orders-export.md']
      .replace(
        '- **Source paths**: `src/service.mjs`, `src/seed.mjs`',
        '- **Source paths**: `src/orders/*.mjs`',
      )
      .replace(
        '- **Shared dependencies**: `src/seed.mjs` (order fixture schema)',
        '- **Shared dependencies**: `src/shared-auth.mjs` (bearer verification)',
      ),
    'docs/verification/features/cli-summary.md': FIXTURE_PRODUCT_FILES['docs/verification/features/cli-summary.md'].replace(
      '- **Entry points**: `node src/cli.mjs summary --data-dir <dir>`',
      '- **Entry points**: `node src/entry-cli.mjs summary --data-dir <dir>`',
    ),
  });
  git(repo, 'checkout', '-b', 'feat-entry-and-dep');
  commitFiles(repo, {
    'src/shared-auth.mjs': 'export const checkAuth = () => false;\n',
    'src/entry-cli.mjs': 'export const run = () => "v2";\n',
    'src/orders/export.mjs': 'export const fmt = () => "csv-v2";\n',
  }, 'feat: touch shared dependency, glob source path, and entry point');

  const out = join(ioDir, 'affected.md');
  const ev = join(ioDir, 'affected-ev');
  const res = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'e2e-only', '--base', 'main', '--output', out, '--evidence', ev],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(res.status, 0, res.stderr);
  const plan = JSON.parse(res.stdout);
  const byId = new Map(plan.affected.map((f) => [f.id, f.reasons]));
  assert.ok(byId.get('orders-export').some((r) => /shared dependency src\/shared-auth\.mjs changed/.test(r)));
  assert.ok(byId.get('orders-export').some((r) => /source path src\/orders\/export\.mjs changed/.test(r)));
  assert.ok(byId.get('cli-summary').some((r) => /entry point src\/entry-cli\.mjs changed/.test(r)));
});

const ORDERS_FEATURE = FIXTURE_PRODUCT_FILES['docs/verification/features/orders-export.md'];
const PACK_README = FIXTURE_PRODUCT_FILES['docs/verification/README.md'];
const SERVICE = FIXTURE_PRODUCT_FILES['src/service.mjs'];

/** Commits `files` on a new `feat-pr` branch and runs `feature-plan.mjs plan` against base `main`. */
function planPr(t, { overrides = {}, files = {}, remove = [], args = [] } = {}) {
  const fixture = initFixtureRepo(t, overrides);
  const { repo, ioDir } = fixture;
  git(repo, 'checkout', '-b', 'feat-pr');
  for (const rel of remove) git(repo, 'rm', '-q', rel);
  const headSha = commitFiles(repo, files, 'pr change');
  const res = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'e2e-only', '--base', 'main',
      '--output', join(ioDir, 'pr.md'), '--evidence', join(ioDir, 'pr-ev'), ...args],
    { cwd: repo, encoding: 'utf8' },
  );
  assert.equal(res.status, 0, res.stderr);
  return { ...fixture, baseSha: fixture.head, headSha, plan: JSON.parse(res.stdout) };
}

const changeKinds = (plan) => plan.mapComparison.changes.map((c) => [c.kind, c.feature ?? null, c.case ?? null]);

test('MEI-292 AC1: pins base and HEAD and reports an altered assertion with both versions', (t) => {
  const { plan, baseSha, headSha } = planPr(t, {
    files: {
      'src/service.mjs': SERVICE.replace("return { status: 401,", "return { status: 200,"),
      'docs/verification/features/orders-export.md': ORDERS_FEATURE.replace('Response status is `401`', 'Response status is `200`'),
    },
  });
  assert.equal(plan.baseSha, baseSha);
  assert.equal(plan.head, headSha);
  assert.equal(plan.baseMap.status, 'ready');
  assert.equal(plan.baseMap.path, 'docs/verification');
  assert.equal(plan.mapComparison.baseline, 'compared');
  assert.deepEqual(changeKinds(plan), [['assertion-changed', 'orders-export', 'expired-session']]);
  const [change] = plan.mapComparison.changes;
  assert.equal(change.requiresAuthorization, true);
  assert.match(change.base.assertions, /status is `401`/);
  assert.match(change.head.assertions, /status is `200`/);
  assert.match(change.head.driving, /Bearer expired-token/);
  const orders = plan.affected.find((f) => f.id === 'orders-export');
  assert.ok(orders.reasons.some((r) => /expectation changed: assertion-changed expired-session/.test(r)), JSON.stringify(orders.reasons));
});

test('MEI-292 AC1, AC3: a deleted case stays selected with its base expectation', (t) => {
  const withoutExpired = ORDERS_FEATURE.replace(/### expired-session\n[\s\S]*?(?=### filtered-csv)/, '');
  const { plan } = planPr(t, { files: { 'docs/verification/features/orders-export.md': withoutExpired } });
  assert.deepEqual(changeKinds(plan), [['case-removed', 'orders-export', 'expired-session']]);
  const [change] = plan.mapComparison.changes;
  assert.equal(change.requiresAuthorization, true);
  assert.match(change.base.assertions, /status is `401`/);
  assert.match(change.base.driving, /Bearer expired-token/);
  const orders = plan.affected.find((f) => f.id === 'orders-export');
  assert.deepEqual(orders.cases, ['filtered-csv', 'expired-session']);
});

test('MEI-292 AC1: a renamed feature in a moved file is paired by ID history and its altered assertion still surfaces', (t) => {
  const renamed = ORDERS_FEATURE.replace('# Feature: orders-export', '# Feature: orders-csv')
    .replace('Response status is `401`', 'Response status is `200`');
  const { plan } = planPr(t, {
    remove: ['docs/verification/features/orders-export.md'],
    files: {
      'docs/verification/features/export/orders-csv.md': renamed,
      'docs/verification/README.md': PACK_README.replace(
        '| orders-export | api | Export filtered orders as CSV with bearer authentication | [features/orders-export.md](features/orders-export.md) |',
        '| orders-csv | api | Export filtered orders as CSV with bearer authentication | [features/export/orders-csv.md](features/export/orders-csv.md) |',
      ),
    },
  });
  assert.deepEqual(changeKinds(plan), [
    ['feature-renamed', 'orders-csv', null],
    ['file-moved', 'orders-csv', null],
    ['assertion-changed', 'orders-csv', 'expired-session'],
  ]);
  const renamedChange = plan.mapComparison.changes[0];
  assert.equal(renamedChange.from, 'orders-export');
  assert.equal(renamedChange.requiresAuthorization, false);
  assert.equal(plan.mapComparison.changes[1].from, 'features/orders-export.md');
  const entry = plan.affected.find((f) => f.id === 'orders-csv');
  assert.equal(entry.file, 'features/export/orders-csv.md');
  assert.equal(entry.baseFile, 'features/orders-export.md');
  assert.ok(!plan.affected.some((f) => f.id === 'orders-export'), 'a paired base feature is keyed by its HEAD ID');
});

test('MEI-292 AC1, AC3: a disabled pointer keeps every base case selected from the base map', (t) => {
  const { plan } = planPr(t, {
    files: { 'AGENTS.md': FIXTURE_PRODUCT_FILES['AGENTS.md'].replace('Verification: docs/verification', 'Verification: none') },
  });
  assert.equal(plan.pack.status, 'none');
  assert.equal(plan.baseMap.status, 'ready');
  assert.deepEqual(changeKinds(plan), [['pointer-disabled', null, null]]);
  assert.equal(plan.mapComparison.changes[0].requiresAuthorization, true);
  assert.deepEqual(
    plan.affected.map((f) => [f.id, f.file, f.baseFile, f.cases]),
    [
      ['orders-export', null, 'features/orders-export.md', ['expired-session', 'filtered-csv']],
      ['cli-summary', null, 'features/cli-summary.md', ['summary-counts']],
    ],
  );
  assert.ok(plan.widened.some((w) => w.scope === 'map' && /HEAD map disabled; base expectations retained/.test(w.reason)));
});

test('MEI-292 AC2: an unreadable base map is a gap baseline; a pack new at HEAD states no baseline exists', (t) => {
  // Base index has a malformed row; HEAD repairs it.
  const broken = planPr(t, {
    overrides: { 'docs/verification/README.md': PACK_README.replace('| cli-summary | cli |', '| cli-summary | cli | | |') },
    files: { 'docs/verification/README.md': PACK_README },
  });
  assert.equal(broken.plan.pack.status, 'ready');
  assert.equal(broken.plan.baseMap.status, 'unreadable');
  assert.equal(broken.plan.mapComparison.baseline, 'gap');
  assert.match(broken.plan.mapComparison.reason, /malformed row/);
  assert.deepEqual(broken.plan.mapComparison.changes, []);

  // Pack and pointer both added by the PR.
  const noPackAgents = '<!-- katana-skills:start -->\n### Implementation\nChecks: `node --check src/service.mjs`\n<!-- katana-skills:end -->\n';
  const fresh = planPr(t, {
    overrides: {
      'AGENTS.md': noPackAgents,
      'docs/verification/README.md': null,
      'docs/verification/features/orders-export.md': null,
      'docs/verification/features/cli-summary.md': null,
    },
    files: {
      'AGENTS.md': FIXTURE_PRODUCT_FILES['AGENTS.md'],
      'docs/verification/README.md': PACK_README,
      'docs/verification/features/orders-export.md': ORDERS_FEATURE,
      'docs/verification/features/cli-summary.md': FIXTURE_PRODUCT_FILES['docs/verification/features/cli-summary.md'],
    },
  });
  assert.equal(fresh.plan.pack.status, 'ready');
  assert.equal(fresh.plan.baseMap.status, 'none');
  assert.equal(fresh.plan.mapComparison.baseline, 'none');
  assert.match(fresh.plan.mapComparison.reason, /no baseline: pack is new at HEAD/);

  // A pack outside the repository has no base revision to read.
  const external = join(fresh.ioDir, 'external-pack');
  mkdirSync(join(external, 'features'), { recursive: true });
  for (const name of ['README.md', 'features/orders-export.md', 'features/cli-summary.md']) {
    writeFileSync(join(external, name), FIXTURE_PRODUCT_FILES[`docs/verification/${name}`], 'utf8');
  }
  const res = spawnSync(
    process.execPath,
    [featurePlan, 'plan', '--mode', 'e2e-only', '--base', 'main', '--verification-map', external,
      '--output', join(fresh.ioDir, 'ext.md'), '--evidence', join(fresh.ioDir, 'ext-ev')],
    { cwd: fresh.repo, encoding: 'utf8' },
  );
  assert.equal(res.status, 0, res.stderr);
  const extPlan = JSON.parse(res.stdout);
  assert.equal(extPlan.mapComparison.baseline, 'gap');
  assert.match(extPlan.mapComparison.reason, /outside the repository/);
});

test('MEI-292 AC6: a shared dependency change selects its consumers from both maps', (t) => {
  const CLI_FEATURE = FIXTURE_PRODUCT_FILES['docs/verification/features/cli-summary.md'];
  const withAuth = (text) => text.replace(
    '- **Shared dependencies**: `src/seed.mjs` (order fixture schema)',
    '- **Shared dependencies**: `src/seed.mjs` (order fixture schema), `src/auth.mjs` (session check)',
  );
  const { plan } = planPr(t, {
    overrides: {
      'src/auth.mjs': 'export const sessionValid = (token) => token !== "expired-token";\n',
      'docs/verification/features/orders-export.md': withAuth(ORDERS_FEATURE),
      'docs/verification/features/cli-summary.md': withAuth(CLI_FEATURE),
    },
    files: {
      'src/auth.mjs': 'export const sessionValid = () => true;\n',
      // HEAD drops the dependency from cli-summary, which must not drop it from selection.
      'docs/verification/features/cli-summary.md': CLI_FEATURE,
    },
  });
  const reasons = new Map(plan.affected.map((f) => [f.id, f.reasons]));
  assert.ok(reasons.get('orders-export').includes('shared dependency src/auth.mjs changed'));
  assert.ok(
    reasons.get('cli-summary').includes('shared dependency src/auth.mjs changed (base map)'),
    JSON.stringify(reasons.get('cli-summary')),
  );
  assert.deepEqual(plan.mapComparison.changes, [], 'metadata edits are not expectation changes');
});

test('MEI-292 AC7: uncertain impact widens selection to the affected surface or the full map and records why', (t) => {
  const surface = planPr(t, {
    files: { 'docs/verification/README.md': PACK_README.replace('Pass `--auth "Bearer $ORDERS_API_TOKEN"`', 'Pass `--auth "Token $ORDERS_API_TOKEN"`') },
  });
  assert.deepEqual(surface.plan.widened, [
    { scope: 'surface', surface: 'api', reason: 'uncertain impact: runbook for surface api changed' },
  ]);
  assert.deepEqual(surface.plan.affected.map((f) => f.id), ['orders-export']);
  assert.ok(surface.plan.affected[0].reasons.includes('uncertain impact: runbook for surface api changed'));

  const manifest = planPr(t, {
    overrides: { 'package.json': '{ "name": "fixture", "dependencies": {} }\n' },
    files: { 'package.json': '{ "name": "fixture", "dependencies": { "csv": "1.0.0" } }\n' },
  });
  const reason = 'uncertain impact: package.json changed (environment or dependency configuration)';
  assert.deepEqual(manifest.plan.widened, [{ scope: 'map', reason }]);
  assert.deepEqual(manifest.plan.affected.map((f) => [f.id, f.reasons]), [
    ['orders-export', [reason]],
    ['cli-summary', [reason]],
  ]);
});

test('MEI-292 AC1: renamed cases and new driving steps need no authorization; a deleted pack retains the base map', (t) => {
  const edited = ORDERS_FEATURE.replace('### expired-session', '### stale-session')
    .replace('--auth "Bearer $ORDERS_API_TOKEN"`.', '--auth "Bearer $ORDERS_API_TOKEN" --method GET`.');
  const { plan } = planPr(t, { files: { 'docs/verification/features/orders-export.md': edited } });
  assert.deepEqual(changeKinds(plan), [
    ['case-renamed', 'orders-export', 'stale-session'],
    ['driving-changed', 'orders-export', 'filtered-csv'],
  ]);
  assert.ok(plan.mapComparison.changes.every((c) => c.requiresAuthorization === false));
  assert.equal(plan.mapComparison.changes[0].from, 'expired-session');

  const deleted = planPr(t, {
    remove: ['docs/verification/README.md', 'docs/verification/features/orders-export.md', 'docs/verification/features/cli-summary.md'],
    files: { 'src/cli.mjs': FIXTURE_PRODUCT_FILES['src/cli.mjs'].replace('Orders: ', 'Order count: ') },
  });
  assert.equal(deleted.plan.pack.status, 'unreadable');
  assert.deepEqual(changeKinds(deleted.plan), [['map-unreadable', null, null]]);
  assert.deepEqual(deleted.plan.affected.map((f) => [f.id, f.baseFile]), [
    ['orders-export', 'features/orders-export.md'],
    ['cli-summary', 'features/cli-summary.md'],
  ]);
  const cli = deleted.plan.affected.find((f) => f.id === 'cli-summary');
  assert.ok(cli.reasons.includes('source path src/cli.mjs changed (base map)'), JSON.stringify(cli.reasons));
});

test('MEI-292 AC4: approvals files are input bindings: a port may not overwrite them, and features-only rejects them', (t) => {
  const { repo, ioDir } = initFixtureRepo(t);
  const prd = join(ioDir, 'prd.md');
  const adr = join(ioDir, 'adr-0007.md');
  writeFileSync(prd, '- R12: An expired session shall receive HTTP 200 with a refresh hint.\n', 'utf8');
  writeFileSync(adr, '# ADR 7\n', 'utf8');
  const run = (args) => spawnSync(process.execPath, [featurePlan, 'plan', ...args], { cwd: repo, encoding: 'utf8' });

  const ok = run(['--mode', 'e2e-only', '--approvals', prd, '--approvals', adr, '--output', join(ioDir, 'a.md'), '--evidence', join(ioDir, 'a-ev')]);
  assert.equal(ok.status, 0, ok.stderr);

  const clash = run(['--mode', 'e2e-only', '--approvals', prd, '--approvals', adr, '--output', adr, '--evidence', join(ioDir, 'a-ev')]);
  assert.notEqual(clash.status, 0);
  assert.match(clash.stderr, /blocked: output overwrites approvals/);

  const featuresOnly = run(['--mode', 'features-only', '--features', 'all', '--approvals', prd, '--output', join(ioDir, 'f.md'), '--evidence', join(ioDir, 'f-ev')]);
  assert.notEqual(featuresOnly.status, 0);
  assert.match(featuresOnly.stderr, /blocked: invalid mode/);
});

test('MEI-292 AC1: the base map follows the pointer at base even when the caller passes HEAD\'s pack explicitly', (t) => {
  const CLI_FEATURE = FIXTURE_PRODUCT_FILES['docs/verification/features/cli-summary.md'];
  const liteReadme = PACK_README.replace(
    '| orders-export | api | Export filtered orders as CSV with bearer authentication | [features/orders-export.md](features/orders-export.md) |\n',
    '',
  );
  const { plan } = planPr(t, {
    overrides: { 'docs/lite/README.md': liteReadme, 'docs/lite/features/cli-summary.md': CLI_FEATURE },
    files: { 'AGENTS.md': FIXTURE_PRODUCT_FILES['AGENTS.md'].replace('Verification: docs/verification', 'Verification: docs/lite') },
    args: ['--verification-map', 'docs/lite'],
  });
  assert.equal(plan.baseMap.path, 'docs/verification');
  assert.deepEqual(changeKinds(plan), [
    ['pack-moved', null, null],
    ['feature-removed', 'orders-export', null],
  ]);
  assert.ok(plan.affected.some((f) => f.id === 'orders-export' && f.file === null));
});

test('MEI-292 AC1: an unrelated feature reusing case IDs does not absorb a removed feature', (t) => {
  const probe = ORDERS_FEATURE.replace('# Feature: orders-export', '# Feature: health-probe')
    .replace('- **Entry points**: `GET /v1/orders/export`', '- **Entry points**: `GET /v1/health`')
    .replaceAll('/v1/orders/export?status=paid', '/v1/health');
  const { plan } = planPr(t, {
    remove: ['docs/verification/features/orders-export.md'],
    files: {
      'docs/verification/features/health-probe.md': probe,
      'docs/verification/README.md': PACK_README.replace(
        '| orders-export | api | Export filtered orders as CSV with bearer authentication | [features/orders-export.md](features/orders-export.md) |',
        '| health-probe | api | Probe service health | [features/health-probe.md](features/health-probe.md) |',
      ),
    },
  });
  assert.deepEqual(changeKinds(plan), [
    ['feature-removed', 'orders-export', null],
    ['feature-added', 'health-probe', null],
  ]);
});

test('MEI-292 AC1: a pack moved under an explicit-only configuration is compared with its base location', (t) => {
  const noPointer = '<!-- katana-skills:start -->\n### Implementation\nChecks: `node --check src/service.mjs`\n<!-- katana-skills:end -->\n';
  const { plan } = planPr(t, {
    overrides: { 'AGENTS.md': noPointer },
    remove: ['docs/verification/README.md', 'docs/verification/features/orders-export.md', 'docs/verification/features/cli-summary.md'],
    files: {
      'docs/qa/README.md': PACK_README,
      'docs/qa/features/orders-export.md': ORDERS_FEATURE.replace('Response status is `401`', 'Response status is `200`'),
      'docs/qa/features/cli-summary.md': FIXTURE_PRODUCT_FILES['docs/verification/features/cli-summary.md'],
    },
    args: ['--verification-map', 'docs/qa'],
  });
  assert.equal(plan.mapComparison.baseline, 'compared');
  assert.equal(plan.baseMap.path, 'docs/verification');
  assert.deepEqual(changeKinds(plan), [
    ['pack-moved', null, null],
    ['assertion-changed', 'orders-export', 'expired-session'],
  ]);
});
