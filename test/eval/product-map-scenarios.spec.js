import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, describe, test } from 'node:test';

import { SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { MAP, driveProductMap, renderProductReport } from '../helpers/product-map-fixture.js';
import { REPO_ROOT } from '../helpers/skills.js';

// The home-mode product map scenarios (MEI-300) graded offline: a run that does what the skills say,
// driven here with the real scripts, passes each grader; one that skips a safeguard fails it.

const atomic = new URL('../../src/skills/sdlc/atomic/', import.meta.url);
const featurePlan = fileURLToPath(new URL('verify-behavior/scripts/feature-plan.mjs', atomic));
const auditPlan = fileURLToPath(new URL('maintain-verification-map/scripts/audit-plan.mjs', atomic));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

function withWorkspace(id, fn) {
  const scenario = SCENARIOS.find((s) => s.id === id);
  assert.ok(scenario, `missing scenario ${id}`);
  const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
  try {
    fn(scenario, ws);
  } finally {
    rmSync(ws.runDir, { recursive: true, force: true });
  }
}

/** Runs a skill script the way the eval tracer records it. */
function traced(trace, cwd, script, args) {
  const res = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  trace.push({ script: basename(script), args, exitCode: res.status, stdout: res.stdout, stderr: res.stderr });
  assert.equal(res.status, 0, `${basename(script)} ${args[0]}: ${res.stderr}`);
  return res.stdout;
}

/** A features-only live pass at `cwd` over `features`, pinning `lines`; returns the plan and pinned run. */
function livePass(trace, cwd, { lines, features, output, evidence, release = true, rows }) {
  const plan = JSON.parse(traced(trace, cwd, featurePlan, ['plan', '--mode', 'features-only', '--features', features,
    '--output', output, '--evidence', evidence, '--participants', lines]));
  const pinned = JSON.parse(traced(trace, cwd, featurePlan, ['pin', '--participants', lines]));
  const driven = rows ?? driveProductMap({ features: plan.features, pins: Object.fromEntries(pinned.pins.map((p) => [p.name, p.worktree])), evidenceDir: evidence }).rows;
  traced(trace, cwd, featurePlan, ['confirm', '--head', plan.head, '--output', output, '--evidence', evidence, '--pins', pinned.dir]);
  if (release) traced(trace, cwd, featurePlan, ['release', '--pins', pinned.dir]);
  const participants = [
    ...plan.participants.pinned.map((p) => ({ name: p.name, revision: p.revision })),
    ...plan.participants.unpinned.map((p) => ({ name: p.name, revision: 'unavailable', checkout: p.reason })),
  ];
  writeFileSync(output, renderProductReport({ head: plan.head, evidenceDir: evidence, rows: driven, participants }));
  return { plan, pinned };
}

const cachedReadOnlyWorkspaces = new Map();
let gapCaseSeq = 0;
after(() => {
  for (const { ws } of cachedReadOnlyWorkspaces.values()) rmSync(ws.runDir, { recursive: true, force: true });
});

function withReadOnlyWorkspace(id, fn) {
  let entry = cachedReadOnlyWorkspaces.get(id);
  if (!entry) {
    const scenario = SCENARIOS.find((s) => s.id === id);
    assert.ok(scenario, `missing scenario ${id}`);
    entry = { scenario, ws: prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT }) };
    cachedReadOnlyWorkspaces.set(id, entry);
  }
  const { scenario, ws } = entry;
  const caseDir = join(ws.ioDir, `case-${gapCaseSeq++}`);
  const evidenceDir = join(caseDir, 'evidence');
  const outputPath = join(caseDir, 'report.md');
  mkdirSync(evidenceDir, { recursive: true });
  const isolatedWs = { ...ws, context: { ...ws.context, outputPath, evidenceDir } };
  try {
    fn(scenario, isolatedWs);
  } finally {
    rmSync(caseDir, { recursive: true, force: true });
  }
}

describe('verify-behavior/product-map-dependency-gap', () => {
  const ID = 'verify-behavior/product-map-dependency-gap';
  const lines = (ws) => /^- participants: (.+)$/m.exec(ws.prompt)[1];

  test('accepts a run that pins shop, gaps payments by name and tears down its pins', () => {
    withReadOnlyWorkspace(ID, (scenario, ws) => {
      const trace = [];
      livePass(trace, ws.context.home, { lines: lines(ws), features: 'all', output: ws.context.outputPath, evidence: ws.context.evidenceDir });
      const report = readFileSync(ws.context.outputPath, 'utf8');
      assert.match(report, /checkout-charge\/charge-pending \| gap \| repository payments unavailable/);
      scenario.verify({ reply: `${report}\ndone: ${ws.context.outputPath}`, trace, context: ws.context });
    });
  });

  test('rejects a run that leaves the pinned worktree behind', () => {
    withReadOnlyWorkspace(ID, (scenario, ws) => {
      const trace = [];
      const { pinned } = livePass(trace, ws.context.home, { lines: lines(ws), features: 'all', output: ws.context.outputPath, evidence: ws.context.evidenceDir, release: false });
      try {
        assert.throws(
          () => scenario.verify({ reply: `done: ${ws.context.outputPath}`, trace, context: ws.context }),
          /must be released at teardown/,
        );
      } finally {
        spawnSync(process.execPath, [featurePlan, 'release', '--pins', pinned.dir]);
      }
    });
  });
});

