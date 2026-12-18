import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  AC_WARNING_THRESHOLD,
  DEFAULT_GRANULARITY,
  EXECUTION_PLAN_HEADING,
  EXECUTION_PLAN_MARKER,
  checkAcAdvisory,
  checkFeasibility,
  orderBatch,
  reconcileChildren,
  renderExecutionPlan,
  stripBatchPrefix,
  upsertExecutionPlan,
  validateExecutionPlan,
  validateSizing,
} from '../../src/skills/sdlc/flows/slice-spec/scripts/execution-plan.mjs';
import { parseWsjfBlock, renderWsjfBlock, upsertWsjfSection } from '../../src/skills/sdlc/atomic/wsjf/scripts/wsjf.mjs';

const SCRIPT = fileURLToPath(
  new URL('../../src/skills/sdlc/flows/slice-spec/scripts/execution-plan.mjs', import.meta.url),
);

function runCli(args, { stdin } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [SCRIPT, ...args], {
      input: stdin,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    return { exitCode: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      exitCode: error.status ?? 1,
      stdout: error.stdout?.toString() ?? '',
      stderr: error.stderr?.toString() ?? '',
    };
  }
}

describe('validateSizing and checkFeasibility (MEI-312 AC1-AC5)', () => {
  test('defaults granularity to balanced and allows omitting max-new', () => {
    assert.deepEqual(validateSizing({}), {
      ok: true,
      granularity: DEFAULT_GRANULARITY,
      maxNew: null,
    });
    assert.deepEqual(validateSizing({ granularity: 'FINE', maxNew: 'none' }), {
      ok: true,
      granularity: 'fine',
      maxNew: null,
    });
    assert.deepEqual(validateSizing({ granularity: 'coarse', maxNew: '3' }), {
      ok: true,
      granularity: 'coarse',
      maxNew: 3,
    });
  });

  test('rejects invalid granularities and non-positive or non-whole-number caps', () => {
    for (const bad of ['0', '-1', '2.5', 'few', '1e2', 0, -3, 1.5, NaN]) {
      const result = validateSizing({ maxNew: bad });
      assert.equal(result.ok, false, `expected ${String(bad)} to be invalid`);
      assert.ok(result.errors.some((e) => /positive whole number/i.test(e)));
    }
    const badGran = validateSizing({ granularity: 'tiny' });
    assert.equal(badGran.ok, false);
    assert.ok(badGran.errors.some((e) => /fine|balanced|coarse/i.test(e)));
  });

  test('applies positive cap only to new tickets and ignores existing children (AC3, AC4)', () => {
    // 2 existing children + 3 new slices with cap 3 -> feasible
    const feasible = checkFeasibility({ maxNew: 3, proposedNewCount: 3, existingChildrenCount: 2 });
    assert.equal(feasible.ok, true);
    assert.equal(feasible.feasible, true);

    // 2 existing children + 4 new slices with cap 3 -> infeasible, smallest feasible is 4
    const infeasible = checkFeasibility({ maxNew: 3, proposedNewCount: 4, existingChildrenCount: 2 });
    assert.equal(infeasible.ok, true);
    assert.equal(infeasible.feasible, false);
    assert.equal(infeasible.requested, 3);
    assert.equal(infeasible.smallestFeasible, 4);
    assert.match(infeasible.reason, /4/);

    // No cap -> always feasible
    const uncapped = checkFeasibility({ maxNew: null, proposedNewCount: 8, existingChildrenCount: 2 });
    assert.equal(uncapped.ok, true);
    assert.equal(uncapped.feasible, true);
  });
});

