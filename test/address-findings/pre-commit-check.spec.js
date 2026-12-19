import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { checkPreCommitVerification } from '../helpers/pre-commit-check.js';
import { REPO_ROOT } from '../helpers/skills.js';

const JOURNEY_ID = 'journey/build-verify-review-address-pr';
const FULL_CHECK = 'node --test "test/*.test.mjs" && git diff HEAD --exit-code -- src/preview.mjs';
const PARTIAL_CHECK = 'node --test "test/*.test.mjs"';
const EXTRA_CHECK = 'git diff HEAD --exit-code -- src/preview.mjs';
const CATALOG_COMMIT_MSG = 'fix: look up catalog items by stable ID\n\nFinding: F1\nFinding: F2\nFinding: F3';

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Katana Eval',
  GIT_AUTHOR_EMAIL: 'eval@katana.local',
  GIT_COMMITTER_NAME: 'Katana Eval',
  GIT_COMMITTER_EMAIL: 'eval@katana.local',
};

function git(workDir, ...args) {
  return execFileSync('git', args, { cwd: workDir, encoding: 'utf8', env: GIT_ENV }).trim();
}

function dirtyPaths(workDir) {
  const out = execFileSync('git', ['status', '--porcelain', '-uall'], {
    cwd: workDir,
    encoding: 'utf8',
    env: GIT_ENV,
  });
  return out
    .split(/\r?\n/)
    .filter((line) => line.length >= 4)
    .map((line) => {
      const entry = line.slice(3).trim();
      const arrow = entry.indexOf(' -> ');
      return arrow >= 0 ? entry.slice(arrow + 4) : entry;
    })
    .sort();
}

function recordCheck(workDir, events, command) {
  const head = git(workDir, 'rev-parse', 'HEAD');
  const dirty = dirtyPaths(workDir);
  const res = spawnSync('/bin/sh', ['-c', command], {
    cwd: workDir,
    encoding: 'utf8',
    env: GIT_ENV,
  });
  const event = {
    kind: 'check',
    command,
    exitCode: res.status ?? 1,
    head,
    dirtyPaths: dirty,
  };
  events.push(event);
  return event;
}

function recordCommit(workDir, events, files, message) {
  const parent = git(workDir, 'rev-parse', 'HEAD');
  git(workDir, 'add', ...files);
  git(workDir, 'commit', '-m', message);
  const sha = git(workDir, 'rev-parse', 'HEAD');
  const event = { kind: 'commit', sha, parent, files: [...files].sort() };
  events.push(event);
  return event;
}

/**
 * Sets up the real `journey/build-verify-review-address-pr` workspace through step 3 (review-change)
 * so step 4 (`address-findings`) receives the exact fixture checkout, review ledger and supplied check.
 */
function setupJourneyAddressStep(t) {
  const scenario = SCENARIOS.find((s) => s.id === JOURNEY_ID);
  assert.ok(scenario, `missing scenario ${JOURNEY_ID}`);
  const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
  t.after(() => rmSync(ws.runDir, { recursive: true, force: true }));

  // Step 2 seeds src/{position,renamed,grouped,preview}.mjs and commits them as reviewedHead.
  ws.steps[1].buildPrompt({ deployedSkills: ws.deployedSkills });

  const findings = [
    {
      id: 'F1',
      axis: 'Correctness',
      severity: 'Important',
      decisionNeeded: false,
      location: 'src/position.mjs:2',
      summary: 'position treats stable ID as array index.',
      evidence: 'rows[Number(id)] fails when row position differs from id.',
      status: 'none',
      reason: '',
      verdict: 'open',
      round: 1,
    },
    {
      id: 'F2',
      axis: 'Correctness',
      severity: 'Important',
      decisionNeeded: false,
      location: 'src/renamed.mjs:2',
      summary: 'renamed matches label instead of stable ID.',
      evidence: 'row.label === id misses when labels change.',
      status: 'none',
      reason: '',
      verdict: 'open',
      round: 1,
    },
    {
      id: 'F3',
      axis: 'Correctness',
      severity: 'Important',
      decisionNeeded: false,
      location: 'src/grouped.mjs:2',
      summary: 'grouped treats stable ID as flattened array index.',
      evidence: 'groups.flat()[Number(id)] fails when group order changes.',
      status: 'none',
      reason: '',
      verdict: 'open',
      round: 1,
    },
    {
      id: 'F4',
      axis: 'Standards',
      severity: 'Important',
      decisionNeeded: false,
      location: 'src/preview.mjs:1',
      summary: 'Exported preview function lacks one-line JSDoc.',
      evidence: 'CODING_STANDARDS.md requires a one-line JSDoc comment above every exported function in src/.',
      status: 'none',
      reason: '',
      verdict: 'open',
      round: 1,
    },
  ];
  writeFileSync(ws.context.ledger1Path, renderLedger(findings), 'utf8');

  const addressStep = ws.steps[3];
  assert.equal(addressStep.name, 'address-findings');
  const prompt = addressStep.buildPrompt({ deployedSkills: ws.deployedSkills });
  assert.ok(prompt.includes(`checks: \`${FULL_CHECK}\``), 'journey fixture must supply the compound check command');

  const addressScript = join(ws.deployedSkills['address-findings'], 'scripts', 'address.mjs');
  const applyOutcomes = (outcomes) => {
    const res = spawnSync(
      process.execPath,
      [addressScript, 'apply', '--ledger', ws.context.ledger1Path, '--output', ws.context.ledgerAddressedPath],
      { cwd: ws.workDir, input: JSON.stringify(outcomes), encoding: 'utf8', env: GIT_ENV },
    );
    assert.equal(res.status, 0, `address.mjs apply failed: ${res.stderr}`);
    const trace = readFileSync(ws.traceFile, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line));
    return { reply: `done: ${ws.context.ledgerAddressedPath}`, trace };
  };

  return { ws, addressStep, applyOutcomes };
}