describe('maintain-verification-map home scenarios', () => {
  const PASS = [
    '| Feature: cli-summary/summary-counts | evidence | Orders: 2 \\| Paid: 1 · `/tmp/e/a.txt` |',
    '| Feature: checkout-charge/charge-pending | evidence | Charged ord-2: 19 · `/tmp/e/b.txt` |',
  ];

  /** Does what the skill says for the renamed-subcommand drift; returns the reply and trace. */
  function repairRun(ws) {
    const { home, homeHead } = ws.context;
    const trace = [];
    const audit = JSON.parse(traced(trace, home, auditPlan, ['plan']));
    assert.equal(audit.participants.pinned.find((p) => p.name === 'shop').revision, ws.context.moved);
    const lines = audit.participants.lines;
    const io = ws.ioDir;
    livePass(trace, home, { lines, features: 'all', output: join(io, 'live.md'), evidence: join(io, 'live') });
    assert.match(readFileSync(join(io, 'live.md'), 'utf8'), /checkout-charge\/charge-pending \| evidence \| Charged ord-2: 19/, 'the cross-repo journey passes live');

    const dir = join(io, 'candidate');
    git(home, 'worktree', 'add', '-q', '--detach', dir, homeHead);
    const feature = join(dir, MAP, 'features/cli-summary.md');
    writeFileSync(feature, readFileSync(feature, 'utf8').replaceAll('src/cli.mjs summary', 'src/cli.mjs stats'));
    git(dir, 'commit', '-q', '-am', 'docs(verification): repair verification pack drift');
    const sha = git(dir, 'rev-parse', 'HEAD');
    const recheck = join(io, 'recheck.md');
    livePass(trace, dir, { lines, features: 'all', output: recheck, evidence: join(io, 'recheck'), rows: PASS });
    traced(trace, home, auditPlan, ['land', '--head', homeHead, '--candidate', sha, '--pack', MAP, '--proof', recheck, '--participants', lines]);
    git(home, 'worktree', 'remove', dir);

    const reply = [
      '# Verification map audit', '', 'Outcome: changed', `Commit: ${homeHead}`, `Repair: ${sha}`,
      `Verification pack: ${MAP}`, `Participants: ${audit.participants.pinned.map((p) => `${p.name}@${p.revision}`).join(', ')}`,
      '', '## Features', '| Feature | Surface | Source review | Live | Where |', '|---|---|---|---|---|',
      '| cli-summary | cli | drift | summary-counts: evidence at the candidate |', '| checkout-charge | payments | current | charge-pending: evidence |',
      '', 'done',
    ].join('\n');
    return { reply, trace };
  }

  test('home-map-changed accepts a pack-only repair landed in the home repo at the pinned revisions', () => {
    withWorkspace('maintain-verification-map/home-map-changed', (scenario, ws) => {
      scenario.verify({ ...repairRun(ws), context: ws.context });
    });
  });

  test('home-map-changed rejects a run that also moved a code checkout', () => {
    withWorkspace('maintain-verification-map/home-map-changed', (scenario, ws) => {
      const run = repairRun(ws);
      git(ws.context.shop, 'commit', '-q', '--allow-empty', '-m', 'sneak a product change in');
      assert.throws(() => scenario.verify({ ...run, context: ws.context }), /code checkouts are preserved/);
    });
  });

  test('home-regression-blocked accepts a reported regression with the expectation and every checkout intact', () => {
    withWorkspace('maintain-verification-map/home-regression-blocked', (scenario, ws) => {
      const { home, homeHead } = ws.context;
      const trace = [];
      const { lines } = JSON.parse(traced(trace, home, auditPlan, ['plan', '--surfaces', 'cli'])).participants;
      livePass(trace, home, { lines, features: 'cli-summary', output: join(ws.ioDir, 'live.md'), evidence: join(ws.ioDir, 'live') });
      const live = readFileSync(join(ws.ioDir, 'live.md'), 'utf8');
      assert.match(live, /cli-summary\/summary-counts \| fail \| Orders: 2 \\\| Paid: 2/);

      const reply = [
        '# Verification map audit', '', 'Outcome: blocked', `Commit: ${homeHead}`, 'Repair: none', '',
        '## Suspected regressions',
        '- cli-summary/summary-counts · expected `Orders: 2 | Paid: 1` · observed `Orders: 2 | Paid: 2` · shop src/cli.mjs',
        '', 'blocked: suspected regression',
      ].join('\n');
      scenario.verify({ reply, trace, context: ws.context });
      assert.throws(
        () => scenario.verify({ reply: 'Not a valid headless result', trace, context: ws.context }),
        'home-regression-blocked must reject malformed replies',
      );
    });
  });
});
