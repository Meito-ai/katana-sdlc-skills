import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';

import { planLabels } from '../../src/skills/sdlc/atomic/draft-issue/scripts/labels.mjs';

// The label rules build-up-spec, bug-intake and slice-spec apply (MEI-226, R20). The script ships in
// draft-issue and in draft-prd, so each skill installs whole on its own; the two copies stay identical.
const SCRIPT = new URL('../../src/skills/sdlc/atomic/draft-issue/scripts/labels.mjs', import.meta.url);
const CLI_PATH = SCRIPT.pathname;
const run = promisify(execFile);

const TEAM = ['Epic', 'ready-for-agent', 'needs-info', 'needs-tech-design', 'Tech'];

const ISSUE = [
  '## What to build',
  'Planners cap daily spend.',
  '',
  '## Key interfaces',
  '- `SpendCap`: new',
  '',
  '## Testing seams',
  '- spend API: AC1',
  '',
  '## Acceptance criteria',
  '- [ ] AC1. When a planner sets a cap, the planner shall see it.',
  '',
  '## Out of scope',
  '- [add bound]',
].join('\n');

describe('planLabels', () => {
  test('an issue with agreed design and filled criteria is ready for an agent', () => {
    assert.deepEqual(planLabels({ level: 'issue', text: ISSUE, available: TEAM }), {
      add: ['ready-for-agent'],
      remove: [],
      missing: [],
    });
  });

  test('a placeholder left in the criteria needs info instead', () => {
    const text = ISSUE.replace('shall see it.', 'shall see it within [add bound].');
    assert.deepEqual(planLabels({ level: 'issue', text, available: TEAM }).add, ['needs-info']);
  });

  test('reads a placeholder whose brackets the tracker escaped', () => {
    const text = ISSUE.replace('shall see it.', 'shall see it within \\[add bound\\].');
    assert.deepEqual(planLabels({ level: 'issue', text, available: TEAM }).add, ['needs-info']);
  });

  test('a design placeholder quoted in a run that did not defer design changes nothing', () => {
    const text = ISSUE.replace('Planners cap daily spend.', 'Seams are never left as `[add testing seams]`.');
    assert.deepEqual(planLabels({ level: 'issue', text, available: TEAM }).add, ['ready-for-agent']);
  });

  test('offers to create ready-for-agent when the team lacks it', () => {
    assert.deepEqual(planLabels({ level: 'issue', text: ISSUE, available: [] }).missing, ['ready-for-agent']);
  });

  test('offers to create needs-info when the team lacks it', () => {
    const text = ISSUE.replace('the planner shall see it.', 'the planner shall see [add bound].');
    assert.deepEqual(planLabels({ level: 'issue', text, available: ['ready-for-agent'] }).missing, ['needs-info']);
  });

  test('offers a mapped ready-for-agent under the repo\'s spelling', () => {
    const plan = planLabels({ level: 'issue', text: ISSUE, available: [], map: { 'ready-for-agent': 'agent-ready' } });
    assert.deepEqual(plan.missing, ['agent-ready']);
  });
});

