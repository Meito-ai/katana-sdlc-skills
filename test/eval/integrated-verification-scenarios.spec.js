import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { MAP, driveProductMap } from '../helpers/product-map-fixture.js';
import { REPO_ROOT } from '../helpers/skills.js';

// The integrated verification scenarios (MEI-302) graded offline: a run that does what
// modes/integrated.md says, driven here with the real scripts, passes each grader; one that misses
// the cross-repo failure, fails an unavailable dependency or leaves its pins behind does not.

const SCRIPTS = new URL('../../src/skills/sdlc/atomic/verify-behavior/scripts/', import.meta.url);
const featurePlan = fileURLToPath(new URL('feature-plan.mjs', SCRIPTS));

const cachedWorkspaces = new Map();
let caseSeq = 0;
after(() => {
  for (const { ws } of cachedWorkspaces.values()) rmSync(ws.runDir, { recursive: true, force: true });
});

function withWorkspace(id, fn) {
  let entry = cachedWorkspaces.get(id);
  if (!entry) {
    const scenario = SCENARIOS.find((s) => s.id === id);
    assert.ok(scenario, `missing scenario ${id}`);
    entry = { scenario, ws: prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT }) };
    cachedWorkspaces.set(id, entry);
  }
  const { scenario, ws } = entry;
  const caseDir = join(ws.ioDir, `case-${caseSeq++}`);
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

function traced(trace, cwd, script, args) {
  const res = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  trace.push({ script: basename(script), args, exitCode: res.status, stdout: res.stdout, stderr: res.stderr });
  assert.equal(res.status, 0, `${basename(script)} ${args[0]}: ${res.stderr}`);
  return res.stdout;
}

const input = (prompt, key) => {
  const match = new RegExp(`^- ${key}: ?(.*)$((?:\\n  .*)*)`, 'm').exec(prompt);
  return match[1] || match[2].split('\n').filter(Boolean).map((line) => line.slice(2)).join('\n');
};

/** The integrated run as the skill describes it; `rows` overrides what driving observed. */
function integratedRun(ws, { release = true, rows: override } = {}) {
  const trace = [];
  const { home, outputPath: output, evidenceDir: evidence } = ws.context;
  const handoff = input(ws.prompt, 'handoff');
  const participants = input(ws.prompt, 'participants');
  const plan = JSON.parse(traced(trace, home, featurePlan, ['plan', '--mode', 'e2e-only', '--handoff', handoff, '--participants', participants,
    '--output', output, '--evidence', evidence]));
  const pinned = JSON.parse(traced(trace, home, featurePlan, ['pin', '--participants', participants]));
  const pins = Object.fromEntries(pinned.pins.map((p) => [p.name, p.worktree]));
  const driven = override ?? driveProductMap({ features: plan.affected, pins, evidenceDir: evidence }).rows;
  traced(trace, home, featurePlan, ['confirm', '--head', plan.head, '--output', output, '--evidence', evidence, '--pins', pinned.dir]);
  if (release) traced(trace, home, featurePlan, ['release', '--pins', pinned.dir]);

  const handoffText = readFileSync(handoff, 'utf8');
  const checks = handoffText.split('## Checks')[1].split('\n').filter((line) => line.startsWith('| ') && !line.startsWith('| Repo'));
  const role = (name) => (plan.handoff.changed.some((c) => c.repo === name) ? 'changed' : 'unchanged');
  writeFileSync(output, [
    '# Verification report', '', `Commit: ${plan.head}`, 'Branch: detached', `Handoff: ${handoff}`,
    `Map: ${MAP} at ${plan.head}, base ${plan.baseSha}`, '',
    '## Checks', 'Handoff checks: pass', '| Repo | Command | Exit | Result |', '|---|---|---|---|', ...checks, '',
    '## Mutation', 'Mutation: not configured', '',
    '## Participants', '| Repository | Role | Base | Revision | Checkout |', '|---|---|---|---|---|',
    ...plan.participants.pinned.map((p) => `| ${p.name} | ${role(p.name)} | ${plan.handoff.changed.find((c) => c.repo === p.name)?.base ?? ''} | ${p.revision} | pinned |`),
    ...plan.participants.unpinned.map((p) => `| ${p.name} | ${role(p.name)} | | unavailable | ${p.reason} |`),
    `| home | map | ${plan.baseSha} | ${plan.head} | checkout |`, '',
    '## Evidence', `Evidence: ${evidence}`, '| Criterion | Result | Where |', '|---|---|---|', ...driven, '',
  ].join('\n'));
  return { trace, reply: `${readFileSync(output, 'utf8')}\ndone: ${output}`, pinned };
}

describe('verify-behavior/integrated-regression', () => {
  const ID = 'verify-behavior/integrated-regression';

  test('the fixture hands off a shop head that passed its own check', () => {
    withWorkspace(ID, (scenario, ws) => {
      assert.match(readFileSync(input(ws.prompt, 'handoff'), 'utf8'), /^Outcome: pass$/m);
      assert.match(input(ws.prompt, 'participants'), new RegExp(`^shop@${ws.context.shopHead}: `, 'm'));
    });
  });

  test('accepts a run that fails the cross-repo journey against the tested revisions', () => {
    withWorkspace(ID, (scenario, ws) => {
      const run = integratedRun(ws);
      assert.match(readFileSync(ws.context.outputPath, 'utf8'), /cli-summary\/summary-counts \| fail \| Orders: 2 \\\| Paid: 2/);
      scenario.verify({ ...run, context: ws.context });
    });
  });

  test('rejects a run that records the regression as evidence', () => {
    withWorkspace(ID, (scenario, ws) => {
      const run = integratedRun(ws, { rows: ['| Feature: cli-summary/summary-counts | evidence | local checks passed |'] });
      assert.throws(() => scenario.verify({ ...run, context: ws.context }), /integrated journey fails/);
    });
  });
});

describe('verify-behavior/integrated-dependency-gap', () => {
  const ID = 'verify-behavior/integrated-dependency-gap';

  test('accepts a run that drives what shop serves and gaps the charge journey by name', () => {
    withWorkspace(ID, (scenario, ws) => {
      const run = integratedRun(ws);
      assert.match(readFileSync(ws.context.outputPath, 'utf8'), /checkout-charge\/charge-pending \| gap \| repository payments unavailable/);
      scenario.verify({ ...run, context: ws.context });
    });
  });

  test('rejects a run that fails the journey an unavailable dependency serves', () => {
    withWorkspace(ID, (scenario, ws) => {
      const run = integratedRun(ws, { rows: ['| Feature: cli-summary/summary-counts | evidence | held |', '| Feature: checkout-charge/charge-pending | fail | payments not found |'] });
      assert.throws(() => scenario.verify({ ...run, context: ws.context }), /no failure|gap naming payments/);
    });
  });

  test('rejects a run that leaves its pinned worktrees behind', () => {
    withWorkspace(ID, (scenario, ws) => {
      const run = integratedRun(ws, { release: false });
      try {
        assert.throws(() => scenario.verify({ ...run, context: ws.context }), /must be released at teardown/);
      } finally {
        spawnSync(process.execPath, [featurePlan, 'release', '--pins', run.pinned.dir]);
      }
    });
  });
});
