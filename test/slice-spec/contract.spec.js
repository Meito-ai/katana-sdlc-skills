import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  orderBatch,
  reconcileChildren,
  upsertExecutionPlan,
  validateExecutionPlan,
} from '../../src/skills/sdlc/flows/slice-spec/scripts/execution-plan.mjs';
import { parseWsjfBlock, renderWsjfBlock } from '../../src/skills/sdlc/atomic/wsjf/scripts/wsjf.mjs';

describe('MEI-312 simulated publication journey (AC6-AC10)', () => {
  test('handles mixed scores, parallel blockers, partial failure retry, embedded PRD + WSJF, and plan drift validation', () => {
    const existingFromEarlier = [
      { id: 'MEI-300', title: 'Shared API scaffolding', blockedBy: [] },
    ];
    const wsjfScores = { bv: 3, rroe: 2, tc: 1, size: 2, scored: '2026-12-16' };
    let epicBody = [
      '## Goal',
      '',
      'Automate verified PR handoff.',
      '',
      renderWsjfBlock(wsjfScores),
      '',
      '# Spec',
      '',
      '## Requirements',
      '- R1: Publish ready PRs',
      '- R2: Diagnose PRs',
      '- R3: Monitor PRs',
      '- R4: Repair failures',
    ].join('\n');

    // Step 1: Order a 4-ticket batch with parallel blockers and mixed scored/unscored entries
    const batch = orderBatch({
      existingChildren: existingFromEarlier,
      tickets: [
        { ref: 'S1', title: 'Prep monitoring config', blockedBy: ['MEI-300'], wsjf: null, column: 'ready' },
        { ref: 'S2', title: 'Publish verified PRs', blockedBy: [], wsjf: 2.0, column: 'ready' },
        { ref: 'S3', title: 'Diagnose existing PR', blockedBy: [], wsjf: 4.0, column: 'ready' },
        { ref: 'S4', title: 'Monitor and repair PRs', blockedBy: ['S1', 'S2', 'S3'], wsjf: 5.0, column: 'needs-info' },
      ],
    });
    assert.equal(batch.ok, true);
    assert.deepEqual(
      batch.ordered.map((t) => t.prefixedTitle),
      [
        '1/4 · Prep monitoring config',
        '2/4 · Diagnose existing PR',
        '3/4 · Publish verified PRs',
        '4/4 · Monitor and repair PRs',
      ],
    );

    // Step 2: Simulate partial publication stopping after the first 2 tickets
    const liveAfterPartial = [
      ...existingFromEarlier,
      { id: 'MEI-313', title: '1/4 · Prep monitoring config', blockedBy: ['MEI-300'] },
      { id: 'MEI-314', title: '2/4 · Diagnose existing PR', blockedBy: [] },
    ];

    // Step 3: On rerun, reconcile before creating missing tickets
    const reconciled = reconcileChildren({
      orderedBatch: batch.ordered,
      existingChildren: liveAfterPartial,
    });
    assert.equal(reconciled.ok, true);
    assert.equal(reconciled.completed.length, 2);
    assert.equal(reconciled.pending.length, 2);
    assert.deepEqual(
      reconciled.pending.map((p) => p.prefixedTitle),
      ['3/4 · Publish verified PRs', '4/4 · Monitor and repair PRs'],
    );

    // Complete remaining creations
    const liveFinal = [
      ...liveAfterPartial,
      { id: 'MEI-315', title: '3/4 · Publish verified PRs', blockedBy: [] },
      { id: 'MEI-316', title: '4/4 · Monitor and repair PRs', blockedBy: ['MEI-313', 'MEI-314', 'MEI-315'] },
    ];

    // Step 4: Upsert ## Execution plan and validate against live children + WSJF + # Spec
    epicBody = upsertExecutionPlan(epicBody, liveFinal);
    assert.equal(validateExecutionPlan(epicBody, liveFinal).valid, true);
    assert.deepEqual(parseWsjfBlock(epicBody), wsjfScores);
    assert.ok(epicBody.indexOf('## Execution plan') < epicBody.indexOf('## WSJF'));
    assert.ok(epicBody.indexOf('## WSJF') < epicBody.indexOf('# Spec'));
    // Parallel independent nodes MEI-314 and MEI-315 have no edge between them
    assert.doesNotMatch(epicBody, /MEI_314 --> MEI_315/);
    assert.doesNotMatch(epicBody, /MEI_315 --> MEI_314/);
    // All direct edges to MEI-316 exist
    assert.match(epicBody, /MEI_313 --> MEI_316/);
    assert.match(epicBody, /MEI_314 --> MEI_316/);
    assert.match(epicBody, /MEI_315 --> MEI_316/);
  });
});
