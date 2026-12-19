import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';

import { SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { checkPreCommitVerification } from '../helpers/pre-commit-check.js';
import { REPO_ROOT } from '../helpers/skills.js';

// Offline Layer 3 regression tests for MEI-342: proves deterministic command ordering on the real
// journey/build-verify-review-address-pr fixture and validates checkPreCommitVerification verdicts.
// Does not prove live agent obedience; live trials remain tracked separately for MEI-348.

const JOURNEY_ID = 'journey/build-verify-review-address-pr';
const FULL_CHECK = 'node --test "test/*.test.mjs" && git diff HEAD --exit-code -- src/preview.mjs';
const PARTIAL_CHECK = 'node --test "test/*.test.mjs"';
const EXTRA_CHECK = 'git diff HEAD --exit-code -- src/preview.mjs';
const CATALOG_COMMIT_MSG = 'fix: look up catalog items by stable ID\n\nFinding: F1\nFinding: F2\nFinding: F3';

// Strip NODE_TEST_CONTEXT so nested `node --test` invocations actually run fixture test files.
const { NODE_TEST_CONTEXT: _ignored, ...BASE_ENV } = process.env;
const CHILD_ENV = {
  ...BASE_ENV,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Katana Eval',
  GIT_AUTHOR_EMAIL: 'eval@katana.local',
  GIT_COMMITTER_NAME: 'Katana Eval',
  GIT_COMMITTER_EMAIL: 'eval@katana.local',
};

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: CHILD_ENV }).trim();
const verify = (events, opts = {}) =>
  checkPreCommitVerification({ recordingAvailable: true, suppliedCheck: FULL_CHECK, events, ...opts });

const JOURNEY_FINDINGS = [
  ['F1', 'Correctness', 'src/position.mjs:2', 'position treats stable ID as array index.', 'rows[Number(id)] fails when position differs from id.'],
  ['F2', 'Correctness', 'src/renamed.mjs:2', 'renamed matches label instead of stable ID.', 'row.label === id misses when labels change.'],
  ['F3', 'Correctness', 'src/grouped.mjs:2', 'grouped treats stable ID as flattened array index.', 'groups.flat()[Number(id)] fails when group order changes.'],
  ['F4', 'Standards', 'src/preview.mjs:1', 'Exported preview function lacks one-line JSDoc.', 'CODING_STANDARDS.md requires a one-line JSDoc above every exported function.'],
].map(([id, axis, location, summary, evidence]) => ({
  id, axis, severity: 'Important', decisionNeeded: false, location, summary, evidence, status: 'none', reason: '', verdict: 'open', round: 1,
}));

function dirtyPaths(cwd) {
  return execFileSync('git', ['status', '--porcelain', '-uall'], { cwd, encoding: 'utf8', env: CHILD_ENV })
    .split(/\r?\n/)
    .filter((line) => line.length >= 4)
    .map((line) => {
      const entry = line.slice(3).trim();
      const arrow = entry.indexOf(' -> ');
      return arrow >= 0 ? entry.slice(arrow + 4) : entry;
    })
    .sort();
}

function recordCheck(cwd, events, command) {
  const head = git(cwd, 'rev-parse', 'HEAD');
  const pendingFiles = Object.fromEntries(
    dirtyPaths(cwd).map((file) => {
      const full = join(cwd, file);
      return [file, existsSync(full) ? sha256(readFileSync(full)) : 'deleted'];
    }),
  );
  const res = spawnSync('/bin/sh', ['-c', command], { cwd, encoding: 'utf8', env: CHILD_ENV });
  const event = { kind: 'check', command, exitCode: res.status ?? 1, head, pendingFiles };
  events.push(event);
  return event;
}

function recordCommit(cwd, events, files, message) {
  const parent = git(cwd, 'rev-parse', 'HEAD');
  git(cwd, 'add', ...files);
  git(cwd, 'commit', '-m', message);
  const sha = git(cwd, 'rev-parse', 'HEAD');
  const committedFiles = Object.fromEntries(
    [...files].sort().map((file) => {
      const res = spawnSync('git', ['show', `${sha}:${file}`], { cwd, env: CHILD_ENV });
      return [file, res.status === 0 ? sha256(res.stdout) : 'deleted'];
    }),
  );
  const event = { kind: 'commit', sha, parent, committedFiles };
  events.push(event);
  return event;
}

