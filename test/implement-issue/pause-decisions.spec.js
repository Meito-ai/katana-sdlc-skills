import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, test } from 'node:test';

import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { allowCycle } from '../helpers/decisions.js';
import { SKILLS_ROOT, sectionOf } from '../helpers/skills.js';

// Before a fix cycle reserves its number, the run records what the checks must demonstrate and
// whether the next correction continues or pauses; a pause holds every later cycle and publication.

const script = fileURLToPath(new URL(
  '../../src/skills/sdlc/flows/implement-issue/scripts/rounds.mjs', import.meta.url,
));
const sha0 = 'a'.repeat(40);
const sha1 = 'b'.repeat(40);

/** A verification report stamped at one commit, or at each `<repo>=<sha>` participant. */
const stamped = (...pins) => ['# Verification report', '',
  ...(pins.some((pin) => pin.includes('='))
    ? ['## Participants', '| Repository | Role | Base | Revision |', '|---|---|---|---|',
      ...pins.map((pin) => `| ${pin.split('=')[0]} | target | base | ${pin.split('=')[1]} |`)]
    : [`Commit: ${pins[0]}`]),
  '', '## Checks', '| Command | Exit | Result |', '|---|---|---|', '| `npm test` | 1 | fail |', ''].join('\n');

function makeRun(t) {
  const run = mkdtempSync(join(tmpdir(), 'katana-pause-'));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  const call = (command, ...args) => spawnSync(process.execPath, [script, command, run, ...args], { encoding: 'utf8' });
  const history = (...lines) => appendFileSync(join(run, 'attempts.md'), `${lines.join('\n')}\n\n`, 'utf8');
  writeFileSync(join(run, 'verification-0.md'), stamped(sha0));
  writeFileSync(join(run, 'verification-1.md'), stamped(sha1));
  writeFileSync(join(run, 'integrated-1.md'), stamped(`shop-web=${sha0}`, `orders-api=${sha1}`));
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

const reportFor = (pins) => (pins.includes('=') ? 'integrated-1.md' : pins.includes(sha1) ? 'verification-1.md' : 'verification-0.md');
const continueDecision = (cycle, pins, extra = []) => [
  `## Decision cycle ${cycle}`,
  `- Pins: ${pins}`,
  '- Status: continue',
  '- IDs: F2',
  '- Obligations: F2 -> AC2 (the writer drops multiline evidence)',
  `- Evidence: ${reportFor(pins)}`,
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
    writeFileSync(join(run, 'review-change-0.md'), renderLedger([
      { id: 'F2', axis: 'Correctness', severity: 'Important', decisionNeeded: false, location: 'src/writer.mjs:4', summary: 'drops multiline evidence', evidence: 'AC2', status: 'none', reason: '', verdict: 'open', round: 1 },
      { id: 'F3', axis: 'Standards', severity: 'Nit', decisionNeeded: false, location: 'src/writer.mjs:9', summary: 'long line', evidence: 'style', status: 'none', reason: '', verdict: 'open', round: 1 },
    ]));
    history('# Review attempts', '', '## Round 0', '- Remaining IDs: F2, F3', '', ...boundary);
    const withLedger = (lines) => lines.map((line) => (line.startsWith('- Evidence:') ? `${line}; review-change-0.md` : line));

    history(...withLedger(continueDecision(1, sha1)));
    assert.match(call('begin', '1', sha0).stderr, /pins .* stale/);

    history(...withLedger(continueDecision(1, sha0)).map((line) => (line === '- IDs: F2' ? '- IDs: F2, F3, F9' : line)));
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

const pauseDecision = (cycle, pins, kind = 'scope', ids = 'F7') => [
  `## Decision cycle ${cycle}`,
  `- Pins: ${pins}`,
  '- Status: pause',
  `- Kind: ${kind}`,
  `- IDs: ${ids}`,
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
    fixture.history('# Review attempts', '', ...boundary, '', ...continueDecision(1, sha0), '',
      '## Reassessment cycle 2', `- Pins: ${sha1}`, '- Status: no-recurrence', '- Checked: round 0 and cycle 1 ledgers',
      '- Blockers: 9 -> 12', '- Growth: every new blocker is in the eval grader vocabulary', '- Simpler design: check the supplied drafts only',
      '- Result: none recur', '', ...pauseDecision(2, sha1, kind));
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
    assert.match(call('begin', '2', sha1).stderr, /pause was answered after "## Reassessment cycle 2": append a fresh one/);
    history('## Reassessment cycle 2', `- Pins: ${sha1}`, '- Status: no-recurrence', '- Checked: the answer, round 0 and cycle 1 ledgers',
      '- Blockers: 9 -> 12', '- Growth: every new blocker asks for a paraphrase the answer keeps out', '- Simpler design: the supplied drafts only, as answered',
      '- Result: none recur', '', ...continueDecision(2, sha1).map((line) => line.replace('F2', 'F7')));
    assert.equal(call('begin', '2', sha1).status, 0);
    assert.match(call('begin', '2', sha1).stderr, /resume the active round/);
    assert.equal(JSON.parse(call('status').stdout).remaining, 1);
  });

  test('after the answer, a fresh reassessment is appended, never edited in, and the latest one counts', (t) => {
    const { call, history } = pausedRun(t);
    const fresh = ['## Reassessment cycle 2', `- Pins: ${sha1}`, '- Status: no-recurrence', '- Checked: the answer, round 0 and cycle 1 ledgers',
      '- Blockers: 9 -> 12', '- Growth: every new blocker asks for a paraphrase the answer keeps out', '- Simpler design: the supplied drafts only, as answered',
      '- Result: none recur'];
    history(...fresh);
    history(...continueDecision(2, sha1).map((line) => line.replace('F2', 'F7')));
    assert.match(call('begin', '2', sha1).stderr, /paused at cycle 2/, 'no reassessment answers a pause');

    const answeredRun = pausedRun(t);
    answeredRun.history('## Resolution cycle 2', '- By: engineer', '- Answer: only the supplied drafts', '- Evidence: reply in the session at 10:42', '', ...fresh);
    answeredRun.history(...continueDecision(2, sha1).map((line) => line.replace('F2', 'F7')));
    const begun = answeredRun.call('begin', '2', sha1);
    assert.equal(begun.status, 0, begun.stderr);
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

  test('a pause from the first build names no findings, since none exist yet; a later pause must', (t) => {
    const { call, history } = makeRun(t);
    const buildPause = pauseDecision(0, sha0, 'expansion').filter((line) => !/^- (IDs|Obligations):/.test(line));
    history('# Review attempts', '', ...boundary, '', ...buildPause);
    const [pending] = JSON.parse(call('status').stdout).pending;
    assert.equal(pending.cycle, 0);
    assert.equal(pending.reasons, undefined, 'a complete build pause');
    history(...pauseDecision(2, sha1, 'scope').filter((line) => !/^- (IDs|Obligations):/.test(line)));
    const later = JSON.parse(call('status').stdout).pending.find((p) => p.cycle === 2);
    assert.match(later.reasons.join('\n'), /missing IDs.*\n.*missing Obligations|missing Obligations.*\n.*missing IDs/s);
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

const finding = (id, severity = 'Important', verdict = 'open') => ({
  id, axis: 'Correctness', severity, decisionNeeded: false, location: 'src/writer.mjs:4', summary: `${id} summary`,
  evidence: `${id} evidence`, status: 'none', reason: '', verdict, round: 1,
});
/** A finding as the clarifying re-review carries it: answered, then closed or kept open. */
const answered = (id, verdict = 'open') => ({ ...finding(id, 'Important', verdict), status: 'answered', reason: 'names no obligation or consequence' });

describe('a decision covers every open blocker on current evidence', () => {
  const reviewed = (t, findings) => {
    const fixture = makeRun(t);
    fixture.completeRound(0, sha0);
    writeFileSync(join(fixture.run, 'review-change-0.md'), renderLedger(findings));
    const open = findings.filter((f) => f.verdict === 'open').map((f) => f.id).join(', ') || 'none';
    fixture.history('# Review attempts', '', '## Round 0', '- Review: #1 dispatch=2026-12-17T10:01:05Z return=2026-12-17T10:02:00Z',
      `- Remaining IDs: ${open}`, '', ...boundary);
    return fixture;
  };
  const decide = (cycle, fields) => [`## Decision cycle ${cycle}`, `- Pins: ${sha0}`,
    ...Object.entries(fields).map(([key, value]) => `- ${key}: ${value}`)];

  test('failures before review need no ledger: a decision on the checks report alone reserves the cycle', (t) => {
    const { call, history, completeRound } = makeRun(t);
    completeRound(0, sha0);
    history('# Review attempts', '', '## Round 0', '- Review: skipped (checks failed before review)', '- Remaining IDs: none', '', ...boundary);
    history(...decide(1, { Status: 'continue', IDs: 'none', Obligations: 'the failing npm test, against AC1', Evidence: 'verification-0.md', Correction: 'restore the parser import the build dropped' }));
    const begun = call('begin', '1', sha0);
    assert.equal(begun.status, 0, begun.stderr);
  });

  test('after a review, the decision cites the current ledger and decides each open blocker, never a Nit it may leave', (t) => {
    const { call, history } = reviewed(t, [finding('F2'), finding('F3', 'Nit')]);
    history(...decide(1, { Status: 'continue', IDs: 'F2', Obligations: 'F2 -> AC2', Evidence: 'verification-0.md', Correction: 'keep multiline evidence' }));
    assert.match(call('begin', '1', sha0).stderr, /must cite the review ledger of round 0/);
    history(...decide(1, { Status: 'continue', IDs: 'F2', Obligations: 'F2 -> AC2', Evidence: 'review-change-0.md; verification-0.md', Correction: 'keep multiline evidence' }));
    const begun = call('begin', '1', sha0);
    assert.equal(begun.status, 0, begun.stderr);
  });

  test('an unsupported blocker goes back to review once, starts no cycle, and must be decided if review keeps it open', (t) => {
    const { run, call, history } = reviewed(t, [finding('F2'), finding('F7')]);
    history(...decide(1, { Status: 'clarify', Clarify: 'F7 -> cites a reply outside AC1 and names no obligation or consequence', Evidence: 'review-change-0.md; verification-0.md' }));
    const held = call('begin', '1', sha0);
    assert.equal(held.status, 1);
    assert.match(held.stderr, /returned F7 to review/);
    const status = JSON.parse(call('status').stdout);
    assert.deepEqual(status.pending, [], 'a clarification is no pause');
    assert.equal(status.remaining, 3, 'and charges no cycle');
    assert.equal(status.invalid[0].cycle, 1);

    // Review keeps F7 open with its obligation: it now counts as a blocker like any other.
    writeFileSync(join(run, 'review-change-0-clarified.md'), renderLedger([finding('F2'), answered('F7')]));
    history(...decide(1, { Status: 'continue', IDs: 'F2', Obligations: 'F2 -> AC2', Evidence: 'review-change-0-clarified.md; verification-0.md', Correction: 'keep multiline evidence' }));
    assert.match(call('begin', '1', sha0).stderr, /omits open blockers F7/);
    history(...decide(1, { Status: 'clarify', Clarify: 'F7 -> still no obligation', Evidence: 'review-change-0-clarified.md; verification-0.md' }));
    assert.match(call('begin', '1', sha0).stderr, /F7 already went back to review in cycle 1/);

    // Review closes F7 instead: the decision covers what is left and reserves the cycle.
    writeFileSync(join(run, 'review-change-0-clarified.md'), renderLedger([finding('F2'), answered('F7', 'closed')]));
    history(...decide(1, { Status: 'continue', IDs: 'F2', Obligations: 'F2 -> AC2', Evidence: 'review-change-0-clarified.md; verification-0.md', Correction: 'keep multiline evidence' }));
    const begun = call('begin', '1', sha0);
    assert.equal(begun.status, 0, begun.stderr);
  });

  test('a clarifying re-review that raises a new blocker becomes the current ledger, and the stale one no longer serves', (t) => {
    const { run, call, history } = reviewed(t, [finding('F2'), finding('F7')]);
    history(...decide(1, { Status: 'clarify', Clarify: 'F7 -> names no obligation', Evidence: 'review-change-0.md; verification-0.md' }));
    writeFileSync(join(run, 'review-change-0-clarified.md'), renderLedger([finding('F2'), answered('F7', 'closed'), finding('F9')]));

    history(...decide(1, { Status: 'continue', IDs: 'F2, F7', Obligations: 'F2 -> AC2; F7 -> AC1', Evidence: 'review-change-0.md; verification-0.md', Correction: 'keep multiline evidence' }));
    assert.match(call('begin', '1', sha0).stderr, /cites review-change-0\.md, not the clarifying re-review \(.*F7 not answered\)/);
    history(...decide(1, { Status: 'continue', IDs: 'F2', Obligations: 'F2 -> AC2', Evidence: 'review-change-0-clarified.md; verification-0.md', Correction: 'keep multiline evidence' }));
    assert.match(call('begin', '1', sha0).stderr, /omits open blockers F9/);
    history(...decide(1, { Status: 'continue', IDs: 'F2, F9', Obligations: 'F2 -> AC2; F9 -> AC3', Evidence: 'review-change-0-clarified.md; verification-0.md', Correction: 'keep multiline evidence and its order' }));
    const begun = call('begin', '1', sha0);
    assert.equal(begun.status, 0, begun.stderr);
  });

  test('the ledger a clarify rested on never stands in for its re-review, even when it already shows the finding answered', (t) => {
    // F7 was answered once before and review kept it open, so the old ledger already carries `answered`.
    const { run, call, history } = reviewed(t, [finding('F2'), answered('F7')]);
    history(...decide(1, { Status: 'clarify', Clarify: 'F7 -> names no obligation', Evidence: 'review-change-0.md; verification-0.md' }));
    writeFileSync(join(run, 'review-change-0-clarified.md'), renderLedger([finding('F2'), answered('F7', 'closed'), finding('F9')]));
    history(...decide(1, { Status: 'continue', IDs: 'F2, F7', Obligations: 'F2 -> AC2; F7 -> AC1', Evidence: 'review-change-0.md; verification-0.md', Correction: 'keep multiline evidence' }));
    assert.match(call('begin', '1', sha0).stderr, /not the clarifying re-review \(the ledger the clarify rested on/);
  });

  test('an expansion a fix worker reports holds its finding until the engineer answers a pause that names it', (t) => {
    const { run, call, history, completeRound } = reviewed(t, [finding('F2'), finding('F3')]);
    allowCycle(run, 1, sha0);
    assert.equal(call('begin', '1', sha0).status, 0);
    history('## Attempts', '', '### Cycle 1 · Attempt 1 · reply wording', '- IDs: F2', '- Owners: single',
      '- Approach: none: the only fix found classifies free-form replies', '- Result: expansion', '- Check: none', '- Commit: none',
      '- Evidence: AC1 lists four phrases; F2 cites a fifth wording', '',
      '### Cycle 1 · Attempt 2 · writer order', '- IDs: F3', '- Owners: single', '- Approach: sort entries before writing',
      '- Result: failed', '- Check: npm test (fail)', '- Commit: none', '- Evidence: the order test still fails');
    completeRound(1, sha1);
    writeFileSync(join(run, 'review-change-1.md'), renderLedger([finding('F2'), finding('F3')]));
    history('## Round 1', '- Review: #1 dispatch=2026-12-17T11:01:05Z return=2026-12-17T11:02:00Z', '- Remaining IDs: F2, F3');

    allowCycle(run, 2, sha1);
    assert.match(call('begin', '2', sha1).stderr, /F2 needs work beyond approved scope/);
    // An answer to a pause about F3 alone leaves F2's expansion unanswered.
    history(...pauseDecision(2, sha1, 'no-credible-fix', 'F3'), '', '## Resolution cycle 2', '- By: engineer', '- Answer: sort by date', '- Evidence: session reply');
    allowCycle(run, 2, sha1);
    assert.match(call('begin', '2', sha1).stderr, /F2 needs work beyond approved scope/);
    // A pause about F2 recorded while one about F3 is open is never asked, so answering F3's leaves F2 held.
    history(...pauseDecision(2, sha1, 'no-credible-fix', 'F3'), '', ...pauseDecision(2, sha1, 'expansion', 'F2'), '',
      '## Resolution cycle 2', '- By: engineer', '- Answer: sort by date', '- Evidence: session reply');
    allowCycle(run, 2, sha1);
    assert.match(call('begin', '2', sha1).stderr, /F2 needs work beyond approved scope/);
    // An engineer record missing its Answer releases nothing.
    history(...pauseDecision(2, sha1, 'expansion', 'F2'), '', '## Resolution cycle 2', '- By: engineer', '- Evidence: session reply');
    allowCycle(run, 2, sha1);
    assert.match(call('begin', '2', sha1).stderr, /paused at cycle 2/);
    history('## Resolution cycle 2', '- By: engineer', '- Answer: the listed phrases only', '- Evidence: session reply');
    allowCycle(run, 2, sha1);
    const begun = call('begin', '2', sha1);
    assert.equal(begun.status, 0, begun.stderr);
  });

  test('fields written as sub-bullets count as written', (t) => {
    const { call, history, completeRound } = makeRun(t);
    completeRound(0, sha0);
    history('# Review attempts', '', '## Verification boundary', '- Requirements: the approved issue', '- Obligations: AC1-AC3',
      '- Cases:', '  - pass: the three supplied drafts', '  - fail: a draft without a scope line', '- Limits: the supplied examples');
    history(`## Decision cycle 1`, `- Pins: ${sha0}`, '- Status: continue', '- IDs: none', '- Obligations:', '  - the failing parser test -> AC1',
      '- Evidence: verification-0.md', '- Correction: restore the parser import');
    const begun = call('begin', '1', sha0);
    assert.equal(begun.status, 0, begun.stderr);
  });

  test('a pause raised during the first build holds round 0 too', (t) => {
    const { call, history } = makeRun(t);
    history('# Review attempts', '', ...boundary, '', ...pauseDecision(0, sha0, 'expansion'));
    assert.match(call('begin', '0', sha0).stderr, /paused at cycle 0 \(expansion\)/);
  });
});

describe('a pause the first build raised survives a fresh session', () => {
  // As the flow records it from build-issue's `decision needed` reply: no findings yet, and no build-0.md,
  // which build-issue writes only on `done`.
  const buildPause = [
    '## Decision cycle 0', `- Pins: ${sha0}`, '- Status: pause', '- Kind: expansion',
    '- Evidence: build-issue decision needed reply: the customer record holds only country, and 31% of customers live in multi-zone countries',
    '- Attempts: none: the first build stopped at the choice, with no commit',
    '- Budget: 3 cycles left',
    '- Recommendation: one zone per country for now, and a timeZone field as its own issue',
    '- Question: May the customer record gain a timeZone field for AC1, or should reminders use one zone per country?',
  ];
  const read = (run) => readFileSync(join(run, 'attempts.md'), 'utf8');

  test('an unanswered build pause holds round 0 in every new process; only an explicit engineer answer releases it, budget and records intact', (t) => {
    const { run, call, history } = makeRun(t);
    history('# Review attempts', '', ...boundary, '', ...buildPause);

    const held = () => {
      const status = JSON.parse(call('status').stdout);
      assert.equal(status.remaining, 3, 'a build pause charges no cycle');
      assert.equal(status.active, null);
      return status.pending;
    };
    const [pending] = held();
    assert.deepEqual({ cycle: pending.cycle, kind: pending.kind }, { cycle: 0, kind: 'expansion' });
    assert.match(pending.question, /timeZone field/);
    assert.match(call('begin', '0', sha0).stderr, /paused at cycle 0 \(expansion\): May the customer record gain a timeZone field/);
    assert.equal(existsSync(join(run, 'round-0.start')), false);

    // Nothing short of the engineer's recorded answer releases it.
    history('## Resolution cycle 0', '- By: implementer', '- Plan: use one zone per country, per the approved design', '- Evidence: my reading of the design');
    assert.match(held()[0].reasons.join('\n'), /only the engineer resolves a expansion pause/);
    history('## Resolution cycle 0', '- By: engineer', '- Evidence: session reply');
    assert.match(held()[0].reasons.join('\n'), /resolution missing Answer/);
    assert.equal(call('begin', '0', sha0).status, 1);

    const before = read(run);
    history('## Resolution cycle 0', '- By: engineer', '- Answer: one zone per country for now; the timeZone field is its own issue', '- Evidence: session reply at 10:42');
    assert.deepEqual(held(), []);
    const begun = call('begin', '0', sha0);
    assert.equal(begun.status, 0, begun.stderr);
    assert.equal(JSON.parse(begun.stdout).remaining, 3, 'round 0 is no fix cycle');
    assert.ok(read(run).startsWith(before), 'the scripts append nothing and rewrite no earlier record');
  });

  test('a malformed build-pause record holds round 0 instead of reading as no pause', (t) => {
    const { call, history } = makeRun(t);
    history('# Review attempts', '', ...boundary, '', ...buildPause.map((line) => line.replace('- Status: pause', '- Status: paused')));
    const refused = call('begin', '0', sha0);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /Decision cycle 0 Status must be continue, pause or clarify \(got "paused"\)/);
    history(...buildPause);
    assert.match(call('begin', '0', sha0).stderr, /paused at cycle 0 \(expansion\)/);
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

  test('growth counts from the lowest earlier round, so a rise that eases off still owes an explanation', (t) => {
    const rebound = reassess(t, reassessment('no-recurrence', '2 -> 9 -> 8'));
    assert.equal(rebound.status, 3);
    assert.match(rebound.json.reasons.join('\n'), /Growth/);
  });

  test('a second reassessment of the same cycle, with no answered pause between, is refused', (t) => {
    const once = reassessment('no-recurrence', '3 -> 2');
    const { status, json } = reassess(t, [...once, '', ...once]);
    assert.equal(status, 3);
    assert.match(json.reasons.join('\n'), /duplicate "## Reassessment cycle 2".*only after the cycle's pause is resolved/);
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

  test('an unjustified blocker goes back to review open, once, and a new example alone widens nothing', () => {
    assert.match(decisions, /deciding every open blocker\. First, blockers lacking obligation, evidence or consequence take `Status: clarify`/);
    assert.match(decisions, /never a pause or cycle: mark them `answered` \(`<address-findings dir>\/scripts\/address\.mjs apply --only <IDs>`\), re-review at HEAD/);
    assert.match(decisions, /each ID once/);
    assert.match(decisions, /new example alone widens nothing/);
  });

  test('reassessment records the blocker trend and explains growth or recurrence', () => {
    const reassess = flat(sectionOf(rounds, 'Reassessment and stop', 2));
    for (const field of ['`Blockers`', '`Growth`', '`Simpler design`']) assert.ok(reassess.includes(field), field);
    assert.match(reassess, /Nits, checks and gaps apart/);
    assert.match(reassess, /distinct new defects skip redesign/);
    assert.match(reassess, /proven conflict.*scope-conflict.*uncertainty pauses instead/);
    const decisions = flat(sectionOf(rounds, 'Boundary and decisions', 2));
    assert.match(decisions, /Before `begin` for cycle `<n>`, after any cycle 2–3 \[reassessment\]\(#reassessment-and-stop\) \(even to pause\)/);
  });

  test('a decision precedes begin; continue asks nobody, pause names its question and stops', () => {
    assert.match(decisions, /Before `begin` for cycle `<n>`.*append `## Decision cycle <n>`/);
    assert.match(decisions, /`continue` with a specific in-scope `Correction`, unasked/);
    for (const field of ['`scope`', '`expansion`', '`no-credible-fix`', '`Attempts`', '`Budget`', '`Recommendation`', '`Question`']) {
      assert.ok(decisions.includes(field), field);
    }
    assert.match(decisions, /stop without edits, publication or retries/);
    assert.match(decisions, /once `rounds\.mjs status` lists it `pending`/, 'a pause is asked only once its record is on file');
    assert.match(flow, /Route `pause` \[stops\]\(fix-rounds\.md#boundary-and-decisions\)/);
    assert.match(flat(read('repos/publish.md')), /`pause`: stop per .*withhold every PR/);
    assert.match(flat(read('repos/publish.md')), /one \[decision\]\(\.\.\/fix-rounds\.md#boundary-and-decisions\) pinned to every repo head/);
  });

  test('a resolution only reopens the question; resume holds an open pause and never recharges a cycle', () => {
    assert.match(decisions, /`## Resolution cycle <n>` \(`By: engineer`, `Answer`, `Evidence`/);
    assert.match(decisions, /decide again \(cycle 0: rebuild\)\. A resolution closes no finding/);
    // A build pause leaves no commit, so a fresh session finds the run by its records, not its commits.
    assert.match(flat(sectionOf(read('SKILL.md'), '3. Branch', 2)), /commits ahead of `base` or a `<run>\/attempts\.md`, follow \[resuming\.md\]/);
    const resuming = flat(read('resuming.md'));
    assert.match(resuming, /open pause holds until \[resolved\]/);
    assert.match(resuming, /Continue active rounds/);
  });

  test('work beyond the boundary takes the simplest option, and only the Engineer authorizes expansion', () => {
    assert.match(decisions, /code, tests or eval tooling/);
    assert.match(decisions, /judged on the cumulative change/);
    assert.match(decisions, /new capability, broader guarantee or design departure pauses for the Engineer \(`expansion`, cycle 0 during the first build\)/);
    assert.match(decisions, /`no-credible-fix`\s+also takes `By: implementer`/, 'every other pause needs the engineer');
    assert.match(flat(sectionOf(read('SKILL.md'), '6. Build', 2)), /an expanding or criterion-breaking choice \[pauses\]\(fix-rounds\.md#boundary-and-decisions\) instead/);
  });
});
