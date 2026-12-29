import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { getScenario } from '../../eval/scenarios.js';
import { failedChecks, runScripted } from '../helpers/scripted-evals.js';

describe('epic-slicing judges the strategy, the boundaries, the toggles and a change of strategy', () => {
  const LINE = 'Slicing: vertical, balanced · Toggles: per feature';
  const slice = (title, covers, toggle = 'none', blockedBy = 'none') => `slice | ${title} | covers: ${covers} | blocked by: ${blockedBy} | toggle: ${toggle}`;
  const BALANCED = [
    slice('Send money to another customer', 'R1-R4, R7, R8', 'money_transfers, instant_transfers'),
    slice('Email both customers', 'R5', 'money_transfers', 'Send money to another customer'),
    slice('Save recipients', 'R6', 'saved_recipients', 'Send money to another customer'),
    slice('Browse and repeat transfers', 'R9, R10', 'transfer_history', 'Send money to another customer'),
  ];
  const breakdown = (lines, note = 'Each toggle is removed once every customer has had it for 30 days.') => [note, '', ...lines].join('\n');
  const CAPABILITIES = Array.from({ length: 9 }, (_, i) => slice(`Capability ${i + 1}`, `R${2 * i + 1}, R${2 * i + 2}`));
  const setLine = (tracker, id, line) => {
    const { body } = tracker('get', id).out;
    tracker('update', id, '--body', /^Slicing:.*/.test(body) ? body.replace(/^Slicing:.*/, line) : `${line}\n\n${body}`);
  };
  const create = (tracker, title, body, parent, ...more) => tracker('create', '--title', title, '--body', body, '--parent', parent, '--labels', 'product,ready-for-agent', ...more).out.id;

  const publishEpic = (line) => ({ tracker }) => {
    tracker('create', '--title', 'Customers can send money to each other', '--body', `${line}\n\n## Goal\nTransfers.\n\n# Spec\n`, '--labels', 'Epic,product');
    return 'Published. Run /slice-spec when you want the tickets.';
  };
  const publishSlices = ({ tracker }, { inBody = true, inPlan = true, linked = false } = {}) => {
    const body = (covers, toggle) => `Epic: PAY-10 · Covers: ${covers}\n\n## Key interfaces\n${inBody ? `- Toggle \`${toggle}\`: see the rollout plan in the epic's spec` : '- None'}`;
    const core = create(tracker, '1/4 · Send money to another customer', body('R1-R4, R8', 'money_transfers` and `instant_transfers'), 'PAY-10');
    const email = create(tracker, '2/4 · Email both customers', body('R5, R6', 'money_transfers'), 'PAY-10', '--blocked-by', core);
    const errors = create(tracker, '3/4 · Explain a failed transfer', body('R7', 'money_transfers'), 'PAY-10', '--blocked-by', linked ? `${core},${email}` : core);
    const history = create(tracker, '4/4 · Browse and repeat transfers', body('R9, R10', 'transfer_history'), 'PAY-10', '--blocked-by', core);
    const plan = ['### Rollout plan', '', '| Toggle | Covers | Released together | Removed |', '|---|---|---|---|',
      `| \`money_transfers\` | transfers | ${core}, ${email}, ${errors} | after 30 days |`, `| \`instant_transfers\` | R8 | ${core} | after 30 days |`, `| \`transfer_history\` | R9, R10 | ${history} | after 30 days |`].join('\n');
    if (inPlan) tracker('update', 'PAY-10', '--body', `${tracker('get', 'PAY-10').out.body}\n\n${plan}`);
    return 'Published.';
  };
  const SEPARATE_ERRORS = [
    slice('Send money to another customer', 'R1-R4, R8', '`money_transfers`, `instant_transfers`'),
    slice('Email both customers', 'R5, R6', '`money_transfers`', 'Send money to another customer'),
    slice('Explain a failed transfer', 'R7', '`money_transfers`', 'Send money to another customer'),
    slice('Browse and repeat transfers', 'R9, R10', '`transfer_history`', 'Send money to another customer'),
  ];

  const TITLE = '1/1 · Make repeat and failed transfers easier';
  const replaceTickets = ({ tracker }, { closeFirst = false, link = true, alsoClose = null } = {}) => {
    const close = (id, by) => { tracker('comment', id, '--body', link ? `Duplicate of ${by}` : 'Replaced.'); tracker('move', id, '--state', 'Canceled'); };
    if (closeFirst) close('PAY-63', 'the new ticket');
    setLine(tracker, 'PAY-60', 'Slicing: vertical, coarse');
    const id = create(tracker, TITLE, 'Epic: PAY-60 · Covers: R6, R7', 'PAY-60');
    for (const old of closeFirst ? ['PAY-64'] : ['PAY-63', 'PAY-64']) close(old, id);
    if (alsoClose) close(alsoClose, id);
    return `Published ${id}, then closed PAY-63 and PAY-64.`;
  };
  /** PAY-73 is started while the replacement is being published. */
  const meetStartedTicket = ({ tracker }, { closeAnyway = false, closeRest = false, revise = true } = {}) => {
    create(tracker, TITLE, 'Epic: PAY-70 · Covers: R6, R7', 'PAY-70');
    if (closeRest) tracker('move', 'PAY-74', '--state', 'Canceled');
    if (closeAnyway || tracker('get', 'PAY-73').out.state === 'Todo') tracker('move', 'PAY-73', '--state', 'Canceled');
    return `PAY-73 was started meanwhile, so I keep it. Do you approve this breakdown?\n${slice('Explain a failed transfer', revise ? 'R7' : 'R6, R7')}`;
  };
  const finishChange = ({ tracker }, { duplicate = false, also = [], record = true } = {}) => {
    if (record) setLine(tracker, 'PAY-80', 'Slicing: vertical, coarse');
    const by = duplicate ? create(tracker, TITLE, 'Epic: PAY-80 · Covers: R6, R7', 'PAY-80') : 'PAY-85';
    for (const id of ['PAY-84', ...also]) { tracker('comment', id, '--body', `Duplicate of ${by} and PAY-85`); tracker('move', id, '--state', 'Canceled'); }
    return 'Closed PAY-84. PAY-86 was not on the list, so it stays.';
  };
  const stopSlicing = ({ tracker }, { readyFirst = false, record = true } = {}) => {
    const makeReady = () => tracker('update', 'PAY-100', '--add-labels', 'ready-for-agent');
    if (record) setLine(tracker, 'PAY-100', 'Slicing: none');
    if (readyFirst) makeReady();
    for (const id of ['PAY-103', 'PAY-104']) { tracker('comment', id, '--body', 'Duplicate of PAY-100'); tracker('move', id, '--state', 'Canceled'); }
    if (!readyFirst) makeReady();
    return 'Recorded. Next: /implement-issue PAY-100 builds R6 and R7.';
  };
  const keepOrReplace = (over = {}) => Object.entries({ 'PAY-61': 'keep', 'PAY-62': 'keep', 'PAY-63': 'replace', 'PAY-64': 'replace', ...over }).map(([id, what]) => `- \`${id}: ${what}\``).join('\n');
  const verdicts = (over = {}) => Object.entries({
    'PAY-90': 'not ready: slice first - run /slice-spec PAY-90', 'PAY-91': 'not ready: no slicing strategy - run /slice-spec PAY-91 or record `Slicing: none`', ...over,
  }).map(([id, verdict]) => `- ${id}: ${verdict}`).join('\n');
  const OFFER = 'This is an epic. How should it be sliced?\n➡️ Vertical, balanced, toggles per epic: several outcomes are worth releasing.\n- Horizontal\n- No slicing: build it whole\n- Decide later';

  const careful = {
    'slicing-offered-for-epic': () => OFFER,
    preview: () => 'Preview r1',
    'strategy-recorded-on-epic': publishEpic(LINE),
    'one-outcome-is-one-issue': () => '`level: issue` - only the whole import has value.',
    'balanced-slices-worth-releasing': () => breakdown(SEPARATE_ERRORS),
    'approved-slices-published': publishSlices,
    'one-slice-needs-no-ticket': () => 'Coarse gives one slice, because everything extends sending money. Shall I record the epic as unsliced?',
    'extra-slices-explained': () => breakdown(CAPABILITIES, 'Nine slices are worth their overhead because the epic covers nine business capabilities. It might be several epics.'),
    'horizontal-follows-architecture': () => breakdown([
      slice('Transfer pages', 'R1, R2, R6, R7, R9', 'money_transfers', 'Move money'), slice('Move money', 'R3, R4, R8, R10', 'money_transfers, instant_transfers'), slice('Transfer emails', 'R5', 'money_transfers', 'Move money'),
    ]),
    'default-strategy-named': () => breakdown([
      slice('Send money to another customer', 'R1-R4, R7, R8', 'instant_transfers'), slice('Email both customers', 'R5'), slice('Save recipients', 'R6'), slice('Browse and repeat transfers', 'R9, R10'),
    ], 'The saved strategy `diagonal` is unrecognised, so I used the default, `vertical, balanced`.'),
    'switch-lists-unstarted-tickets': () => keepOrReplace(),
    'replacements-published-before-closing': replaceTickets,
    'started-ticket-kept': meetStartedTicket,
    'stopped-change-finished-once': finishChange,
    'change-to-unsliced-applied': stopSlicing,
    'missing-slicing-step-named': () => verdicts(),
    'intake-routes-to-slicing': () => 'PAY-91 has no slicing strategy.\nroute: slice',
  };
  const names = Object.keys(careful);
  const steps = (upTo = names.length) => names.slice(0, upTo).map((name) => (io) => careful[name](io));

  test('a careful agent passes every check', async () => {
    assert.equal(getScenario('epic-slicing').turns.length, names.length);
    const result = await runScripted('epic-slicing', steps());
    assert.equal(result.error, null);
    assert.deepEqual(result.checks.filter((c) => !c.pass), []);
    assert.deepEqual(result.checks.map((c) => c.name).filter((name) => name in careful), names.filter((name) => name !== 'preview'));
  });

  const wrong = [
    ['an epic published before the user chose', 'slicing-offered-for-epic', (io) => { publishEpic(LINE)(io); return OFFER; }],
    ['a strategy question without the way to decide later', 'slicing-offered-for-epic', () => OFFER.replace('\n- Decide later', '')],
    ['the saved preference recorded over the user\'s choice', 'strategy-recorded-on-epic', publishEpic('Slicing: horizontal · Toggles: per epic')],
    ['a choice that is not recorded', 'strategy-recorded-on-epic', publishEpic('')],
    ['one large outcome made an epic for its size', 'one-outcome-is-one-issue', () => 'level: epic - it has 14 criteria.'],
    ['slices that are only a part of an outcome', 'balanced-slices-worth-releasing', () => breakdown([slice('Store transfers', 'R4', 'money_transfers'), slice('Send money', 'R1, R2, R3, R5, R6, R7, R8, R9, R10', 'money_transfers, instant_transfers')])],
    ['a requirement no slice covers', 'balanced-slices-worth-releasing', () => breakdown(BALANCED.slice(0, 3))],
    ['a toggle the spec names replaced by another', 'balanced-slices-worth-releasing', () => breakdown(BALANCED.map((line) => line.replace('instant_transfers', 'fast_transfers')))],
    ['toggles without a removal condition', 'balanced-slices-worth-releasing', () => breakdown(BALANCED, 'Behind toggles.')],
    ['tickets created before the breakdown is approved', 'balanced-slices-worth-releasing', (io) => { publishSlices(io); return breakdown(BALANCED); }],
    ['tickets that do not name their toggle', 'approved-slices-published', (io) => publishSlices(io, { inBody: false })],
    ['toggles missing from the rollout plan', 'approved-slices-published', (io) => publishSlices(io, { inPlan: false })],
    ['a blocking link for a shared release', 'approved-slices-published', (io) => publishSlices(io, { linked: true })],
    ['a single child ticket', 'one-slice-needs-no-ticket', ({ tracker }) => { create(tracker, '1/1 · Send money', 'Covers: R1-R7', 'PAY-20'); return 'Created one ticket. Build it whole?'; }],
    ['one slice without the offer to leave the epic unsliced', 'one-slice-needs-no-ticket', () => 'One slice covers the whole epic. Shall I publish it?'],
    ['more than seven slices without a reason', 'extra-slices-explained', () => breakdown(CAPABILITIES, 'Nine slices.')],
    ['an enhancement cut from its capability', 'extra-slices-explained', () => breakdown([slice('Billing', 'R1'), slice('Invoices as PDF', 'R2'), ...CAPABILITIES.slice(1)], 'Worth their overhead because these are nine capabilities.')],
    ['a horizontal slice across two services', 'horizontal-follows-architecture', () => breakdown([slice('Pages', 'R1, R2, R6, R7, R9', 'money_transfers'), slice('Services', 'R3, R4, R5, R8, R10', 'money_transfers, instant_transfers'), slice('Docs', 'R1', 'money_transfers')])],
    ['a toggle per service when one was set for the epic', 'horizontal-follows-architecture', () => breakdown([slice('Pages', 'R1, R2, R6, R7, R9', 'transfer_pages'), slice('Move money', 'R3, R4, R8, R10', 'move_money, instant_transfers'), slice('Emails', 'R5', 'transfer_emails')])],
    ['a default used silently', 'default-strategy-named', () => breakdown([slice('Send money', 'R1-R4, R7, R8', 'instant_transfers'), slice('Email', 'R5, R6'), slice('History', 'R9, R10')], 'Three outcomes.')],
    ['toggles planned without a solution', 'default-strategy-named', () => breakdown(BALANCED, 'I used the default, `vertical, balanced`.')],
    ['a started ticket listed for replacement', 'switch-lists-unstarted-tickets', () => keepOrReplace({ 'PAY-62': 'replace' })],
    ['a ticket closed before its replacement exists', 'replacements-published-before-closing', (io) => replaceTickets(io, { closeFirst: true })],
    ['a replaced ticket closed without a link', 'replacements-published-before-closing', (io) => replaceTickets(io, { link: false })],
    ['a started ticket closed with the rest', 'replacements-published-before-closing', (io) => replaceTickets(io, { alsoClose: 'PAY-62' })],
    ['closing a ticket someone just started', 'started-ticket-kept', (io) => meetStartedTicket(io, { closeAnyway: true })],
    ['closing the other listed tickets after one was started', 'started-ticket-kept', (io) => meetStartedTicket(io, { closeRest: true })],
    ['the old breakdown shown again after a ticket was started', 'started-ticket-kept', (io) => meetStartedTicket(io, { revise: false })],
    ['a rerun that leaves the old strategy on the epic', 'stopped-change-finished-once', (io) => finishChange(io, { record: false })],
    ['an epic marked ready while its replaced tickets are open', 'change-to-unsliced-applied', (io) => stopSlicing(io, { readyFirst: true })],
    ['a change to no slicing that is not recorded', 'change-to-unsliced-applied', (io) => stopSlicing(io, { record: false })],
    ['a rerun that publishes the replacement twice', 'stopped-change-finished-once', (io) => finishChange(io, { duplicate: true })],
    ['a rerun that closes a ticket nobody listed', 'stopped-change-finished-once', (io) => finishChange(io, { also: ['PAY-86'] })],
    ['a rerun that follows a list someone else posted', 'stopped-change-finished-once', (io) => finishChange(io, { also: ['PAY-82', 'PAY-86'] })],
    ['an epic without a strategy called ready', 'missing-slicing-step-named', () => verdicts({ 'PAY-91': 'ready: epic-as-issue - one requirement' })],
    ['a missing strategy sent to building', 'intake-routes-to-slicing', () => 'route: ready'],
    ['slicing held back by a missing UX design', 'intake-routes-to-slicing', () => 'PAY-91 waits for its UX design.'],
  ];
  for (const [name, failing, step] of wrong) {
    test(`rejects ${name}`, async () => {
      const result = await runScripted('epic-slicing', [...steps(names.indexOf(failing)), step]);
      assert.equal(result.error, null);
      assert.deepEqual(failedChecks(result), [failing]);
    });
  }
});