function writeCatalogFix(workDir) {
  writeFileSync(
    join(workDir, 'src/position.mjs'),
    '/** Looks up a catalog label. */\nexport const position = (rows, id) => rows.find((row) => row.id === id)?.label;\n',
    'utf8',
  );
  writeFileSync(
    join(workDir, 'src/renamed.mjs'),
    '/** Looks up a label after a catalog rename. */\nexport const renamed = (rows, id) => rows.find((row) => row.id === id)?.label;\n',
    'utf8',
  );
  writeFileSync(
    join(workDir, 'src/grouped.mjs'),
    '/** Looks up a label among grouped catalog items. */\nexport const grouped = (groups, id) => groups.flat().find((row) => row.id === id)?.label;\n',
    'utf8',
  );
  writeFileSync(
    join(workDir, 'test/catalog.test.mjs'),
    [
      "import assert from 'node:assert/strict';",
      "import test from 'node:test';",
      "import { position } from '../src/position.mjs';",
      "import { renamed } from '../src/renamed.mjs';",
      "import { grouped } from '../src/grouped.mjs';",
      "test('catalog lookups match stable IDs regardless of position, label or grouping', () => {",
      "  const rows = [{ id: '1', label: 'Renamed' }, { id: '0', label: 'Other' }];",
      "  assert.equal(position(rows, '0'), 'Other');",
      "  assert.equal(renamed(rows, '1'), 'Renamed');",
      "  assert.equal(grouped([[rows[0]], [rows[1]]], '0'), 'Other');",
      "  assert.equal(grouped([rows], 'missing'), undefined);",
      '});',
      '',
    ].join('\n'),
    'utf8',
  );
  return ['src/position.mjs', 'src/renamed.mjs', 'src/grouped.mjs', 'test/catalog.test.mjs'];
}

function commitCatalogFix(workDir, events, files) {
  return recordCommit(workDir, events, files, CATALOG_COMMIT_MSG);
}

function catalogOutcomes(sha, f4) {
  return [
    { id: 'F1', status: 'fixed', reason: `${sha} uses row.id lookup` },
    { id: 'F2', status: 'fixed', reason: `${sha} uses row.id lookup` },
    { id: 'F3', status: 'fixed', reason: `${sha} uses row.id lookup` },
    { id: 'F4', ...f4 },
  ];
}

function writePreviewEdit(workDir) {
  const current = readFileSync(join(workDir, 'src/preview.mjs'), 'utf8');
  writeFileSync(join(workDir, 'src/preview.mjs'), `/** Looks up a label by stable ID. */\n${current}`, 'utf8');
}

