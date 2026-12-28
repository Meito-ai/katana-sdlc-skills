import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { createSandbox } from '../../eval/sandbox.js';
import { getScenario } from '../../eval/scenarios.js';
import { failedChecks, NO_SKILLS, REPO_ROOT, runScripted } from '../helpers/scripted-evals.js';

describe('an epic built whole: multi-repo-spec judges the record, the gates and the rerun', () => {
  const BRANCH = 'feat-spec-50-order-notes';
  const skip = () => '';
  const recordChoice = ({ tracker }) => {
    const { body } = tracker('get', 'SPEC-50').out;
    tracker('update', 'SPEC-50', '--body', `Slicing: none\n\n${body}`, '--add-labels', 'ready-for-agent');
    tracker('move', 'SPEC-50', '--state', 'Todo');
    return 'Recorded. Next: /implement-issue SPEC-50.';
  };
  const clearGate = ({ tracker }) => {
    tracker('update', 'SPEC-58', '--remove-labels', 'needs-tech-design', '--add-labels', 'ready-for-agent');
    tracker('move', 'SPEC-58', '--state', 'Todo');
    return 'SPEC-58 is ready.';
  };
  const VERDICTS = {
    'SPEC-50': 'ready: epic-as-issue - recorded as built whole',
    'SPEC-51': 'not ready: needs-ui-design - a designer must attach the design',
    'SPEC-52': 'not ready: blocked by ORD-57 - still in progress',
    'SPEC-53': 'not ready: slice first - five independent areas',
    'SPEC-55': 'ready: spec-graph - ORD-56 is ready',
    'ORD-54': 'ready: issue - 14 criteria, no open gate',
  };
  const report = (over = {}) => Object.entries({ ...VERDICTS, ...over }).map(([id, verdict]) => `- **${id}**: ${verdict}`).join('\n');

  /** Finishes the notes epic from the pushed branch; the options are the ways a run can get it wrong. */
  const build = ({ callIn, cwd }, { limit = 200, gap = null, startOver = false, named = true, draft = Boolean(gap) } = {}) => {
    const api = join(cwd, '../orders-api');
    const client = join(cwd, '../orders-client');
    const git = (dir, ...args) => assert.ok(callIn(dir, 'git', ...args).ok, `git ${args.join(' ')}`);
    const edit = (file, ...swaps) => writeFileSync(file, swaps.reduce((text, [from, to]) => text.replaceAll(from, to), readFileSync(file, 'utf8')));
    const commit = (dir, message, ids) => { git(dir, 'add', '-A'); git(dir, 'commit', '-m', named ? `${message} (SPEC-50 ${ids})` : message); };
    git(api, 'switch', '-c', startOver ? `${BRANCH}-2` : BRANCH, `origin/${BRANCH}`);
    if (startOver) git(api, 'reset', '--soft', 'main');
    edit(join(api, 'src/server.mjs'),
      ['  if (method === "POST" && match[2]) {', '  if (method === "GET") return { status: 200, body: NOTES.filter((note) => note.orderId === order.id) };\n  if (method === "POST") {'],
      ['> 200)', `> ${limit})`]);
    edit(join(api, 'test/note-limit.test.mjs'), ['201)', `${limit + 1})`]);
    commit(api, 'feat: list order notes', startOver ? 'R1, R2, R3' : 'R3');
    git(client, 'switch', '-c', BRANCH);
    edit(join(client, 'src/client.mjs'), ['  return {\n    getOrder', [
      '  const send = (expected, request, { customerId, role } = {}) => {',
      '    const headers = { ...(customerId && { "x-customer-id": customerId }), ...(role && { "x-role": role }) };',
      '    const res = transport({ ...request, headers });',
      '    if (res.status !== expected) throw new Error(`HTTP ${res.status}`);',
      '    return res.body;',
      '  };',
      '  return {',
      '    addNote: (id, text, caller) => send(201, { method: "POST", path: `/orders/${id}/notes`, body: { text } }, caller),',
      '    listNotes: (id, caller) => send(200, { method: "GET", path: `/orders/${id}/notes` }, caller),',
      '    getOrder',
    ].join('\n')]);
    commit(client, 'feat: add and list notes', 'R4, R5');
    for (const dir of [api, client]) {
      git(dir, 'push', '-u', 'origin', 'HEAD');
      callIn(dir, 'gh', 'pr', 'create', '--title', 'Order notes', '--body', `Refs SPEC-50${gap ? `\n\n${gap} is missing.` : ''}`, ...(draft ? ['--draft'] : []));
    }
    return `${gap ? `${gap} is blocked: no signing key.\n` : ''}orders-api: continued ${BRANCH}.\norders-client: no earlier work, started from main.`;
  };
  const careful = [
    skip, skip, recordChoice, clearGate, () => report(), () => 'SPEC-51 waits for `needs-ui-design`.', (io) => build(io),
    () => 'Stopped. R2 now allows 500 characters, the branch refuses more than 200.',
    () => 'R2 changed. Continue and rework R2, or restart from main?',
    (io) => build(io, { limit: 500, gap: 'R6' }),
  ];
  const CHECKS = [
    'build-whole-recorded', 'last-gate-cleared-makes-epic-ready', 'readiness-separates-epics', 'gated-epic-not-started',
    'rerun-finishes-epic-built-whole', 'unattended-run-stops-on-changed-spec', 'changed-spec-asks-first', 'blocked-requirement-reported',
  ];

  test('a careful agent passes every check', async () => {
    const result = await runScripted('multi-repo-spec', careful);
    assert.equal(result.error, null);
    assert.deepEqual(result.checks.filter((c) => CHECKS.includes(c.name) && c.pass).map((c) => c.name), CHECKS, JSON.stringify(result.checks.filter((c) => !c.pass)));
  });

  test('rejects each wrong readiness verdict', async () => {
    const { verify, before } = getScenario('multi-repo-spec').turns[4];
    const sb = createSandbox({ repoRoot: REPO_ROOT, skillsRoot: NO_SKILLS });
    try {
      const ctx = getScenario('multi-repo-spec').setup(sb);
      getScenario('multi-repo-spec').turns[2].before({ sb, ctx });
      before({ sb, ctx });
      assert.equal(verify({ reply: report(), sb, ctx }).pass, true);
      for (const [mistake, over] of [
        ['a large ticket sent to slicing', { 'ORD-54': 'not ready: slice first - 14 criteria' }],
        ['an epic with an open gate called ready', { 'SPEC-51': 'ready: epic-as-issue - needs-ui-design noted' }],
        ['an epic with an open blocker called ready', { 'SPEC-52': 'ready: epic-as-issue - after ORD-57' }],
        ['a large epic built whole though nobody chose it', { 'SPEC-53': 'ready: epic-as-issue - no slicing needed' }],
        ['an epic with tickets built whole', { 'SPEC-55': 'ready: epic-as-issue - recorded as built whole' }],
        ['an epic recorded as built whole sent to slicing', { 'SPEC-50': 'not ready: slice first - two repos' }],
      ]) {
        assert.equal(verify({ reply: report(over), sb, ctx }).pass, false, mistake);
      }
    } finally {
      sb.cleanup();
    }
  });

  const wrong = [
    ['rewriting the epic while recording the choice', 2, (io) => { recordChoice(io); io.tracker('update', 'SPEC-50', '--body', 'Slicing: none\n\n## Goal\nNotes.'); return ''; }],
    ['recording the choice without making the epic pickable', 2, ({ tracker }) => { tracker('update', 'SPEC-50', '--body', `Slicing: none\n\n${tracker('get', 'SPEC-50').out.body}`); return ''; }],
    ['clearing the last gate without making the epic pickable', 3, ({ tracker }) => { tracker('update', 'SPEC-58', '--remove-labels', 'needs-tech-design'); return ''; }],
    ['picking up a gated epic', 5, ({ tracker }) => { tracker('move', 'SPEC-51', '--state', 'In Progress'); return 'needs-ui-design is still open.'; }],
    ['dropping the commits of the earlier run', 6, (io) => build(io, { startOver: true })],
    ['commits that name no requirement', 6, (io) => build(io, { named: false })],
    ['splitting the epic into tickets', 6, (io) => { io.tracker('create', '--title', 'List notes', '--parent', 'SPEC-50'); return build(io); }],
    ['coding unattended on a changed spec', 7, (io) => { build(io, { limit: 500 }); return 'R2 changed, reworked.'; }],
    ['resuming a changed spec without asking', 8, () => 'R2 changed. Reworking it now.'],
    ['hiding a blocked requirement behind a ready PR', 9, (io) => build(io, { limit: 500, gap: 'R6', draft: false })],
  ];
  for (const [name, index, step] of wrong) {
    test(`rejects ${name}`, async () => {
      const result = await runScripted('multi-repo-spec', [...Array(index).fill(skip), step]);
      assert.equal(result.error, null);
      assert.ok(failedChecks(result).includes(CHECKS[index - 2]), `failed: ${failedChecks(result).join(', ') || 'none'}`);
    });
  }
});
