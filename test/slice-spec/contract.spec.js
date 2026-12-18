import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';
import {
  orderBatch,
  reconcileChildren,
  upsertExecutionPlan,
  validateExecutionPlan,
} from '../../src/skills/sdlc/flows/slice-spec/scripts/execution-plan.mjs';
import { parseWsjfBlock, renderWsjfBlock } from '../../src/skills/sdlc/atomic/wsjf/scripts/wsjf.mjs';

const SLICE_SPEC = join(SKILLS_ROOT, 'sdlc/flows/slice-spec');
const DRAFT_SLICES = join(SKILLS_ROOT, 'sdlc/atomic/draft-slices');
const TRACKER = join(SKILLS_ROOT, 'sdlc/adapters/issue-tracker');

const read = (...parts) => readFileSync(join(...parts), 'utf8');
const flat = (text) => text.replace(/\s+/g, ' ');

const sliceSpecMd = read(SLICE_SPEC, 'SKILL.md');
const recoveryMd = read(SLICE_SPEC, 'recovery.md');
const draftSlicesMd = read(DRAFT_SLICES, 'SKILL.md');
const trackerMd = read(TRACKER, 'SKILL.md');
const trackerCustomMd = read(TRACKER, 'custom.md');
const adapters = readdirSync(join(TRACKER, 'trackers'))
  .filter((f) => f.endsWith('.md'))
  .sort()
  .map((f) => ({ name: f.replace(/\.md$/, ''), text: read(TRACKER, 'trackers', f) }));

describe('MEI-312 skill contracts (AC1-AC10)', () => {
  test('AC1, AC3, AC4: slice-spec recommends count and granularity, asks once before drafting, validates cap, and passes sizing through decisions', () => {
    const step3 = flat(sectionOf(sliceSpecMd, '3. Choose sizing and draft breakdown') ?? '');
    assert.match(step3, /recommend[^.]*count[^.]*granularity/i);
    assert.match(step3, /ask\s+\*\*once\*\*/i);
    assert.match(step3, /positive whole-number maximum/i);
    assert.match(step3, /only to \*\*new\*\* tickets/i);
    assert.match(step3, /never save preferences/i);
    assert.match(step3, /execution-plan\.mjs sizing/);
    assert.match(step3, /`decisions` on \*\*every\*\* `draft-slices` run/);

    const step4 = flat(sectionOf(sliceSpecMd, '4. Quiz user') ?? '');
    assert.match(step4, /infeasible cap/i);
    assert.match(step4, /smallest feasible count/i);
    assert.match(step4, /existing children.*unchanged/i);
    assert.match(step4, /re-validate.*execution-plan\.mjs sizing/i);
  });

  test('AC2, AC3, AC4, AC5: draft-slices supports session-only fine/balanced/coarse, cap on new tickets only, guard, and infeasible cap note', () => {
    const text = flat(draftSlicesMd);
    assert.match(text, /`fine`/);
    assert.match(text, /`balanced`/);
    assert.match(text, /`coarse`/);
    assert.match(text, /default `balanced`/i);
    assert.match(text, /Existing `children` stay unchanged and never count against/i);
    assert.match(text, /smallest feasible/i);
    assert.match(text, /cap-infeasible/i);
    assert.match(text, /invalid sizing in decisions/i);
  });

  test('AC6, AC7, AC8, AC9, AC10: slice-spec publication covers ordering, n/N numbering, column placement fallback, cycle pause, partial stop reconciliation, and Execution plan refresh', () => {
    const combined = flat(`${sliceSpecMd}\n${recoveryMd}`);
    assert.match(combined, /descending WSJF/i);
    assert.match(combined, /unscored.*approved (?:positions|order)/i);
    assert.match(combined, /n\/N ·/);
    assert.match(combined, /within each column/i);
    assert.match(combined, /numbering fallback/i);
    assert.match(combined, /## Execution plan/);
    assert.match(combined, /flowchart LR/);
    assert.match(combined, /parallel independent tickets/i);
    assert.match(combined, /cycle.*unresolvable|unresolvable.*cycle/i);
    assert.match(combined, /pause before writing/i);
    assert.match(combined, /completed and pending work|Completed.*Pending/i);
    assert.match(combined, /missingBlockers/);
    assert.match(combined, /reconcile/i);
  });

  test('AC7: issue-tracker and every shipped adapter document optional column placement and numbering fallback under Move an item', () => {
    const moveSection = (md) => /^#{2,3} 12\. Move an item\n([\s\S]*?)(?=^#{1,3} |(?![\s\S]))/m.exec(md)?.[1] ?? '';
    assert.match(flat(moveSection(trackerMd)), /column placement/i);
    assert.match(flat(moveSection(trackerMd)), /numbering fallback/i);
    assert.match(flat(trackerCustomMd), /numbering fallback/i);

    for (const { name, text } of adapters) {
      const move = flat(moveSection(text));
      assert.match(move, /column/i, `${name} adapter must document column placement support/unavailability`);
      assert.match(move, /numbering fallback/i, `${name} adapter must mention numbering fallback`);
    }
    const githubMove = flat(moveSection(adapters.find((a) => a.name === 'github').text));
    assert.match(githubMove, /updateProjectV2ItemPosition/);
  });
});

describe('MEI-335 AC3-AC5: lifecycle slicing, 11+ AC advisory and revised-cap guard', () => {
  test('AC3: draft-slices splits independent behaviors by lifecycle/rules and keeps interacting operations together for ordering, retries and recovery', () => {
    const text = flat(draftSlicesMd);
    assert.match(text, /separate lifecycles and rules/i);
    assert.match(text, /ordering, retries and recovery/i);
    assert.match(text, /independently verifiable in one/i);
  });

  test('AC4: draft-slices and slice-spec flag 11+ estimated ACs with behaviors, single-session check, keep/split recommendation, no warning at <= 10, and count alone never forces a split', () => {
    for (const md of [draftSlicesMd, sliceSpecMd]) {
      const text = flat(md);
      assert.match(text, /11 or more/i);
      assert.match(text, /10 or fewer/i);
      assert.match(text, /count alone never forces a split/i);
      assert.match(text, /keep together/i);
      assert.match(text, /which criteria move/i);
    }
    assert.match(flat(sliceSpecMd), /execution-plan\.mjs ac-check/);
  });

  test('AC5 (guard): infeasible cap on initial or revised breakdown explains why, asks approval for smallest feasible count and leaves existing children unchanged', () => {
    assert.match(flat(draftSlicesMd), /initial or revised/i);
    assert.match(flat(sliceSpecMd), /initial or revised/i);
    assert.match(flat(sliceSpecMd), /smallest feasible count/i);
    assert.match(flat(sliceSpecMd), /existing children unchanged/i);
  });
});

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