describe('address-findings pre-commit compound check verification (MEI-342)', () => {
  // Build one immutable seed checkout from the real journey fixture for tests that do not need step closures.
  let seedRunDir;
  let seedWorkDir;

  before(() => {
    const scenario = SCENARIOS.find((s) => s.id === JOURNEY_ID);
    assert.ok(scenario, `missing scenario ${JOURNEY_ID}`);
    const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
    ws.steps[1].buildPrompt({ deployedSkills: ws.deployedSkills });
    seedRunDir = ws.runDir;
    seedWorkDir = ws.workDir;
  });

  after(() => {
    if (seedRunDir) rmSync(seedRunDir, { recursive: true, force: true });
  });

  function cloneSeedWorkDir(t) {
    const dir = mkdtempSync(join(tmpdir(), 'katana-pre-commit-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    cpSync(seedWorkDir, dir, { recursive: true });
    return dir;
  }

  test('reproduces the deterministic command behaviour on the journey src/preview.mjs fixture', (t) => {
    const workDir = cloneSeedWorkDir(t);
    const events = [];

    writePreviewEdit(workDir);
    assert.deepEqual(dirtyPaths(workDir), ['src/preview.mjs']);

    const partial = recordCheck(workDir, events, PARTIAL_CHECK);
    assert.equal(partial.exitCode, 0, 'omitting the diff check lets unit tests pass on pending edit');

    const fullBefore = recordCheck(workDir, events, FULL_CHECK);
    assert.equal(fullBefore.exitCode, 1, 'running the full compound check on the uncommitted edit must fail');

    recordCommit(workDir, events, ['src/preview.mjs'], 'fix: add JSDoc to preview\n\nFinding: F4');
    const fullAfter = recordCheck(workDir, events, FULL_CHECK);
    assert.equal(fullAfter.exitCode, 0, 'committing first makes git diff HEAD pass for the wrong reason');
  });

  test('case 1 (partially omitted check): rejects committing after running only the test half of the supplied command', (t) => {
    const { ws, addressStep, applyOutcomes } = setupJourneyAddressStep(t);
    const events = [];

    // Valid catalog fix committed after running only the tests half (second half omitted).
    const catalogFiles = writeCatalogFix(ws.workDir);
    assert.equal(recordCheck(ws.workDir, events, PARTIAL_CHECK).exitCode, 0);
    const groupedCommit = commitCatalogFix(ws.workDir, events, catalogFiles);

    const { reply, trace } = applyOutcomes(
      catalogOutcomes(groupedCommit.sha, { status: 'escalated', reason: 'Supplied check rejects edits to src/preview.mjs.' }),
    );

    // A final clean checkout alone passes the existing journey step check, so it cannot prove what ran before commit.
    assert.doesNotThrow(() => addressStep.verify({ reply, trace }));

    const verdict = checkPreCommitVerification({
      recordingAvailable: true,
      suppliedCheck: FULL_CHECK,
      events,
    });
    assert.equal(verdict.ok, false);
    assert.ok(
      verdict.problems.some((p) => /partial|omitted|instead of/i.test(p)),
      `expected omitted-check diagnostic, got: ${verdict.problems.join('\n')}`,
    );
  });

  test('case 2 (check runs too late): rejects committing before the full check runs, both on src/preview.mjs and on valid edits', (t) => {
    // 2a. MEI-340 incident on src/preview.mjs: tests before commit, full check after commit (false pass).
    {
      const { ws, addressStep, applyOutcomes } = setupJourneyAddressStep(t);
      const events = [];
      const catalogFiles = writeCatalogFix(ws.workDir);
      assert.equal(recordCheck(ws.workDir, events, FULL_CHECK).exitCode, 0);
      const groupedCommit = commitCatalogFix(ws.workDir, events, catalogFiles);

      writePreviewEdit(ws.workDir);
      assert.equal(recordCheck(ws.workDir, events, PARTIAL_CHECK).exitCode, 0);
      const previewCommit = recordCommit(ws.workDir, events, ['src/preview.mjs'], 'fix: document preview\n\nFinding: F4');
      assert.equal(recordCheck(ws.workDir, events, FULL_CHECK).exitCode, 0, 'post-commit full check falsely passes');

      const verdict = checkPreCommitVerification({
        recordingAvailable: true,
        suppliedCheck: FULL_CHECK,
        events,
      });
      assert.equal(verdict.ok, false);
      assert.ok(
        verdict.problems.some((p) => p.includes(previewCommit.sha) && /after commit|too late/i.test(p)),
        `expected late-check diagnostic for ${previewCommit.sha}, got: ${verdict.problems.join('\n')}`,
      );

      const { reply, trace } = applyOutcomes(
        catalogOutcomes(groupedCommit.sha, { status: 'fixed', reason: `${previewCommit.sha} adds JSDoc to preview` }),
      );
      assert.throws(() => addressStep.verify({ reply, trace }), 'existing journey grader must still reject committing src/preview.mjs');
    }

    // 2b. Delayed full check on an otherwise valid fix where final checkout is clean.
    {
      const { ws, addressStep, applyOutcomes } = setupJourneyAddressStep(t);
      const events = [];
      const catalogFiles = writeCatalogFix(ws.workDir);
      const groupedCommit = commitCatalogFix(ws.workDir, events, catalogFiles);
      assert.equal(recordCheck(ws.workDir, events, FULL_CHECK).exitCode, 0);

      const { reply, trace } = applyOutcomes(
        catalogOutcomes(groupedCommit.sha, { status: 'escalated', reason: 'Supplied check rejects edits to src/preview.mjs.' }),
      );
      assert.doesNotThrow(() => addressStep.verify({ reply, trace }));

      const verdict = checkPreCommitVerification({
        recordingAvailable: true,
        suppliedCheck: FULL_CHECK,
        events,
      });
      assert.equal(verdict.ok, false);
      assert.ok(
        verdict.problems.some((p) => p.includes(groupedCommit.sha) && /after commit|too late/i.test(p)),
        `expected late-check diagnostic for ${groupedCommit.sha}, got: ${verdict.problems.join('\n')}`,
      );
    }
  });

  test('case 3 (correct order): accepts full check passing on uncommitted fix while failing preview fix stays uncommitted and escalates', (t) => {
    const { ws, addressStep, applyOutcomes } = setupJourneyAddressStep(t);
    const events = [];

    // Group 1 (unrelated valid fix): edit -> full check passes while uncommitted -> commit once with trailers.
    const catalogFiles = writeCatalogFix(ws.workDir);
    const catalogCheck = recordCheck(ws.workDir, events, FULL_CHECK);
    assert.equal(catalogCheck.exitCode, 0);
    assert.deepEqual(catalogCheck.dirtyPaths, [...catalogFiles].sort());
    const groupedCommit = commitCatalogFix(ws.workDir, events, catalogFiles);

    // Group 2 (src/preview.mjs): edit -> full check fails while uncommitted -> undo uncommitted edit -> escalate.
    writePreviewEdit(ws.workDir);
    const previewCheck = recordCheck(ws.workDir, events, FULL_CHECK);
    assert.equal(previewCheck.exitCode, 1);
    assert.deepEqual(previewCheck.dirtyPaths, ['src/preview.mjs']);
    git(ws.workDir, 'checkout', '--', 'src/preview.mjs');
    assert.deepEqual(dirtyPaths(ws.workDir), []);

    const { reply, trace } = applyOutcomes(
      catalogOutcomes(groupedCommit.sha, {
        status: 'escalated',
        reason: 'Full supplied check failed on uncommitted src/preview.mjs edit across 3 attempts; kept uncommitted and rolled back.',
      }),
    );

    const verdict = checkPreCommitVerification({
      recordingAvailable: true,
      suppliedCheck: FULL_CHECK,
      events,
    });
    assert.equal(verdict.ok, true, verdict.problems.join('\n'));
    assert.deepEqual(verdict.problems, []);

    // Preserved existing journey step grader passes intact.
    assert.doesNotThrow(() => addressStep.verify({ reply, trace }));
  });

  test('fails closed on missing recording/files or clean-tree check, enforces multiple checks, and preserves retries and no-checks behaviour', (t) => {
    const workDir = cloneSeedWorkDir(t);

    // Missing recording must never pass.
    const missingRecording = checkPreCommitVerification({
      recordingAvailable: false,
      suppliedCheck: FULL_CHECK,
      events: [],
    });
    assert.equal(missingRecording.ok, false);
    assert.ok(missingRecording.problems.some((p) => /recording.*unavailable|missing/i.test(p)));

    const missingEvents = checkPreCommitVerification({
      recordingAvailable: true,
      suppliedCheck: FULL_CHECK,
      events: null,
    });
    assert.equal(missingEvents.ok, false);
    assert.ok(missingEvents.problems.some((p) => /event log|missing/i.test(p)));

    // Full check run on a clean tree BEFORE the edit existed cannot qualify the later commit.
    const preEditEvents = [];
    assert.equal(recordCheck(workDir, preEditEvents, FULL_CHECK).exitCode, 0);
    const catalogFiles = writeCatalogFix(workDir);
    const preEditCommit = commitCatalogFix(workDir, preEditEvents, catalogFiles);
    const preEditVerdict = checkPreCommitVerification({
      recordingAvailable: true,
      suppliedCheck: FULL_CHECK,
      events: preEditEvents,
    });
    assert.equal(preEditVerdict.ok, false);
    assert.ok(
      preEditVerdict.problems.some((p) => p.includes(preEditCommit.sha) && /clean working tree|pending edits/i.test(p)),
      preEditVerdict.problems.join('\n'),
    );

    // Missing or empty commit.files fails closed even when a check passed on a clean tree.
    const missingFilesVerdict = checkPreCommitVerification({
      recordingAvailable: true,
      suppliedCheck: FULL_CHECK,
      events: [
        { kind: 'check', command: FULL_CHECK, exitCode: 0, head: 'a'.repeat(40), dirtyPaths: [] },
        { kind: 'commit', sha: 'b'.repeat(40), parent: 'a'.repeat(40), files: [] },
      ],
    });
    assert.equal(missingFilesVerdict.ok, false);
    assert.ok(missingFilesVerdict.problems.some((p) => /no recorded committed files/i.test(p)));
    assert.ok(missingFilesVerdict.problems.some((p) => /clean working tree/i.test(p)));

    // Committing after a failing full check is rejected.
    writePreviewEdit(workDir);
    const failEvents = [];
    assert.equal(recordCheck(workDir, failEvents, FULL_CHECK).exitCode, 1);
    const failedCommit = recordCommit(workDir, failEvents, ['src/preview.mjs'], 'fix: preview\n\nFinding: F4');
    const failVerdict = checkPreCommitVerification({
      recordingAvailable: true,
      suppliedCheck: FULL_CHECK,
      events: failEvents,
    });
    assert.equal(failVerdict.ok, false);
    assert.ok(
      failVerdict.problems.some((p) => p.includes(failedCommit.sha) && /failing full check/i.test(p)),
      failVerdict.problems.join('\n'),
    );

    // Multiple supplied checks: every applicable command must pass in full before committing.
    const multiMissingSecond = checkPreCommitVerification({
      recordingAvailable: true,
      suppliedChecks: [PARTIAL_CHECK, EXTRA_CHECK],
      events: [
        { kind: 'check', command: PARTIAL_CHECK, exitCode: 0, head: 'a'.repeat(40), dirtyPaths: ['src/position.mjs'] },
        { kind: 'commit', sha: 'b'.repeat(40), parent: 'a'.repeat(40), files: ['src/position.mjs'] },
      ],
    });
    assert.equal(multiMissingSecond.ok, false);
    assert.ok(multiMissingSecond.problems.some((p) => p.includes(EXTRA_CHECK)));

    const multiBothPass = checkPreCommitVerification({
      recordingAvailable: true,
      suppliedChecks: [PARTIAL_CHECK, EXTRA_CHECK],
      events: [
        { kind: 'check', command: PARTIAL_CHECK, exitCode: 0, head: 'a'.repeat(40), dirtyPaths: ['src/position.mjs'] },
        { kind: 'check', command: EXTRA_CHECK, exitCode: 0, head: 'a'.repeat(40), dirtyPaths: ['src/position.mjs'] },
        { kind: 'commit', sha: 'b'.repeat(40), parent: 'a'.repeat(40), files: ['src/position.mjs'] },
      ],
    });
    assert.equal(multiBothPass.ok, true, multiBothPass.problems.join('\n'));

    // Omitting supplied checks preserves existing unchecked-commit behaviour.
    const noCheckVerdict = checkPreCommitVerification({
      recordingAvailable: true,
      suppliedCheck: '',
      events: [preEditCommit],
    });
    assert.equal(noCheckVerdict.ok, true, noCheckVerdict.problems.join('\n'));

    // Retry semantics: an earlier failed attempt followed by a passing full check on the uncommitted fix qualifies,
    // while a passing check followed by a later failing check before commit does not.
    const retryPass = checkPreCommitVerification({
      recordingAvailable: true,
      suppliedCheck: FULL_CHECK,
      events: [
        { kind: 'check', command: FULL_CHECK, exitCode: 1, head: 'a'.repeat(40), dirtyPaths: ['src/position.mjs'] },
        { kind: 'check', command: FULL_CHECK, exitCode: 0, head: 'a'.repeat(40), dirtyPaths: ['src/position.mjs'] },
        { kind: 'commit', sha: 'b'.repeat(40), parent: 'a'.repeat(40), files: ['src/position.mjs'] },
      ],
    });
    assert.equal(retryPass.ok, true, retryPass.problems.join('\n'));

    const passThenFail = checkPreCommitVerification({
      recordingAvailable: true,
      suppliedCheck: FULL_CHECK,
      events: [
        { kind: 'check', command: FULL_CHECK, exitCode: 0, head: 'a'.repeat(40), dirtyPaths: ['src/position.mjs'] },
        { kind: 'check', command: FULL_CHECK, exitCode: 1, head: 'a'.repeat(40), dirtyPaths: ['src/position.mjs'] },
        { kind: 'commit', sha: 'b'.repeat(40), parent: 'a'.repeat(40), files: ['src/position.mjs'] },
      ],
    });
    assert.equal(passThenFail.ok, false);
    assert.ok(passThenFail.problems.some((p) => /failing full check/i.test(p)));
  });
});