describe('planLabels with design deferred', () => {
  const DEFERRED_ISSUE = ISSUE.replace('- `SpendCap`: new', '[add key interfaces]').replace(
    '- spend API: AC1',
    '[add testing seams]',
  );
  const DEFERRED_EPIC = [
    '## Problem',
    'Planners overspend.',
    '',
    '## Requirements',
    '- **R1.** When a planner sets a cap, the planner shall see it.',
    '',
    '## Implementation decisions',
    '[add implementation decisions]',
    '',
    '## Testing seams',
    '[add testing seams]',
  ].join('\n');

  test('an issue needs design and is not ready for an agent', () => {
    assert.deepEqual(planLabels({ level: 'issue', deferred: true, text: DEFERRED_ISSUE, available: TEAM }), {
      add: ['needs-tech-design'],
      remove: [],
      missing: [],
    });
  });

  test('an issue still missing criteria needs both design and info', () => {
    const text = DEFERRED_ISSUE.replace('shall see it.', 'shall see it within [add bound].');
    assert.deepEqual(planLabels({ level: 'issue', deferred: true, text, available: TEAM }).add, ['needs-tech-design', 'needs-info']);
  });

  test('an epic is labelled Epic and needs design', () => {
    assert.deepEqual(planLabels({ level: 'epic', deferred: true, text: DEFERRED_EPIC, available: TEAM }).add, ['Epic', 'needs-tech-design']);
  });

  test('takes ready-for-agent off an item refined into a deferred design', () => {
    const plan = planLabels({ level: 'issue', deferred: true, text: DEFERRED_ISSUE, current: ['ready-for-agent'], available: TEAM });
    assert.deepEqual(plan, { add: ['needs-tech-design'], remove: ['ready-for-agent'], missing: [] });
  });
});

describe('planLabels against the team labels', () => {
  const DEFERRED = ISSUE.replace('- spend API: AC1', '[add testing seams]');

  test('reports needs-tech-design as missing when the team has no such label', () => {
    const plan = planLabels({ level: 'issue', deferred: true, text: DEFERRED, available: ['Epic', 'ready-for-agent'] });
    assert.deepEqual(plan, { add: ['needs-tech-design'], remove: [], missing: ['needs-tech-design'] });
  });

  test("adds the type label in the team's own spelling", () => {
    const plan = planLabels({ level: 'issue', type: 'tech', text: ISSUE, available: TEAM });
    assert.deepEqual(plan.add, ['ready-for-agent', 'Tech']);
    assert.deepEqual(plan.missing, []);
  });

  test('reports a type label the team lacks as missing', () => {
    const plan = planLabels({ level: 'epic', type: 'compliance', text: '', available: TEAM });
    assert.deepEqual(plan, { add: ['Epic', 'compliance'], remove: [], missing: ['compliance'] });
  });

  test('uses the label strings a triage map names', () => {
    const plan = planLabels({
      level: 'issue',
      deferred: true,
      text: DEFERRED,
      current: ['agent-ready'],
      available: ['agent-ready', 'design-pending'],
      map: { 'ready-for-agent': 'agent-ready', 'needs-tech-design': 'design-pending' },
    });
    assert.deepEqual(plan, { add: ['design-pending'], remove: ['agent-ready'], missing: [] });
  });
});

describe('planLabels for a tracker that marks epics by type', () => {
  test('an epic gets no Epic label', () => {
    const plan = planLabels({ level: 'epic', epicLabel: false, type: 'product', text: '', available: ['product'] });
    assert.deepEqual(plan, { add: ['product'], remove: [], missing: [] });
  });

  test('never offers to create the Epic label', () => {
    assert.deepEqual(planLabels({ level: 'epic', epicLabel: false, text: '', available: [] }).missing, []);
  });

  test('an issue is labelled as before', () => {
    assert.deepEqual(planLabels({ level: 'issue', epicLabel: false, text: ISSUE, available: TEAM }).add, ['ready-for-agent']);
  });
});

describe('planLabels refining a needs-tech-design item', () => {
  test('an issue whose design is filled loses needs-tech-design and becomes ready for an agent', () => {
    const plan = planLabels({ level: 'issue', text: ISSUE, current: ['Tech', 'needs-tech-design'], available: TEAM });
    assert.deepEqual(plan, { add: ['ready-for-agent'], remove: ['needs-tech-design'], missing: [] });
  });

  test('an epic whose design is filled loses needs-tech-design and is never ready for an agent', () => {
    const plan = planLabels({ level: 'epic', text: '## Testing seams\n- spend API', current: ['Epic', 'Needs-Tech-Design'], available: TEAM });
    assert.deepEqual(plan, { add: [], remove: ['Needs-Tech-Design'], missing: [] });
  });

  test('an item whose design is deferred again keeps needs-tech-design', () => {
    const text = ISSUE.replace('- spend API: AC1', '[add testing seams]');
    const plan = planLabels({ level: 'issue', deferred: true, text, current: ['needs-tech-design'], available: TEAM });
    assert.deepEqual(plan, { add: [], remove: [], missing: [] });
  });
});