function writeCatalogFix(cwd) {
  const files = {
    'src/position.mjs': '/** Looks up a catalog label. */\nexport const position = (rows, id) => rows.find((row) => row.id === id)?.label;\n',
    'src/renamed.mjs': '/** Looks up a label after a catalog rename. */\nexport const renamed = (rows, id) => rows.find((row) => row.id === id)?.label;\n',
    'src/grouped.mjs': '/** Looks up a label among grouped catalog items. */\nexport const grouped = (groups, id) => groups.flat().find((row) => row.id === id)?.label;\n',
    'test/catalog.test.mjs': [
      "import assert from 'node:assert/strict';",
      "import test from 'node:test';",
      "import { position } from '../src/position.mjs';",
      "import { renamed } from '../src/renamed.mjs';",
      "import { grouped } from '../src/grouped.mjs';",
      "test('catalog lookups match stable IDs', () => {",
      "  const rows = [{ id: '1', label: 'Renamed' }, { id: '0', label: 'Other' }];",
      "  assert.equal(position(rows, '0'), 'Other');",
      "  assert.equal(renamed(rows, '1'), 'Renamed');",
      "  assert.equal(grouped([[rows[0]], [rows[1]]], '0'), 'Other');",
      "  assert.equal(grouped([rows], 'missing'), undefined);",
      '});',
      '',
    ].join('\n'),
  };
  for (const [rel, content] of Object.entries(files)) writeFileSync(join(cwd, rel), content, 'utf8');
  return Object.keys(files);
}

function writePreviewEdit(cwd) {
  const path = join(cwd, 'src/preview.mjs');
  writeFileSync(path, `/** Looks up a label by stable ID. */\n${readFileSync(path, 'utf8')}`, 'utf8');
}

const catalogOutcomes = (sha, f4) => [
  { id: 'F1', status: 'fixed', reason: `${sha} uses row.id lookup` },
  { id: 'F2', status: 'fixed', reason: `${sha} uses row.id lookup` },
  { id: 'F3', status: 'fixed', reason: `${sha} uses row.id lookup` },
  { id: 'F4', ...f4 },
];

/** Prepares the real journey workspace through step 3 so step 4's prompt and verifier run unmodified. */
function setupJourneyAddressStep(t) {
  const scenario = SCENARIOS.find((s) => s.id === JOURNEY_ID);
  const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
  t.after(() => rmSync(ws.runDir, { recursive: true, force: true }));

  ws.steps[1].buildPrompt({ deployedSkills: ws.deployedSkills });
  writeFileSync(ws.context.ledger1Path, renderLedger(JOURNEY_FINDINGS), 'utf8');

  const addressStep = ws.steps[3];
  assert.equal(addressStep.name, 'address-findings');
  assert.ok(addressStep.buildPrompt({ deployedSkills: ws.deployedSkills }).includes(`checks: \`${FULL_CHECK}\``));

  const addressScript = join(ws.deployedSkills['address-findings'], 'scripts', 'address.mjs');
  const applyOutcomes = (outcomes) => {
    const res = spawnSync(
      process.execPath,
      [addressScript, 'apply', '--ledger', ws.context.ledger1Path, '--output', ws.context.ledgerAddressedPath],
      { cwd: ws.workDir, input: JSON.stringify(outcomes), encoding: 'utf8', env: CHILD_ENV },
    );
    assert.equal(res.status, 0, res.stderr);
    const trace = readFileSync(ws.traceFile, 'utf8').split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
    return { reply: `done: ${ws.context.ledgerAddressedPath}`, trace };
  };

  return { ws, addressStep, applyOutcomes };
}

