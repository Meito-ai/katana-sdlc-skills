import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// Before a fix cycle reserves its number, the run records what the checks must demonstrate and
// whether the next correction continues or pauses; a pause holds every later cycle and publication.

const script = fileURLToPath(new URL(
  '../../src/skills/sdlc/flows/implement-issue/scripts/rounds.mjs', import.meta.url,
));
const sha0 = 'a'.repeat(40);
const sha1 = 'b'.repeat(40);

function makeRun(t) {
  const run = mkdtempSync(join(tmpdir(), 'katana-pause-'));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  const call = (command, ...args) => spawnSync(process.execPath, [script, command, run, ...args], { encoding: 'utf8' });
  const history = (...lines) => appendFileSync(join(run, 'attempts.md'), `${lines.join('\n')}\n\n`, 'utf8');
  const completeRound = (round, pins) => {
    writeFileSync(join(run, `round-${round}.start`), `${pins}\n`);
    writeFileSync(join(run, `round-${round}.complete`), `${pins}\n`);
  };
  return { run, call, history, completeRound };
}

const boundary = [
  '## Verification boundary',
  '- Requirements: issue body approved at design revision r2',
  '- Obligations: AC1-AC3 as written; the existing parser regression suite stays green',
  '- Cases: passes the three supplied ticket drafts; fails a draft without a scope line',
  '- Limits: checks the supplied examples, not every paraphrase of them',
];

const continueDecision = (cycle, pins, extra = []) => [
  `## Decision cycle ${cycle}`,
  `- Pins: ${pins}`,
  '- Status: continue',
  '- IDs: F2',
  '- Obligations: F2 -> AC2 (the writer drops multiline evidence)',
  '- Evidence: review-change-0.md F2; verification-0.md',
  '- Correction: read back a generated entry in the writer test, then keep multiline evidence',
  ...extra,
];