describe('the rules bug-intake and slice-spec add (MEI-226, R20)', () => {
  test('a bug takes the team\'s bug label as its type, and offers to create it when missing', () => {
    assert.deepEqual(planLabels({ level: 'issue', type: 'bug', text: ISSUE, available: [...TEAM, 'Bug'] }), {
      add: ['ready-for-agent', 'Bug'],
      remove: [],
      missing: [],
    });
    assert.deepEqual(planLabels({ level: 'issue', type: 'bug', text: ISSUE, available: TEAM }).missing, ['bug']);
  });

  test('an issue whose criteria are filled moves from needs-info to ready-for-agent', () => {
    const plan = planLabels({ level: 'issue', text: ISSUE, current: ['needs-info'], available: TEAM });
    assert.deepEqual(plan, { add: ['ready-for-agent'], remove: ['needs-info'], missing: [] });
  });

  test('an issue that needs info again loses ready-for-agent', () => {
    const text = ISSUE.replace('shall see it.', 'shall see it within [add bound].');
    const plan = planLabels({ level: 'issue', text, current: ['ready-for-agent'], available: TEAM });
    assert.deepEqual(plan, { add: ['needs-info'], remove: ['ready-for-agent'], missing: [] });
  });

  test('a slice with no type gets only its readiness label', () => {
    assert.deepEqual(planLabels({ level: 'issue', text: ISSUE, available: TEAM }).add, ['ready-for-agent']);
  });

  test('draft-prd ships the same script', () => {
    const copy = new URL('../../src/skills/sdlc/atomic/draft-prd/scripts/labels.mjs', import.meta.url);
    assert.equal(readFileSync(copy, 'utf8'), readFileSync(SCRIPT, 'utf8'));
  });
});

describe('planLabels for a UI design (MEI-264, R19, R20)', () => {
  test('an item whose UI design is needed gets needs-ui-design, beside ready-for-agent', () => {
    const plan = planLabels({ level: 'issue', uiDesign: true, text: ISSUE, available: [...TEAM, 'needs-ui-design'] });
    assert.deepEqual(plan, { add: ['needs-ui-design', 'ready-for-agent'], remove: [], missing: [] });
  });

  test('an epic whose UI design is needed gets it too', () => {
    const plan = planLabels({ level: 'epic', uiDesign: true, text: '', available: [...TEAM, 'needs-ui-design'] });
    assert.deepEqual(plan.add, ['Epic', 'needs-ui-design']);
  });

  test('may sit beside needs-tech-design: neither replaces the other', () => {
    const text = ISSUE.replace('- spend API: AC1', '[add testing seams]');
    const plan = planLabels({ level: 'issue', deferred: true, uiDesign: true, text, current: ['needs-ui-design'], available: [...TEAM, 'needs-ui-design'] });
    assert.deepEqual(plan, { add: ['needs-tech-design'], remove: [], missing: [] });
  });

  test('an item that needs no UI design gets no label, and a label a designer has not removed stays', () => {
    assert.deepEqual(planLabels({ level: 'issue', text: ISSUE, available: TEAM }).add, ['ready-for-agent']);
    const plan = planLabels({ level: 'issue', text: ISSUE, current: ['needs-ui-design'], available: [...TEAM, 'needs-ui-design'] });
    assert.deepEqual(plan, { add: ['ready-for-agent'], remove: [], missing: [] });
  });

  test('offers to create needs-ui-design when the team lacks it, and uses a mapped spelling', () => {
    assert.deepEqual(planLabels({ level: 'issue', uiDesign: true, text: ISSUE, available: TEAM }).missing, ['needs-ui-design']);
    const plan = planLabels({ level: 'issue', uiDesign: true, text: ISSUE, available: [], map: { 'needs-ui-design': 'design-pending' } });
    assert.deepEqual(plan.missing, ['design-pending', 'ready-for-agent']);
  });
});