describe('orderBatch (MEI-312 AC6, AC7, AC9)', () => {
  test('orders dependencies first and sorts scored available tickets by descending WSJF', () => {
    const result = orderBatch({
      tickets: [
        { ref: 'T1', title: 'Export endpoint', blockedBy: [], wsjf: 2.0, column: 'ready' },
        { ref: 'T2', title: 'Export UI button', blockedBy: ['T1'], wsjf: 5.0, column: 'ready' },
        { ref: 'T3', title: 'Audit trail', blockedBy: [], wsjf: 4.5, column: 'ready' },
      ],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(
      result.ordered.map((t) => t.ref),
      ['T3', 'T1', 'T2'],
    );
    assert.deepEqual(
      result.ordered.map((t) => t.prefixedTitle),
      ['1/3 · Audit trail', '2/3 · Export endpoint', '3/3 · Export UI button'],
    );
  });

  test('keeps unscored ticket positions and WSJF ties in approved order (AC6)', () => {
    const result = orderBatch({
      tickets: [
        { ref: 'U0', title: 'Prefactoring schema', blockedBy: [], wsjf: null },
        { ref: 'S1', title: 'Low score feature', blockedBy: [], wsjf: 1.5 },
        { ref: 'U2', title: 'Unscored task', blockedBy: [], wsjf: null },
        { ref: 'S3', title: 'High tie A', blockedBy: [], wsjf: 4.0 },
        { ref: 'S4', title: 'High tie B', blockedBy: [], wsjf: 4.0 },
      ],
    });
    assert.equal(result.ok, true);
    // Unscored U0 stays at index 0, U2 stays at index 2; scored slots (1, 3, 4) fill with S3, S4 (tie kept in approved order), S1.
    assert.deepEqual(
      result.ordered.map((t) => t.ref),
      ['U0', 'S3', 'U2', 'S4', 'S1'],
    );
  });

  test('combines dependencies with mixed scored and unscored tickets without shifting unscored positions', () => {
    const result = orderBatch({
      tickets: [
        { ref: 'U0', title: 'Prep helper', blockedBy: [], wsjf: null },
        { ref: 'S1', title: 'Small feature', blockedBy: [], wsjf: 1.0 },
        { ref: 'U2', title: 'Docs cleanup', blockedBy: [], wsjf: null },
        { ref: 'S3', title: 'High feature after prep', blockedBy: ['U0'], wsjf: 5.0 },
        { ref: 'S4', title: 'Medium feature', blockedBy: [], wsjf: 3.0 },
      ],
    });
    assert.equal(result.ok, true);
    // U0 (slot 0) goes first and unlocks S3 (5.0). Scored slots available: 1, 3, 4 -> S3 takes slot 1.
    // Then U2 stays at slot 2, followed by S4 (3.0) at slot 3, then S1 (1.0) at slot 4.
    assert.deepEqual(
      result.ordered.map((t) => t.ref),
      ['U0', 'S3', 'U2', 'S4', 'S1'],
    );
  });

  test('preserves approved order when WSJF scoring is skipped or all tickets are unscored', () => {
    const result = orderBatch({
      tickets: [
        { ref: 'A', title: 'First', blockedBy: [] },
        { ref: 'B', title: 'Second', blockedBy: ['C'] },
        { ref: 'C', title: 'Third', blockedBy: [] },
      ],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(
      result.ordered.map((t) => t.ref),
      ['A', 'C', 'B'],
    );
  });

  test('resolves blockers pointing to existing children and does not count existing children in N (AC3, AC7)', () => {
    const result = orderBatch({
      existingChildren: [
        { id: 'MEI-101', title: 'Existing foundation' },
        { id: 'MEI-102', title: 'Existing schema' },
      ],
      tickets: [
        { ref: 'N1', title: '1/2 · API handler', blockedBy: ['MEI-101'], wsjf: 3.0, column: 'ready' },
        { ref: 'N2', title: 'UI screen', blockedBy: ['N1', 'MEI-102'], wsjf: 4.0, column: 'needs-ui-design' },
      ],
    });
    assert.equal(result.ok, true);
    assert.equal(result.total, 2);
    // Strips existing n/N prefix so it never double-prefixes
    assert.deepEqual(
      result.ordered.map((t) => t.prefixedTitle),
      ['1/2 · API handler', '2/2 · UI screen'],
    );
    assert.deepEqual(result.ordered[0].externalChildBlockers, ['MEI-101']);
    assert.deepEqual(result.ordered[1].externalChildBlockers, ['MEI-102']);
    assert.deepEqual(Object.keys(result.byColumn).sort(), ['needs-ui-design', 'ready']);
  });

  test('strips pre-existing batch prefixes cleanly', () => {
    assert.equal(stripBatchPrefix('3/5 · Monitoring'), 'Monitoring');
    assert.equal(stripBatchPrefix('Plain title'), 'Plain title');
  });

  test('resolves explicit non-sequential numeric refs without colliding with 1-based positions', () => {
    const result = orderBatch({
      tickets: [
        { ref: '1', title: 'First slice', blockedBy: [] },
        { ref: '3', title: 'Third slice', blockedBy: ['1'] },
        { ref: '4', title: 'Fourth slice', blockedBy: ['3'] },
      ],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(
      result.ordered.map((t) => t.ref),
      ['1', '3', '4'],
    );
  });

  test('resolves title-based blockers cleanly on rerun when live existingChildren already holds a partially created batch ticket', () => {
    const result = orderBatch({
      existingChildren: [
        { id: 'MEI-313', title: '1/3 · Publication', blockedBy: [] },
      ],
      tickets: [
        { ref: 'T1', title: 'Publication', blockedBy: [] },
        { ref: 'T2', title: 'Monitoring', blockedBy: ['Publication'] },
        { ref: 'T3', title: 'Repairs', blockedBy: ['Monitoring'] },
      ],
    });
    assert.equal(result.ok, true);
    assert.deepEqual(
      result.ordered.map((t) => t.ref),
      ['T1', 'T2', 'T3'],
    );
  });

  test('detects dependency cycles and identifies affected tickets before writing (AC9)', () => {
    const result = orderBatch({
      tickets: [
        { ref: 'A', title: 'Alpha', blockedBy: ['B'] },
        { ref: 'B', title: 'Beta', blockedBy: ['A'] },
        { ref: 'C', title: 'Gamma', blockedBy: ['B'] },
        { ref: 'D', title: 'Delta', blockedBy: [] },
      ],
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'cycle');
    assert.ok(result.cycles.length >= 1);
    assert.deepEqual(result.affected.map((item) => item.ref).sort(), ['A', 'B', 'C']);
  });

  test('detects self-dependency as a cycle (AC9)', () => {
    const result = orderBatch({
      tickets: [{ ref: 'A', title: 'Self blocker', blockedBy: ['A'] }],
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'cycle');
    assert.deepEqual(result.affected.map((item) => item.ref), ['A']);
  });

  test('detects unresolved blocker references and pauses before writing (AC9)', () => {
    const result = orderBatch({
      tickets: [
        { ref: 'A', title: 'Valid ticket', blockedBy: [] },
        { ref: 'B', title: 'Broken dep', blockedBy: ['MEI-999'] },
      ],
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'unresolved');
    assert.equal(result.unresolved.length, 1);
    assert.equal(result.unresolved[0].blocker, 'MEI-999');
    assert.deepEqual(result.affected.map((item) => item.ref), ['B']);
  });
});

describe('reconcileChildren (MEI-312 AC10)', () => {
  test('reconciles partially published batch on rerun without recreating completed tickets', () => {
    const ordered = orderBatch({
      tickets: [
        { ref: 'T1', title: 'Publication', blockedBy: [] },
        { ref: 'T2', title: 'Assessment', blockedBy: [] },
        { ref: 'T3', title: 'Monitoring', blockedBy: ['T1', 'T2'] },
        { ref: 'T4', title: 'Repairs', blockedBy: ['T3'] },
      ],
    }).ordered;

    const reconciled = reconcileChildren({
      orderedBatch: ordered,
      existingChildren: [
        { id: 'MEI-313', title: '1/4 · Publication', blockedBy: [] },
        { id: 'MEI-314', title: '2/4 · Assessment', blockedBy: [] },
      ],
    });

    assert.equal(reconciled.ok, true);
    assert.deepEqual(
      reconciled.completed.map((c) => c.id),
      ['MEI-313', 'MEI-314'],
    );
    assert.deepEqual(
      reconciled.pending.map((p) => p.prefixedTitle),
      ['3/4 · Monitoring', '4/4 · Repairs'],
    );
    // Monitoring's blockers resolve directly to the real IDs of already-published tickets!
    assert.deepEqual(reconciled.pending[0].resolvedBlockers, [
      { kind: 'published', id: 'MEI-313', ref: 'T1' },
      { kind: 'published', id: 'MEI-314', ref: 'T2' },
    ]);
    assert.deepEqual(reconciled.pending[1].resolvedBlockers, [
      { kind: 'pending', ref: 'T3', prefixedTitle: '3/4 · Monitoring' },
    ]);
  });

  test('pauses when a planned ticket ambiguously matches multiple existing children', () => {
    const ordered = orderBatch({
      tickets: [{ ref: 'T1', title: 'Monitoring', blockedBy: [] }],
    }).ordered;

    const reconciled = reconcileChildren({
      orderedBatch: ordered,
      existingChildren: [
        { id: 'MEI-401', title: '1/2 · Monitoring' },
        { id: 'MEI-402', title: 'Monitoring' },
      ],
    });

    assert.equal(reconciled.ok, false);
    assert.equal(reconciled.reason, 'ambiguous-match');
    assert.equal(reconciled.affected.length, 1);
  });
});

describe('renderExecutionPlan, upsertExecutionPlan and validateExecutionPlan (MEI-312 AC8 & Artifact lifecycle)', () => {
  const sampleChildren = [
    { id: 'MEI-313', title: '1/5 · Publish verified PRs ready for review', blockedBy: [] },
    { id: 'MEI-314', title: '2/5 · Diagnose an existing PR on GitHub or GitLab', blockedBy: [] },
    { id: 'MEI-315', title: '3/5 · Automatically hand off and monitor published PRs', blockedBy: ['MEI-313', 'MEI-314'] },
    { id: 'MEI-316', title: '4/5 · Repair CI failures, bot findings and conflicts', blockedBy: ['MEI-315'] },
    { id: 'MEI-317', title: '5/5 · Recover safely after external pushes', blockedBy: ['MEI-316'] },
  ];

  test('renders a Mermaid flowchart LR with real IDs, short titles, direct edges and parallel independent tickets', () => {
    const section = renderExecutionPlan(sampleChildren);
    assert.ok(section.startsWith(`${EXECUTION_PLAN_HEADING}\n\n${EXECUTION_PLAN_MARKER}\n`));
    assert.match(section, /```mermaid\nflowchart LR\n/);
    assert.match(section, /MEI_313\["MEI-313 · /);
    assert.match(section, /MEI_314\["MEI-314 · /);
    assert.match(section, /MEI_313 --> MEI_315/);
    assert.match(section, /MEI_314 --> MEI_315/);
    assert.match(section, /MEI_315 --> MEI_316/);
    assert.match(section, /MEI_316 --> MEI_317/);
    // Independent tickets MEI-313 and MEI-314 must NOT have an artificial edge between them
    assert.doesNotMatch(section, /MEI_313 --> MEI_314/);
    assert.doesNotMatch(section, /MEI_314 --> MEI_313/);
  });

  test('includes isolated independent children and safely escapes quotes and GitHub # IDs', () => {
    const section = renderExecutionPlan([
      { id: '#10', title: 'Add "quoted" export', blockedBy: [] },
      { id: '#11', title: 'Independent cleanup', blockedBy: [] },
    ]);
    assert.match(section, /#10 · Add 'quoted' export/);
    assert.match(section, /#11 · Independent cleanup/);
    const mermaidBody = section.match(/```mermaid\n([\s\S]*?)```/)?.[1] ?? '';
    assert.doesNotMatch(mermaidBody, /-->/);
  });

  test('inserts before ## WSJF or # Spec, replaces only ## Execution plan on rerun, and preserves WSJF & PRD parsing', () => {
    const wsjfScores = { bv: 3, rroe: 2, tc: 1, size: 2, scored: '2026-12-16' };
    const wsjfBlock = renderWsjfBlock(wsjfScores);
    const epicBody = [
      '## Goal',
      '',
      'Ship automated PR handoff.',
      '',
      wsjfBlock,
      '',
      '# Spec',
      '',
      '## Problem',
      '',
      '```markdown',
      '## WSJF',
      '# Spec',
      '```',
      '',
      '## Requirements',
      '- R1: Publish ready PRs.',
    ].join('\n');

    const withPlan = upsertExecutionPlan(epicBody, sampleChildren);
    const planIdx = withPlan.indexOf('## Execution plan');
    const wsjfIdx = withPlan.indexOf('## WSJF');
    const specIdx = withPlan.indexOf('# Spec');
    assert.ok(planIdx > 0 && planIdx < wsjfIdx && wsjfIdx < specIdx, 'must insert before ## WSJF and # Spec');

    // WSJF parser still reads the exact scores!
    assert.deepEqual(parseWsjfBlock(withPlan), wsjfScores);

    // WSJF upsert still preserves ## Execution plan and # Spec!
    const afterWsjfUpsert = upsertWsjfSection(withPlan, { ...wsjfScores, size: 3 });
    assert.ok(afterWsjfUpsert.includes('## Execution plan'));
    assert.ok(afterWsjfUpsert.includes('# Spec'));
    assert.equal(parseWsjfBlock(afterWsjfUpsert).size, 3);

    // Rerunning upsertExecutionPlan replaces ONLY ## Execution plan
    const updatedChildren = [
      ...sampleChildren,
      { id: 'MEI-330', title: 'Follow-up recovery check', blockedBy: ['MEI-317'] },
    ];
    const refreshed = upsertExecutionPlan(withPlan, updatedChildren);
    assert.equal(refreshed.match(/^## Execution plan$/gm)?.length, 1);
    assert.match(refreshed, /MEI_317 --> MEI_330/);
    assert.deepEqual(parseWsjfBlock(refreshed), wsjfScores);
    assert.ok(refreshed.includes('- R1: Publish ready PRs.'));
  });

  test('inserts before # Spec when ## WSJF is absent, and appends when neither is present', () => {
    const onlySpec = '## Goal\n\nSummary.\n\n# Spec\n\n## Requirements\n- R1\n';
    const withSpec = upsertExecutionPlan(onlySpec, sampleChildren.slice(0, 2));
    assert.ok(withSpec.indexOf('## Execution plan') < withSpec.indexOf('# Spec'));

    const plainCard = '## Goal\n\nSummary.\n';
    const appended = upsertExecutionPlan(plainCard, sampleChildren.slice(0, 2));
    assert.ok(appended.indexOf('## Goal') < appended.indexOf('## Execution plan'));
  });

  test('ignores a ## Execution plan heading inside the embedded # Spec PRD', () => {
    const epicWithPrdPlan = [
      '## Goal',
      '',
      'Summary.',
      '',
      '## WSJF',
      '',
      '<!-- katana:wsjf:v1 -->',
      '| BV | RR/OE | TC | CoD | Size | WSJF | Scored |',
      '|---|---|---|---|---|---|---|',
      '| 3 | 2 | 1 | 5 | 2 | 2.5 | 2026-12-16 |',
      '',
      '# Spec',
      '',
      '## Execution plan',
      '',
      'Author prose inside the PRD describing rollout phases.',
    ].join('\n');

    // Before upsert, validate must report missingSection (must NOT read the PRD's ## Execution plan!)
    const beforeValidation = validateExecutionPlan(epicWithPrdPlan, sampleChildren.slice(0, 2));
    assert.equal(beforeValidation.valid, false);
    assert.equal(beforeValidation.missingSection, true);

    // Upsert must insert a new ## Execution plan before ## WSJF and leave the PRD section intact!
    const updated = upsertExecutionPlan(epicWithPrdPlan, sampleChildren.slice(0, 2));
    assert.ok(updated.indexOf('## Execution plan') < updated.indexOf('## WSJF'));
    assert.ok(updated.includes('Author prose inside the PRD describing rollout phases.'));
    assert.equal(validateExecutionPlan(updated, sampleChildren.slice(0, 2)).valid, true);
  });

  test('validates execution plan against published children and detects drift', () => {
    const epicBody = upsertExecutionPlan('## Goal\n\nTest.\n', sampleChildren);
    const clean = validateExecutionPlan(epicBody, sampleChildren);
    assert.equal(clean.valid, true);
    assert.deepEqual(clean.drift, []);

    // Live children gained MEI-330 and dropped an edge -> drift detected
    const liveWithDrift = [
      ...sampleChildren.slice(0, 4),
      { id: 'MEI-317', title: '5/5 · Recover safely', blockedBy: ['MEI-315'] },
      { id: 'MEI-330', title: 'New child', blockedBy: ['MEI-317'] },
    ];
    const drifted = validateExecutionPlan(epicBody, liveWithDrift);
    assert.equal(drifted.valid, false);
    assert.deepEqual(drifted.missingIds, ['MEI-330']);
    assert.ok(drifted.missingEdges.includes('MEI-315 -> MEI-317'));
    assert.ok(drifted.extraEdges.includes('MEI-316 -> MEI-317'));
  });
});

describe('execution-plan.mjs CLI', () => {
  test('supports sizing, order, reconcile, upsert, and validate subcommands', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-exec-plan-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));

    // sizing
    const okSizing = runCli(['sizing', '--granularity', 'coarse', '--max-new', '3', '--proposed', '3', '--existing', '2']);
    assert.equal(okSizing.exitCode, 0);
    assert.equal(JSON.parse(okSizing.stdout).feasible, true);

    const badSizing = runCli(['sizing', '--max-new', '0']);
    assert.equal(badSizing.exitCode, 1);

    // order via stdin
    const orderPayload = JSON.stringify({
      tickets: [
        { ref: 'T1', title: 'First', blockedBy: [], wsjf: 2.0 },
        { ref: 'T2', title: 'Second', blockedBy: ['T1'], wsjf: 5.0 },
      ],
    });
    const orderRes = runCli(['order'], { stdin: orderPayload });
    assert.equal(orderRes.exitCode, 0);
    assert.deepEqual(
      JSON.parse(orderRes.stdout).ordered.map((x) => x.prefixedTitle),
      ['1/2 · First', '2/2 · Second'],
    );

    // cycle exits 1 with structured JSON
    const cycleRes = runCli(['order'], {
      stdin: JSON.stringify({
        tickets: [
          { ref: 'A', title: 'A', blockedBy: ['B'] },
          { ref: 'B', title: 'B', blockedBy: ['A'] },
        ],
      }),
    });
    assert.equal(cycleRes.exitCode, 1);

    // upsert & validate via files
    const descFile = join(dir, 'epic.md');
    const childrenFile = join(dir, 'children.json');
    writeFileSync(descFile, '## Goal\n\nShip it.\n\n# Spec\n\n- R1\n', 'utf8');
    writeFileSync(
      childrenFile,
      JSON.stringify([
        { id: 'MEI-1', title: '1/2 · First', blockedBy: [] },
        { id: 'MEI-2', title: '2/2 · Second', blockedBy: ['MEI-1'] },
      ]),
      'utf8',
    );
    const upserted = runCli(['upsert', '--description', descFile, '--children', childrenFile]);
    assert.equal(upserted.exitCode, 0);
    writeFileSync(descFile, upserted.stdout, 'utf8');

    const validated = runCli(['validate', '--description', descFile, '--children', childrenFile]);
    assert.equal(validated.exitCode, 0);
    assert.equal(JSON.parse(validated.stdout).valid, true);
  });
});

describe('MEI-335 AC4-AC5: AC-count advisory and revised-cap feasibility', () => {
  test('AC4: 10 or fewer ACs emit no count warning; 11+ ACs flag advisory keep vs split recommendations', () => {
    assert.equal(AC_WARNING_THRESHOLD, 11);

    const noWarn = checkAcAdvisory([
      { ref: 'S1', title: 'Decline and verification sequence', estimatedAcs: 10 },
    ]);
    assert.equal(noWarn.ok, true);
    assert.equal(noWarn.warnings.length, 0);
    assert.equal(noWarn.slices[0].flagged, false);

    const keepTogether = checkAcAdvisory([
      {
        ref: 'S1',
        title: 'Preserve blockers across decline and verification',
        estimatedAcs: 11,
        behaviors: ['decline-then-verification-fail sequence'],
        singleSessionVerifiable: true,
        recommendation: 'keep',
        reason: 'All 11 criteria exercise variations of the same decline and verification sequence in one test suite.',
      },
    ]);
    assert.equal(keepTogether.ok, true);
    assert.equal(keepTogether.warnings.length, 1);
    assert.equal(keepTogether.warnings[0].recommendation, 'keep');
    assert.equal(keepTogether.warnings[0].advisoryOnly, true);

    const splitRecommended = checkAcAdvisory([
      {
        ref: 'S2',
        title: 'Decline blockers and interrupted push recovery',
        estimatedAcs: 11,
        behaviors: ['displaying blockers after a decline', 'recovering an interrupted push'],
        singleSessionVerifiable: false,
        recommendation: 'split',
        splitProposal: [
          { title: 'Display blockers after decline', criteria: ['AC1-AC6'] },
          { title: 'Recover interrupted push', criteria: ['AC7-AC11'] },
        ],
        reason: 'Two independent lifecycles can be built and verified separately in one session each.',
      },
    ]);
    assert.equal(splitRecommended.ok, true);
    assert.equal(splitRecommended.warnings.length, 1);
    assert.equal(splitRecommended.warnings[0].recommendation, 'split');
    assert.equal(splitRecommended.warnings[0].splitProposal.length, 2);
    assert.equal(splitRecommended.warnings[0].advisoryOnly, true);

    // Split without concrete criteria moves or missing behaviors/reason fails validation
    const invalidSplit = checkAcAdvisory([
      {
        ref: 'S3',
        title: 'Oversized without split detail',
        estimatedAcs: 12,
        behaviors: ['behavior A', 'behavior B'],
        singleSessionVerifiable: false,
        recommendation: 'split',
        reason: 'Too big',
      },
    ]);
    assert.equal(invalidSplit.ok, false);
    assert.match(invalidSplit.errors.join(' '), /splitProposal|criteria/i);
  });

  test('AC4-AC5 CLI: ac-check and revised breakdown sizing cap-infeasibility leave existing children unchanged', () => {
    const acRes = runCli(['ac-check'], {
      stdin: JSON.stringify([
        { ref: 'S1', title: 'Ten ACs', estimatedAcs: 10 },
        {
          ref: 'S2',
          title: 'Eleven ACs cohesive',
          estimatedAcs: 11,
          behaviors: ['decline-verification ordering'],
          singleSessionVerifiable: true,
          recommendation: 'keep',
          reason: 'One interacting sequence tested together.',
        },
      ]),
    });
    assert.equal(acRes.exitCode, 0, acRes.stderr);
    const acJson = JSON.parse(acRes.stdout);
    assert.equal(acJson.ok, true);
    assert.equal(acJson.warnings.length, 1);
    assert.equal(acJson.warnings[0].ref, 'S2');

    // Revised breakdown after splitting pushes proposed count past max-new
    const revised = checkFeasibility({
      maxNew: 2,
      proposedNewCount: 3,
      existingChildrenCount: 2,
      revised: true,
    });
    assert.equal(revised.ok, true);
    assert.equal(revised.feasible, false);
    assert.equal(revised.smallestFeasible, 3);
    assert.equal(revised.existingChildrenCount, 2);
    assert.match(revised.reason, /revised/i);
    assert.match(revised.reason, /unchanged existing children/i);
  });

  test('F16 & F17: ac-check accepts literal "keep together", rejects coerced non-integers, and slice-spec documents stdin schema', () => {
    // F16: literal "keep together" works in both JS API and CLI
    const keepTogetherRes = checkAcAdvisory([
      {
        ref: 'S1',
        title: 'Decline and verification sequence',
        estimatedAcs: 11,
        behaviors: ['decline-then-verification-fail sequence'],
        singleSessionVerifiable: true,
        recommendation: 'keep together',
        reason: 'Interacting operations tested on one sequence seam.',
      },
    ]);
    assert.equal(keepTogetherRes.ok, true);
    assert.equal(keepTogetherRes.warnings.length, 1);
    assert.equal(keepTogetherRes.warnings[0].recommendation, 'keep');

    const cliKeepTogether = runCli(['ac-check'], {
      stdin: JSON.stringify([
        {
          ref: 'S1',
          title: 'Decline sequence',
          estimatedAcs: 11,
          behaviors: ['decline-verification ordering'],
          singleSessionVerifiable: true,
          recommendation: 'Keep  Together',
          reason: 'One sequence seam covers all 11 criteria.',
        },
      ]),
    });
    assert.equal(cliKeepTogether.exitCode, 0, cliKeepTogether.stderr);
    assert.equal(JSON.parse(cliKeepTogether.stdout).warnings[0].recommendation, 'keep');

    // F16: slice-spec/SKILL.md documents the ac-check stdin JSON schema keys
    const sliceSpecMd = readFileSync(
      new URL('../../src/skills/sdlc/flows/slice-spec/SKILL.md', import.meta.url),
      'utf8',
    );
    for (const key of ['estimatedAcs', 'behaviors', 'singleSessionVerifiable', 'recommendation', 'splitProposal', 'reason']) {
      assert.ok(sliceSpecMd.includes(`\`${key}\``), `slice-spec/SKILL.md must document ac-check key ${key}`);
    }

    // F17: strict non-negative integer parsing rejects null, "", " ", booleans, arrays, floats, negatives
    for (const bad of [null, undefined, '', ' ', false, true, [], {}, -1, 1.5, '1e2', '01']) {
      const acBad = checkAcAdvisory([{ ref: 'S-bad', title: 'Invalid AC count', estimatedAcs: bad }]);
      assert.equal(acBad.ok, false, `expected estimatedAcs=${JSON.stringify(bad)} to be rejected`);
      assert.match(acBad.errors.join(' '), /estimatedAcs must be a non-negative integer/);

      const feasBad = checkFeasibility({ maxNew: 3, proposedNewCount: bad, existingChildrenCount: 0 });
      assert.equal(feasBad.ok, false, `expected proposedNewCount=${JSON.stringify(bad)} to be rejected`);

      if (bad !== undefined) {
        const existBad = checkFeasibility({ maxNew: 3, proposedNewCount: 1, existingChildrenCount: bad });
        assert.equal(existBad.ok, false, `expected existingChildrenCount=${JSON.stringify(bad)} to be rejected`);
      }
    }

    const cliNullAcs = runCli(['ac-check'], {
      stdin: JSON.stringify([{ ref: 'S1', title: 'Missing ACs', estimatedAcs: null }]),
    });
    assert.equal(cliNullAcs.exitCode, 1);
  });
});