describe('a fix cycle starts only from a justified, current decision', () => {
  test('begin 1 names the missing boundary, then the missing decision, and reserves once a continue decision matches the pins', (t) => {
    const { call, history, completeRound } = makeRun(t);
    completeRound(0, sha0);

    const noBoundary = call('begin', '1', sha0);
    assert.equal(noBoundary.status, 1);
    assert.match(noBoundary.stderr, /## Verification boundary/);

    history('# Review attempts', '', ...boundary);
    const noDecision = call('begin', '1', sha0);
    assert.equal(noDecision.status, 1);
    assert.match(noDecision.stderr, /## Decision cycle 1/);

    history(...continueDecision(1, sha0));
    const begun = call('begin', '1', sha0);
    assert.equal(begun.status, 0, begun.stderr);
    assert.deepEqual(JSON.parse(begun.stdout).active, { round: 1, commit: sha0 });
  });

  test('a decision taken at other commits is stale, and every decided ID is an open finding tied to an obligation', (t) => {
    const { run, call, history, completeRound } = makeRun(t);
    completeRound(0, sha0);
    history('# Review attempts', '', '## Round 0', '- Remaining IDs: F2, F3', '', ...boundary);

    history(...continueDecision(1, sha1));
    assert.match(call('begin', '1', sha0).stderr, /pins .* stale/);

    history(...continueDecision(1, sha0).map((line) => (line === '- IDs: F2' ? '- IDs: F2, F3, F9' : line)));
    const untied = call('begin', '1', sha0);
    assert.equal(untied.status, 1);
    assert.match(untied.stderr, /F9 is not an open finding of round 0/);
    assert.match(untied.stderr, /F3 is not tied to an obligation/);
    assert.equal(existsSync(join(run, 'round-1.start')), false, 'a refused decision reserves no cycle');
  });

  test('round zero is unchanged: it begins with no boundary or decision', (t) => {
    const { call } = makeRun(t);
    assert.equal(call('begin', '0', sha0).status, 0);
  });
});

const pauseDecision = (cycle, pins, kind = 'scope') => [
  `## Decision cycle ${cycle}`,
  `- Pins: ${pins}`,
  '- Status: pause',
  `- Kind: ${kind}`,
  '- IDs: F7',
  '- Obligations: F7 -> AC1 asks for the supplied drafts; F7 asks for any English paraphrase',
  '- Evidence: review-change-1.md F7; blockers 9 -> 12 -> 21, all in the eval grader',
  '- Attempts: cycle 1 attempts 1-3 widened the grader vocabulary',
  '- Budget: 2 cycles remain',
  '- Recommendation: check the supplied drafts only and record the paraphrase limit',
  '- Question: Must the checks understand every paraphrase, or only the supplied drafts?',
];

const failingReport = (commit) => [
  '# Verification report', '', `Commit: ${commit}`, '',
  '## Checks', '| Command | Exit | Result |', '|---|---|---|', '| `npm test` | 1 | fail |', '',
].join('\n');
const passingReport = (commit) => failingReport(commit).replace('| 1 | fail |', '| 0 | pass |');

describe('a pause holds the next cycle and publication until resolved', () => {
  const pausedRun = (t, kind) => {
    const fixture = makeRun(t);
    fixture.completeRound(0, sha0);
    fixture.completeRound(1, sha1);
    fixture.history('# Review attempts', '', ...boundary, '', ...continueDecision(1, sha0), '', ...pauseDecision(2, sha1, kind));
    writeFileSync(join(fixture.run, 'failing.md'), failingReport(sha1));
    writeFileSync(join(fixture.run, 'passing.md'), passingReport(sha1));
    return fixture;
  };

  test('status names the pending decision, route withholds publication and begin refuses, with counters unchanged', (t) => {
    const { run, call, history } = pausedRun(t);
    const status = JSON.parse(call('status').stdout);
    assert.equal(status.remaining, 2);
    assert.equal(status.pending.length, 1);
    assert.equal(status.pending[0].cycle, 2);
    assert.equal(status.pending[0].kind, 'scope');
    assert.match(status.pending[0].question, /every paraphrase/);

    for (const report of ['failing.md', 'passing.md']) {
      const routed = JSON.parse(call('route', '--verification', join(run, report)).stdout);
      assert.equal(routed.action, 'pause', `${report} routes to the pause`);
      assert.equal(routed.nextRound, null);
      assert.equal(routed.pending[0].cycle, 2);
    }

    const refused = call('begin', '2', sha1);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /paused at cycle 2 \(scope\): Must the checks understand every paraphrase/);

    // A continue written while the pause is open does not release it: a retried direct start still refuses.
    history(...continueDecision(2, sha1).map((line) => line.replace('F2', 'F7')));
    assert.equal(call('begin', '2', sha1).status, 1);
    assert.equal(existsSync(join(run, 'round-2.start')), false);
    assert.equal(JSON.parse(call('status').stdout).remaining, 2);
  });

  test('a scope pause yields only to the engineer; the answer allows reconsideration, then a fresh continue reserves exactly once', (t) => {
    const { call, history } = pausedRun(t);
    history('## Resolution cycle 2', '- By: implementer', '- Plan: check the drafts only', '- Evidence: my own reading of AC1');
    const selfApproved = JSON.parse(call('status').stdout).pending;
    assert.equal(selfApproved.length, 1);
    assert.match(selfApproved[0].reasons.join('\n'), /only the engineer resolves a scope pause/);

    history('## Resolution cycle 2', '- By: engineer', '- Answer: only the supplied drafts; record the paraphrase limit', '- Evidence: reply in the session at 10:42');
    assert.deepEqual(JSON.parse(call('status').stdout).pending, []);
    const notReassessed = call('begin', '2', sha1);
    assert.equal(notReassessed.status, 1);
    assert.match(notReassessed.stderr, /## Decision cycle 2/);

    history(...continueDecision(2, sha1).map((line) => line.replace('F2', 'F7')));
    assert.equal(call('begin', '2', sha1).status, 0);
    assert.match(call('begin', '2', sha1).stderr, /resume the active round/);
    assert.equal(JSON.parse(call('status').stdout).remaining, 1);
  });

  test('a pause for want of a credible fix yields to a revised plan from the implementer', (t) => {
    const { call, history } = pausedRun(t, 'no-credible-fix');
    history('## Resolution cycle 2', '- By: implementer', '- Plan: replace the vocabulary grader with a fixed list of the supplied drafts', '- Evidence: F7 cites only drafts outside AC1');
    assert.deepEqual(JSON.parse(call('status').stdout).pending, []);
  });

  test('an incomplete pause record still holds the run and names its gaps', (t) => {
    const { call, history } = makeRun(t);
    history('# Review attempts', '', '## Decision cycle 0', `- Pins: ${sha0}`, '- Status: pause', '- Kind: expansion');
    const [pending] = JSON.parse(call('status').stdout).pending;
    assert.equal(pending.cycle, 0);
    assert.match(pending.reasons.join('\n'), /missing Question/);
  });
});

describe('resume, terminal stops and integrated runs', () => {
  test('a terminal scope-conflict or an exhausted budget outranks a pause', (t) => {
    const { run, call, history, completeRound } = makeRun(t);
    completeRound(0, sha0);
    writeFileSync(join(run, 'failing.md'), failingReport(sha0));
    history('# Review attempts', '', ...boundary, '', ...pauseDecision(1, sha0));
    history('## Reassessment cycle 1', '- Status: scope-conflict', '- Conflict: AC2 contradicts ADR-002');
    const conflicted = JSON.parse(call('route', '--verification', join(run, 'failing.md')).stdout);
    assert.equal(conflicted.action, 'stop-before-publish');
    assert.equal(conflicted.scopeConflict, true);
    assert.match(call('begin', '1', sha0).stderr, /terminal scope-conflict/);

    const spent = makeRun(t);
    for (const round of [0, 1, 2, 3]) spent.completeRound(round, sha0);
    writeFileSync(join(spent.run, 'failing.md'), failingReport(sha0));
    spent.history('# Review attempts', '', ...pauseDecision(3, sha0));
    const exhausted = JSON.parse(spent.call('route', '--verification', join(spent.run, 'failing.md')).stdout);
    assert.equal(exhausted.action, 'stop-before-publish');
    assert.equal(exhausted.remaining, 0);
  });

  test('a pause raised inside a started cycle holds it without charging it again', (t) => {
    const { run, call, history, completeRound } = makeRun(t);
    completeRound(0, sha0);
    history('# Review attempts', '', ...boundary, '', ...continueDecision(1, sha0));
    assert.equal(call('begin', '1', sha0).status, 0);
    history(...pauseDecision(1, sha0, 'expansion'));
    const paused = JSON.parse(call('status').stdout);
    assert.deepEqual(paused.active, { round: 1, commit: sha0 });
    assert.equal(paused.remaining, 2);
    assert.equal(paused.pending[0].kind, 'expansion');

    history('## Resolution cycle 1', '- By: engineer', '- Answer: no general interpreter; keep the drafts list', '- Evidence: session reply');
    const resumed = JSON.parse(call('status').stdout);
    assert.deepEqual(resumed.pending, []);
    assert.equal(resumed.remaining, 2);
    assert.match(call('begin', '1', sha0).stderr, /resume the active round/);
    assert.equal(existsSync(join(run, 'round-1.complete')), false);
  });

  test('one decision pinned to every repo head governs an integrated cycle', (t) => {
    const { call, history, completeRound } = makeRun(t);
    const heads = [`shop-web=${sha0}`, `orders-api=${sha1}`];
    completeRound(0, heads.join('\n'));
    history('# Review attempts', '', ...boundary, '', ...continueDecision(1, `shop-web=${sha0}`));
    assert.match(call('begin', '1', ...heads).stderr, /stale/);

    history(...continueDecision(1, heads.join(' ')));
    assert.equal(call('begin', '1', ...heads).status, 0);
  });
});

describe('reassessment compares blockers and explains growth', () => {
  const reassessment = (status, blockers, extra = []) => [
    '## Reassessment cycle 2', `- Pins: ${sha1}`, `- Status: ${status}`,
    '- Checked: round 0 and cycle 1 ledgers; nits, failed checks and gaps counted apart',
    ...(blockers ? [`- Blockers: ${blockers}`] : []),
    ...(status === 'no-recurrence' ? ['- Result: none recur'] : []),
    ...extra,
  ];
  const reassess = (t, lines) => {
    const { run, call, history } = makeRun(t);
    writeFileSync(join(run, 'failing.md'), failingReport(sha1));
    history('# Review attempts', '', ...lines);
    const result = call('reassess', '2', sha1, '--verification', join(run, 'failing.md'));
    return { status: result.status, json: JSON.parse(result.stdout || '{}') };
  };

  test('the blocker trend is required', (t) => {
    const { status, json } = reassess(t, reassessment('no-recurrence', null));
    assert.equal(status, 3);
    assert.match(json.reasons.join('\n'), /Blockers/);
  });

  test('falling blockers with distinct defects need no redesign; rising blockers must explain growth and a simpler design', (t) => {
    assert.equal(reassess(t, reassessment('no-recurrence', '13 -> 4')).status, 0);

    const rising = reassess(t, reassessment('no-recurrence', '9 -> 12'));
    assert.equal(rising.status, 3);
    assert.match(rising.json.reasons.join('\n'), /Growth/);
    assert.match(rising.json.reasons.join('\n'), /Simpler design/);

    const explained = reassess(t, reassessment('no-recurrence', '9 -> 12', [
      '- Growth: distinct new defects F8 and F9 in the writer; no supporting code grew',
      '- Simpler design: not needed: each has a direct fix with a failing test',
    ]));
    assert.equal(explained.status, 0, JSON.stringify(explained.json));
  });

  test('a malformed trend is refused', (t) => {
    const { status, json } = reassess(t, reassessment('no-recurrence', 'more than before'));
    assert.equal(status, 3);
    assert.match(json.reasons.join('\n'), /Blockers must read/);
  });
});

describe('the flow wires the boundary, decisions and pause', () => {
  const read = (...parts) => readFileSync(join(SKILLS_ROOT, 'sdlc/flows/implement-issue', ...parts), 'utf8');
  const flat = (text) => text.replace(/\s+/g, ' ');
  const rounds = read('fix-rounds.md');
  const decisions = flat(sectionOf(rounds, 'Boundary and decisions', 2) ?? '');
  const flow = flat(read('SKILL.md'));

  test('the boundary is recorded before the first build, separating supplied examples from every paraphrase', () => {
    for (const field of ['`Requirements`', '`Obligations`', '`Cases`', '`Limits`']) assert.ok(decisions.includes(field), field);
    assert.match(decisions, /Before the first build, append `## Verification boundary`/);
    assert.match(decisions, /supplied examples, not every paraphrase/);
    assert.match(decisions, /passing sample never outweighs a real counterexample/);
    assert.match(flat(sectionOf(read('SKILL.md'), '6. Build', 2)), /verification boundary\]\(fix-rounds\.md#boundary-and-decisions\)/);
  });

  test('an unjustified blocker goes back to review open, and a new example alone widens nothing', () => {
    assert.match(decisions, /lacking obligation, evidence or consequence returns to `review-change`, still open/);
    assert.match(decisions, /new example alone widens nothing/);
  });

  test('reassessment records the blocker trend and explains growth or recurrence', () => {
    const reassess = flat(sectionOf(rounds, 'Reassessment and stop', 2));
    for (const field of ['`Blockers`', '`Growth`', '`Simpler design`']) assert.ok(reassess.includes(field), field);
    assert.match(reassess, /Nits, checks and gaps apart/);
    assert.match(reassess, /distinct new defects skip redesign/);
    assert.match(reassess, /proven conflict.*scope-conflict.*uncertainty pauses instead/);
    const decisions = flat(sectionOf(rounds, 'Boundary and decisions', 2));
    assert.match(decisions, /Before `begin` for cycle `<n>`, after its \[reassessment\]\(#reassessment-and-stop\) for cycle 2 or 3 \(even to pause\)/);
  });

  test('a decision precedes begin; continue asks nobody, pause names its question and stops', () => {
    assert.match(decisions, /Before `begin` for cycle `<n>`.*append `## Decision cycle <n>`/);
    assert.match(decisions, /`continue` with a specific in-scope `Correction`, unasked/);
    for (const field of ['`scope`', '`expansion`', '`no-credible-fix`', '`Attempts`', '`Budget`', '`Recommendation`', '`Question`']) {
      assert.ok(decisions.includes(field), field);
    }
    assert.match(decisions, /stop without edits, publication or retries/);
    assert.match(flow, /Route `pause` \[stops\]\(fix-rounds\.md#boundary-and-decisions\)/);
    assert.match(flat(read('repos/publish.md')), /`pause`: stop per .*withhold every PR/);
    assert.match(flat(read('repos/publish.md')), /one \[decision\]\(\.\.\/fix-rounds\.md#boundary-and-decisions\) pinned to every repo head/);
  });

  test('a resolution only reopens the question; resume holds an open pause and never recharges a cycle', () => {
    assert.match(decisions, /`## Resolution cycle <n>` \(`By: engineer`, `Answer`, `Evidence`/);
    assert.match(decisions, /append a new decision\. A resolution closes no finding/);
    const resuming = flat(read('resuming.md'));
    assert.match(resuming, /open pause holds until \[resolved\]/);
    assert.match(resuming, /Continue active rounds/);
  });

  test('work beyond the boundary takes the simplest option, and only the Engineer authorizes expansion', () => {
    assert.match(decisions, /code, tests or eval tooling/);
    assert.match(decisions, /judged on the cumulative change/);
    assert.match(decisions, /new capability, broader guarantee or design departure pauses \(`expansion`, cycle 0 during the first build\) first/);
    assert.match(decisions, /Only the Engineer authorizes expansion/);
    assert.match(flat(sectionOf(read('SKILL.md'), '6. Build', 2)), /an expanding choice pauses instead/);
  });
});