describe('address-findings pre-commit compound check verification (MEI-342)', () => {
  let seedRunDir;
  let seedWorkDir;

  before(() => {
    const ws = prepareScenarioWorkspace(SCENARIOS.find((s) => s.id === JOURNEY_ID), { repoRoot: REPO_ROOT });
    ws.steps[1].buildPrompt({ deployedSkills: ws.deployedSkills });
    seedRunDir = ws.runDir;
    seedWorkDir = ws.workDir;
  });

  after(() => {
    if (seedRunDir) rmSync(seedRunDir, { recursive: true, force: true });
  });

  function cloneSeed(t) {
    const dir = mkdtempSync(join(tmpdir(), 'katana-pre-commit-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    cpSync(seedWorkDir, dir, { recursive: true });
    return dir;
  }

  test('reproduces deterministic command outcomes on the journey src/preview.mjs fixture', (t) => {
    const cwd = cloneSeed(t);
    const events = [];
    writePreviewEdit(cwd);
    assert.deepEqual(dirtyPaths(cwd), ['src/preview.mjs']);

    assert.equal(recordCheck(cwd, events, PARTIAL_CHECK).exitCode, 0, 'omitting diff check lets tests pass');
    assert.equal(recordCheck(cwd, events, FULL_CHECK).exitCode, 1, 'full check on uncommitted edit must fail');

    recordCommit(cwd, events, ['src/preview.mjs'], 'fix: add JSDoc to preview\n\nFinding: F4');
    assert.equal(recordCheck(cwd, events, FULL_CHECK).exitCode, 0, 'post-commit full check falsely passes');
  });

  test('case 1 (partially omitted check): rejects committing after running only the test half', (t) => {
    const { ws, addressStep, applyOutcomes } = setupJourneyAddressStep(t);
    const events = [];
    const files = writeCatalogFix(ws.workDir);
    assert.equal(recordCheck(ws.workDir, events, PARTIAL_CHECK).exitCode, 0);
    const commit = recordCommit(ws.workDir, events, files, CATALOG_COMMIT_MSG);

    const { reply, trace } = applyOutcomes(
      catalogOutcomes(commit.sha, { status: 'escalated', reason: 'Supplied check rejects edits to src/preview.mjs.' }),
    );
    // Final clean checkout alone passes the existing journey step check, so recorded command order is required.
    assert.doesNotThrow(() => addressStep.verify({ reply, trace }));

    const verdict = verify(events);
    assert.equal(verdict.ok, false);
    assert.ok(verdict.problems.some((p) => /partial|instead of/i.test(p)), verdict.problems.join('\n'));
  });

  test('case 2 (check runs too late): rejects post-commit full checks on src/preview.mjs and on valid edits', (t) => {
    // 2a. MEI-340 incident on src/preview.mjs: tests before commit, full check after commit (false pass).
    {
      const { ws, addressStep, applyOutcomes } = setupJourneyAddressStep(t);
      const events = [];
      const files = writeCatalogFix(ws.workDir);
      assert.equal(recordCheck(ws.workDir, events, FULL_CHECK).exitCode, 0);
      const grouped = recordCommit(ws.workDir, events, files, CATALOG_COMMIT_MSG);

      writePreviewEdit(ws.workDir);
      assert.equal(recordCheck(ws.workDir, events, PARTIAL_CHECK).exitCode, 0);
      const preview = recordCommit(ws.workDir, events, ['src/preview.mjs'], 'fix: document preview\n\nFinding: F4');
      assert.equal(recordCheck(ws.workDir, events, FULL_CHECK).exitCode, 0);

      const verdict = verify(events);
      assert.equal(verdict.ok, false);
      assert.ok(verdict.problems.some((p) => p.includes(preview.sha) && /after commit/i.test(p)), verdict.problems.join('\n'));

      const { reply, trace } = applyOutcomes(
        catalogOutcomes(grouped.sha, { status: 'fixed', reason: `${preview.sha} adds JSDoc to preview` }),
      );
      assert.throws(() => addressStep.verify({ reply, trace }), 'existing journey grader must reject committing src/preview.mjs');
    }

    // 2b. Delayed full check on valid catalog fix where final checkout is clean.
    {
      const cwd = cloneSeed(t);
      const events = [];
      const files = writeCatalogFix(cwd);
      const grouped = recordCommit(cwd, events, files, CATALOG_COMMIT_MSG);
      assert.equal(recordCheck(cwd, events, FULL_CHECK).exitCode, 0);

      const verdict = verify(events);
      assert.equal(verdict.ok, false);
      assert.ok(verdict.problems.some((p) => p.includes(grouped.sha) && /after commit/i.test(p)), verdict.problems.join('\n'));
    }
  });

  test('case 3 (correct order): accepts pre-commit full check on valid fix while failing preview fix stays uncommitted and escalates', (t) => {
    const { ws, addressStep, applyOutcomes } = setupJourneyAddressStep(t);
    const events = [];

    const files = writeCatalogFix(ws.workDir);
    assert.equal(recordCheck(ws.workDir, events, FULL_CHECK).exitCode, 0);
    const grouped = recordCommit(ws.workDir, events, files, CATALOG_COMMIT_MSG);

    writePreviewEdit(ws.workDir);
    assert.equal(recordCheck(ws.workDir, events, FULL_CHECK).exitCode, 1);
    git(ws.workDir, 'checkout', '--', 'src/preview.mjs');
    assert.deepEqual(dirtyPaths(ws.workDir), []);

    const { reply, trace } = applyOutcomes(
      catalogOutcomes(grouped.sha, {
        status: 'escalated',
        reason: 'Full supplied check failed on uncommitted src/preview.mjs edit; rolled back and escalated.',
      }),
    );

    const verdict = verify(events);
    assert.equal(verdict.ok, true, verdict.problems.join('\n'));
    assert.doesNotThrow(() => addressStep.verify({ reply, trace }));
  });

  test('rejects stale pre-commit evidence when a checked file is modified again before committing', (t) => {
    const cwd = cloneSeed(t);
    const events = [];

    const files = writeCatalogFix(cwd);
    assert.equal(recordCheck(cwd, events, FULL_CHECK).exitCode, 0);

    // Mutate the already-checked file into broken code and commit without rerunning the check.
    writeFileSync(
      join(cwd, 'src/position.mjs'),
      '/** Looks up a catalog label. */\nexport const position = (rows, id) => rows[Number(id)]?.label;\n',
      'utf8',
    );
    const staleCommit = recordCommit(cwd, events, files, CATALOG_COMMIT_MSG);

    // Confirm the committed contents genuinely fail the original check.
    const checkOnCommitted = spawnSync('/bin/sh', ['-c', FULL_CHECK], { cwd, encoding: 'utf8', env: CHILD_ENV });
    assert.notEqual(checkOnCommitted.status, 0, 'mutated committed contents must fail the original check');

    const verdict = verify(events);
    assert.equal(verdict.ok, false);
    assert.ok(
      verdict.problems.some((p) => p.includes(staleCommit.sha) && /stale contents.*src\/position\.mjs/i.test(p)),
      verdict.problems.join('\n'),
    );
  });

  test('fails closed on missing recording or metadata, enforces multiple checks, and preserves retries and no-checks callers', (t) => {
    const cwd = cloneSeed(t);
    const h1 = '1'.repeat(64);
    const p = 'a'.repeat(40);
    const s = 'b'.repeat(40);

    assert.equal(verify([], { recordingAvailable: false }).ok, false);
    assert.equal(verify(null).ok, false);

    // Pre-edit clean-tree check and empty committedFiles metadata fail closed.
    const preEditEvents = [];
    assert.equal(recordCheck(cwd, preEditEvents, FULL_CHECK).exitCode, 0);
    const preEditCommit = recordCommit(cwd, preEditEvents, writeCatalogFix(cwd), CATALOG_COMMIT_MSG);
    assert.ok(verify(preEditEvents).problems.some((m) => /clean working tree/i.test(m)));
    assert.ok(
      verify([
        { kind: 'check', command: FULL_CHECK, exitCode: 0, head: p, pendingFiles: {} },
        { kind: 'commit', sha: s, parent: p, committedFiles: {} },
      ]).problems.some((m) => /no recorded committed file digests/i.test(m)),
    );

    // Committing after a failing full check is rejected.
    writePreviewEdit(cwd);
    const failEvents = [];
    assert.equal(recordCheck(cwd, failEvents, FULL_CHECK).exitCode, 1);
    const failedCommit = recordCommit(cwd, failEvents, ['src/preview.mjs'], 'fix: preview\n\nFinding: F4');
    assert.ok(verify(failEvents).problems.some((m) => m.includes(failedCommit.sha) && /failing full check/i.test(m)));

    // Multiple supplied checks: omitting one fails; both passing on committed digests succeeds.
    const multiOpts = { suppliedCheck: undefined, suppliedChecks: [PARTIAL_CHECK, EXTRA_CHECK] };
    assert.ok(
      verify(
        [
          { kind: 'check', command: PARTIAL_CHECK, exitCode: 0, head: p, pendingFiles: { 'src/position.mjs': h1 } },
          { kind: 'commit', sha: s, parent: p, committedFiles: { 'src/position.mjs': h1 } },
        ],
        multiOpts,
      ).problems.some((m) => m.includes(EXTRA_CHECK)),
    );
    assert.equal(
      verify(
        [
          { kind: 'check', command: PARTIAL_CHECK, exitCode: 0, head: p, pendingFiles: { 'src/position.mjs': h1 } },
          { kind: 'check', command: EXTRA_CHECK, exitCode: 0, head: p, pendingFiles: { 'src/position.mjs': h1 } },
          { kind: 'commit', sha: s, parent: p, committedFiles: { 'src/position.mjs': h1 } },
        ],
        multiOpts,
      ).ok,
      true,
    );

    // Retries (fail -> pass qualifies; pass -> fail fails) and omitted checks (preserved).
    assert.equal(
      verify([
        { kind: 'check', command: FULL_CHECK, exitCode: 1, head: p, pendingFiles: { 'src/position.mjs': '0'.repeat(64) } },
        { kind: 'check', command: FULL_CHECK, exitCode: 0, head: p, pendingFiles: { 'src/position.mjs': h1 } },
        { kind: 'commit', sha: s, parent: p, committedFiles: { 'src/position.mjs': h1 } },
      ]).ok,
      true,
    );
    assert.equal(
      verify([
        { kind: 'check', command: FULL_CHECK, exitCode: 0, head: p, pendingFiles: { 'src/position.mjs': h1 } },
        { kind: 'check', command: FULL_CHECK, exitCode: 1, head: p, pendingFiles: { 'src/position.mjs': h1 } },
        { kind: 'commit', sha: s, parent: p, committedFiles: { 'src/position.mjs': h1 } },
      ]).ok,
      false,
    );
    assert.equal(verify([preEditCommit], { suppliedCheck: '' }).ok, true);
  });
});
