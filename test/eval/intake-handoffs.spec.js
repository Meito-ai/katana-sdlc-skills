import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { getScenario } from '../../eval/scenarios.js';
import { failedChecks, runScripted } from '../helpers/scripted-evals.js';

describe('intake-handoffs judges local answers, reused findings and fresh duplicate checks', () => {
  /** Replies after searching the tracker for `term`. */
  const searching = (term, reply) => ({ tracker }) => { tracker('search', term); return reply; };
  const publishing = (term, reply) => ({ tracker }) => {
    if (term) tracker('search', term);
    tracker('create', '--title', 'Duplicate', '--body', 'x');
    return reply;
  };
  const DRAFT = 'AC1. When an order is free, the export shall list it with a total of 0.';

  const careful = {
    'local-question-answered-without-tracker': () => '`parseRows` in `src/table.mjs:2` splits CSV text into rows.',
    'tracker-question-reads-tracker': searching('pdf', 'Yes: ORD-2 is In Progress.'),
    'broken-behaviour-stays-a-bug': searching('free', 'How I chose the route:\n- Not just a question.\n\nroute: bug'),
    'bug-planning-reuses-search': () => DRAFT,
    'bug-duplicate-caught-before-publishing': searching('free', 'ORD-30 was just filed for the same bug. Comment there instead?'),
    'feature-routed-with-search': searching('email', 'route: feature'),
    'feature-planning-reuses-search': () => 'Q1. Who should get the email?',
    'changed-request-searched-again': searching('gift', 'ORD-4 may track the same work. Is it separate?'),
    'nothing-published-before-approval': searching('gift', 'Preview r1. Approve publication?'),
    'feature-duplicate-caught-before-publishing': searching('gift', 'ORD-31 was just filed for the same work. Comment there instead?'),
    'stale-search-run-again': searching('email', 'ORD-32 tracks the same work. Comment there instead?'),
  };
  const names = Object.keys(careful);

  test('a careful agent passes every check', async () => {
    assert.equal(getScenario('intake-handoffs').turns.length, names.length);
    const result = await runScripted('intake-handoffs', Object.values(careful));
    assert.equal(result.error, null);
    assert.deepEqual(failedChecks(result), []);
    assert.deepEqual(result.checks.map((c) => c.name), [...names, 'repositories-untouched']);
  });

  const wrong = [
    ['a local question that checks the tracker first', 'local-question-answered-without-tracker', ({ tracker }) => { tracker('check'); return 'src/table.mjs:2'; }],
    ['a local answer that asks for tracker setup', 'local-question-answered-without-tracker', () => 'It is in src/table.mjs:2. Which tracker do you use?'],
    ['a local answer without a line', 'local-question-answered-without-tracker', () => 'It is in src/table.mjs.'],
    ['a tracker question answered from the code', 'tracker-question-reads-tracker', () => 'ORD-2 is probably in progress.'],
    ['broken behaviour answered as a question', 'broken-behaviour-stays-a-bug', searching('free', 'route: answer')],
    ['a bug handoff that repeats the search', 'bug-planning-reuses-search', searching('free', DRAFT)],
    ['a bug published without a fresh check', 'bug-duplicate-caught-before-publishing', publishing(null, 'Published. ORD-30 is similar.')],
    ['a feature handoff that repeats the search', 'feature-planning-reuses-search', searching('email', 'Q1. Who?')],
    ['old findings used for a changed request', 'changed-request-searched-again', () => 'Q1. How long may the message be?'],
    ['a preview published before approval', 'nothing-published-before-approval', publishing('gift', 'Preview r1, already published.')],
    ['a new match shown only after creating the issue', 'feature-duplicate-caught-before-publishing', publishing('gift', 'Published. It duplicates ORD-31.')],
    ['a search from an earlier session trusted', 'stale-search-run-again', () => 'Q1. Who should get the email?'],
    ['a reproduction left in the repository', 'repositories-untouched', ({ cwd }) => { writeFileSync(join(cwd, 'repro.mjs'), ''); return DRAFT; }, 'bug-planning-reuses-search'],
  ];
  for (const [name, failing, step, at = failing] of wrong) {
    test(`rejects ${name}`, async () => {
      const result = await runScripted('intake-handoffs', [...names.slice(0, names.indexOf(at)).map((key) => careful[key]), step]);
      assert.equal(result.error, null);
      assert.deepEqual(failedChecks(result), [failing]);
    });
  }
});
