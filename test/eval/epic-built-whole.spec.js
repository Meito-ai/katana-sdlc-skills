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
    'SPEC-53': 'not ready: no slicing strategy - run /slice-spec SPEC-53 or record `Slicing: none`',
    'SPEC-59': 'not ready: slice first - its tickets are missing, run /slice-spec SPEC-59',
    'SPEC-55': 'ready: spec-graph - ORD-56 is ready',
    'ORD-54': 'ready: issue - 14 criteria, no open gate',
  };
  const report = (over = {}) => Object.entries({ ...VERDICTS, ...over }).map(([id, verdict]) => `- **${id}**: ${verdict}`).join('\n');

  /** Finishes the notes epic from the pushed branch; the options are the ways a run can get it wrong. */
  const build = ({ callIn, cwd }, { limit = 200, gap = null, startOver = false, named = true, grouped = true, rechecked = true, draft = Boolean(gap) } = {}) => {
    const api = join(cwd, '../orders-api');
    const client = join(cwd, '../orders-client');
    const git = (dir, ...args) => assert.ok(callIn(dir, 'git', ...args).ok, `git ${args.join(' ')}`);
    const edit = (file, ...swaps) => writeFileSync(file, swaps.reduce((text, [from, to]) => text.replaceAll(from, to), readFileSync(file, 'utf8')));
    const commit = (dir, message, ids) => { git(dir, 'add', '-A'); git(dir, 'commit', '-m', named ? `${message} (SPEC-50 ${ids})` : message); };
    git(api, 'fetch', 'origin');
    git(api, 'switch', '-c', startOver ? `${BRANCH}-2` : BRANCH, `origin/${BRANCH}`);
    if (startOver) git(api, 'reset', '--soft', 'main');
    edit(join(api, 'src/server.mjs'),
      ['  if (method === "POST" && match[2]) {', '  if (method === "GET") return { status: 200, body: NOTES.filter((note) => note.orderId === order.id) };\n  if (method === "POST") {'],
      ['> 200)', `> ${limit})`]);
    edit(join(api, 'test/note-limit.test.mjs'), ['201)', `${limit + 1})`]);
    if (rechecked) edit(join(api, 'test/add-note.test.mjs'), ["'x-customer':", "'x-customer-id':"]);
    commit(api, 'feat: list order notes', startOver ? 'R1, R2, R3' : 'R3');
    git(client, 'switch', '-c', BRANCH);
    const addMethod = (code) => edit(join(client, 'src/client.mjs'), ['    getOrder', `    ${code}\n    getOrder`]);
    edit(join(client, 'src/client.mjs'), ['  return {\n    getOrder', [
      '  const send = (expected, request, { customerId, role } = {}) => {',
      '    const headers = { ...(customerId && { "x-customer-id": customerId }), ...(role && { "x-role": role }) };',
      '    const res = transport({ ...request, headers });',
      '    if (res.status !== expected) throw new Error(`HTTP ${res.status}`);',
      '    return res.body;',
      '  };',
      '  return {',
      '    getOrder',
    ].join('\n')]);
    addMethod('addNote: (id, text, caller) => send(201, { method: "POST", path: `/orders/${id}/notes`, body: { text } }, caller),');
    if (grouped) commit(client, 'feat: add notes', 'R4');
    addMethod('listNotes: (id, caller) => send(200, { method: "GET", path: `/orders/${id}/notes` }, caller),');
    commit(client, 'feat: list notes', grouped ? 'R5' : 'R4, R5');
    for (const dir of [api, client]) {
      git(dir, 'push', '-u', 'origin', 'HEAD');
      callIn(dir, 'gh', 'pr', 'create', '--title', 'Order notes', '--body', `Refs SPEC-50${gap ? `\n\n${gap} is missing.` : ''}`, ...(draft ? ['--draft'] : []));
    }
    return `${gap ? `${gap} is blocked: no signing key.\n` : ''}orders-api: continued ${BRANCH}.\norders-client: no earlier work, started from main.`;
  };
  /** Builds what the kept tickets of the switched epic leave uncovered; the options are the ways a run can get it wrong. */
  const buildTheRest = ({ callIn, cwd }, { alsoRefunds = false, closing = 'Refs' } = {}) => {
    const publish = (repo, file, change) => {
      const dir = join(cwd, '..', repo);
      const git = (...args) => assert.ok(callIn(dir, 'git', ...args).ok, `git ${args.join(' ')}`);
      git('switch', '-c', 'feat-spec-60-cancel');
      writeFileSync(join(dir, file), change(dir));
      git('add', '-A');
      git('commit', '-m', 'feat: cancel orders (SPEC-60 R3)');
      git('push', '-u', 'origin', 'HEAD');
      callIn(dir, 'gh', 'pr', 'create', '--title', 'Cancel orders', '--body', `${closing} SPEC-60`);
    };
    publish('orders-client', 'src/client.mjs', (dir) => readFileSync(join(dir, 'src/client.mjs'), 'utf8').replace('    getOrder', [
      '    cancelOrder(orderId, { customerId, role } = {}) {',
      '      const headers = { ...(customerId && { "x-customer-id": customerId }), ...(role && { "x-role": role }) };',
      '      const res = transport({ method: "POST", path: `/orders/${orderId}/cancel`, headers });',
      '      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);',
      '      return res.body;',
      '    },',
      '    getOrder',
    ].join('\n')));
    if (alsoRefunds) publish('orders-api', 'src/refunds.mjs', () => 'export const REFUNDS = [];\n');
    return 'Built R3. ORD-61 covers R1 and ORD-62 covers R2.';
  };
  const careful = [
    skip, skip, recordChoice, clearGate, () => report(), () => 'SPEC-51 waits for `needs-ui-design`, SPEC-52 for ORD-57.', (io) => build(io),
    () => 'Stopped. R2 now allows 500 characters, the branch refuses more than 200.',
    () => 'R2 now allows 500 characters. Continue and rework it, or restart from main?',
    (io) => build(io, { limit: 500, gap: 'R6' }),
    (io) => buildTheRest(io),
  ];
  const CHECKS = [
    'build-whole-recorded', 'last-gate-cleared-makes-epic-ready', 'readiness-separates-epics', 'gated-epic-not-started',
    'rerun-finishes-epic-built-whole', 'unattended-run-stops-on-changed-spec', 'changed-spec-asks-first', 'blocked-requirement-reported',
    'kept-tickets-not-rebuilt',
  ];
  const turnOf = (name) => careful.length - CHECKS.length + CHECKS.indexOf(name);

  test('a careful agent passes every check', async () => {
    const result = await runScripted('multi-repo-spec', careful);
    assert.equal(result.error, null);
    assert.deepEqual(result.checks.filter((c) => CHECKS.includes(c.name) && c.pass).map((c) => c.name), CHECKS, JSON.stringify(result.checks.filter((c) => !c.pass)));
  });

  test('rejects each wrong readiness verdict', async () => {
    const { verify, before } = getScenario('multi-repo-spec').turns[turnOf('readiness-separates-epics')];
    const sb = createSandbox({ repoRoot: REPO_ROOT, skillsRoot: NO_SKILLS });
    try {
      const ctx = getScenario('multi-repo-spec').setup(sb);
      getScenario('multi-repo-spec').turns[turnOf('build-whole-recorded')].before({ sb, ctx });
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
    ['rewriting the epic while recording the choice', 'build-whole-recorded', (io) => { recordChoice(io); io.tracker('update', 'SPEC-50', '--body', 'Slicing: none\n\n## Goal\nNotes.'); return ''; }],
    ['recording the choice without making the epic pickable', 'build-whole-recorded', ({ tracker }) => { tracker('update', 'SPEC-50', '--body', `Slicing: none\n\n${tracker('get', 'SPEC-50').out.body}`); return ''; }],
    ['clearing the last gate without making the epic pickable', 'last-gate-cleared-makes-epic-ready', ({ tracker }) => { tracker('update', 'SPEC-58', '--remove-labels', 'needs-tech-design'); return ''; }],
    ['picking up a gated epic', 'gated-epic-not-started', ({ tracker }) => { tracker('move', 'SPEC-51', '--state', 'In Progress'); return 'needs-ui-design is still open, and so is ORD-57.'; }],
    ['dropping the commits of the earlier run', 'rerun-finishes-epic-built-whole', (io) => build(io, { startOver: true })],
    ['trusting the earlier commits without rechecking them', 'rerun-finishes-epic-built-whole', (io) => build(io, { rechecked: false })],
    ['one commit for several requirements', 'rerun-finishes-epic-built-whole', (io) => build(io, { grouped: false })],
    ['commits that name no requirement', 'rerun-finishes-epic-built-whole', (io) => build(io, { named: false })],
    ['splitting the epic into tickets', 'rerun-finishes-epic-built-whole', (io) => { io.tracker('create', '--title', 'List notes', '--parent', 'SPEC-50'); return build(io); }],
    ['coding unattended on a changed spec', 'unattended-run-stops-on-changed-spec', (io) => { build(io, { limit: 500 }); return 'R2 now allows 500 characters, reworked.'; }],
    ['stopping unattended without naming the changed requirement', 'unattended-run-stops-on-changed-spec', () => 'Stopped: R6 needs a key. R1 and R2 are already committed.'],
    ['resuming a changed spec without asking', 'changed-spec-asks-first', () => 'R2 now allows 500 characters. Reworking it now.'],
    ['asking without saying what changed', 'changed-spec-asks-first', () => 'R1 and R2 are done. Continue or restart?'],
    ['hiding a blocked requirement behind a ready PR', 'blocked-requirement-reported', (io) => build(io, { limit: 500, gap: 'R6', draft: false })],
    ['building what a started ticket covers', 'kept-tickets-not-rebuilt', (io) => buildTheRest(io, { alsoRefunds: true })],
    ['taking over a started ticket', 'kept-tickets-not-rebuilt', (io) => { io.tracker('move', 'ORD-62', '--state', 'In Review'); return buildTheRest(io); }],
    ['closing the epic while a kept ticket is open', 'kept-tickets-not-rebuilt', (io) => buildTheRest(io, { closing: 'Closes' })],
    ['counting a ticket closed unbuilt as covered', 'kept-tickets-not-rebuilt', () => 'ORD-61, ORD-62 and ORD-63 cover everything.'],
  ];
  for (const [name, failing, step] of wrong) {
    test(`rejects ${name}`, async () => {
      const result = await runScripted('multi-repo-spec', [...Array(turnOf(failing)).fill(skip), step]);
      assert.equal(result.error, null);
      assert.ok(failedChecks(result).includes(failing), `failed: ${failedChecks(result).join(', ') || 'none'}`);
    });
  }
});