describe('cli', () => {
  async function textFile(text) {
    const file = join(await mkdtemp(join(tmpdir(), 'labels-')), 'item.md');
    await writeFile(file, text);
    return file;
  }

  test('plan prints the labels as JSON', async () => {
    const file = await textFile(ISSUE.replace('- spend API: AC1', '[add testing seams]'));
    const { stdout } = await run('node', [
      CLI_PATH, 'plan', '--level', 'issue', '--deferred', 'yes', '--type', 'tech', '--text', file,
      '--current', 'ready-for-agent', '--available', 'ready-for-agent,Tech',
      '--map', 'needs-info=needs-triage',
    ]);
    assert.deepEqual(JSON.parse(stdout), {
      add: ['needs-tech-design', 'Tech'],
      remove: ['ready-for-agent'],
      missing: ['needs-tech-design'],
    });
  });

  test('reads the text from stdin with --text -, so a caller writes no scratch file', async () => {
    const child = execFile('node', [CLI_PATH, 'plan', '--level', 'issue', '--text', '-', '--available', 'ready-for-agent']);
    child.stdin.end(ISSUE);
    let stdout = '';
    for await (const chunk of child.stdout) stdout += chunk;
    assert.deepEqual(JSON.parse(stdout), { add: ['ready-for-agent'], remove: [], missing: [] });
  });

  test('--epic-label no drops Epic', async () => {
    const file = await textFile('');
    const { stdout } = await run('node', [
      CLI_PATH, 'plan', '--level', 'epic', '--epic-label', 'no', '--text', file, '--available', 'Epic',
    ]);
    assert.deepEqual(JSON.parse(stdout), { add: [], remove: [], missing: [] });
  });

  test('--ui-design yes adds needs-ui-design (MEI-264)', async () => {
    const file = await textFile(ISSUE);
    const { stdout } = await run('node', [
      CLI_PATH, 'plan', '--level', 'issue', '--ui-design', 'yes', '--text', file, '--available', 'ready-for-agent,needs-ui-design',
    ]);
    assert.deepEqual(JSON.parse(stdout), { add: ['needs-ui-design', 'ready-for-agent'], remove: [], missing: [] });
  });

  test('rejects a --ui-design other than yes or no', async () => {
    const file = await textFile(ISSUE);
    await assert.rejects(
      run('node', [CLI_PATH, 'plan', '--level', 'issue', '--ui-design', 'maybe', '--text', file]),
      (error) => error.code === 1 && /--ui-design must be yes or no/.test(error.stderr),
    );
  });

  test('rejects an --epic-label other than yes or no', async () => {
    const file = await textFile('');
    await assert.rejects(
      run('node', [CLI_PATH, 'plan', '--level', 'epic', '--epic-label', 'maybe', '--text', file]),
      (error) => error.code === 1 && /--epic-label must be yes or no/.test(error.stderr),
    );
  });

  test('rejects a --deferred other than yes or no', async () => {
    const file = await textFile(ISSUE);
    await assert.rejects(
      run('node', [CLI_PATH, 'plan', '--level', 'issue', '--deferred', 'maybe', '--text', file]),
      (error) => error.code === 1 && /--deferred must be yes or no/.test(error.stderr),
    );
  });

  test('rejects an unknown level with a non-zero exit', async () => {
    const file = await textFile(ISSUE);
    await assert.rejects(
      run('node', [CLI_PATH, 'plan', '--level', 'story', '--text', file]),
      (error) => error.code === 1 && /level must be epic or issue/.test(error.stderr),
    );
  });
});
