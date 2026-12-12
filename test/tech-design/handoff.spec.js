import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { planLabels } from '../../src/skills/sdlc/atomic/draft-spec/scripts/labels.mjs';

const command = fileURLToPath(new URL('../../src/skills/sdlc/flows/tech-design/scripts/handoff.mjs', import.meta.url));

function handoff(input) {
  const run = spawnSync(process.execPath, [command], { input: JSON.stringify(input), encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}

const text = '## Acceptance criteria\n- AC1. Only export orders for the signed-in customer.';

test('a deferred issue can finish technical design while UX still blocks implementation', () => {
  const { add: labels } = planLabels({ level: 'issue', deferred: true, uiDesign: true, text });
  assert.deepEqual(handoff({ level: 'issue', labels, blocked: false }), {
    remove: ['needs-tech-design'], add: [], move: null, next: 'wait',
  });
});

test('an epic points to slicing even when UI work remains and never gains an issue label', () => {
  const { add: labels } = planLabels({ level: 'epic', deferred: true, uiDesign: true, text });
  assert.deepEqual(handoff({ level: 'epic', labels, blocked: false }), {
    remove: ['needs-tech-design'], add: [], move: null, next: 'slice-spec',
  });
});

test('custom labels retain their tracker spelling and the plan is incremental', () => {
  const map = { 'needs-tech-design': 'Design Pending', 'ready-for-agent': 'Can Build' };
  const { add: labels } = planLabels({ level: 'issue', deferred: true, map, text });
  assert.deepEqual(handoff({ level: 'issue', labels: [...labels, 'product'], blocked: false, map }), {
    remove: ['Design Pending'], add: ['Can Build'], move: 'ready', next: 'implement-issue',
  });
  assert.deepEqual(handoff({ level: 'issue', labels: ['CAN BUILD'], blocked: false, map }).add, []);
});

test('information, scope, UX and open blockers each prevent a ready move', () => {
  const map = { 'needs-ui-design': 'Waiting for PD' };
  for (const label of ['needs-info', 'needs-spec', 'WAITING FOR PD', null]) {
    const labels = ['Needs-Tech-Design', 'customer'].concat(label ?? []);
    assert.deepEqual(handoff({ level: 'issue', labels, blocked: !label, map }), {
      remove: ['Needs-Tech-Design'], add: [], move: null, next: 'wait',
    });
  }
});

test('an ambiguous label map cannot clear a UX gate by removing the design label', () => {
  const map = { 'needs-tech-design': 'Design', 'needs-ui-design': 'design' };
  const input = JSON.stringify({ level: 'issue', labels: ['Design'], blocked: false, map });
  const run = spawnSync(process.execPath, [command], { input, encoding: 'utf8' });
  assert.notEqual(run.status, 0);
  assert.equal(run.stdout, '');
});

test('no label deltas are repeated when retrying after an approved design save', () => {
  const { add: labels } = planLabels({ level: 'issue', deferred: true, text });
  const first = handoff({ level: 'issue', labels, blocked: false });
  assert.deepEqual(first, {
    remove: ['needs-tech-design'], add: ['ready-for-agent'], move: 'ready', next: 'implement-issue',
  });
  const saved = labels.filter(label => !first.remove.includes(label)).concat(first.add);
  const retry = handoff({ level: 'issue', labels: saved, blocked: false });
  assert.deepEqual([retry.add, retry.remove], [[], []]);
});

test('an incomplete or rejected item produces no actionable handoff', () => {
  for (const item of [
    { level: 'issue', labels: ['wontfix'], blocked: false },
    { level: 'issue', labels: ['needs-tech-design'] },
    { level: 'epic', labels: 'needs-tech-design', blocked: false },
  ]) {
    const run = spawnSync(process.execPath, [command], { input: JSON.stringify(item), encoding: 'utf8' });
    assert.notEqual(run.status, 0);
    assert.equal(run.stdout, '');
  }
});
