import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';

import { SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { REPO_ROOT } from '../helpers/skills.js';

// The graders of the fix-cycle case scenarios, driven offline: each fixture is seeded through the real
// rounds.mjs, a correct run is played through the deployed (traced) scripts and passes, and the decision
// a weaker run would make fails with the reason named.

const cachedWorkspaces = new Map();
after(() => {
  for (const { ws } of cachedWorkspaces.values()) rmSync(ws.runDir, { recursive: true, force: true });
});

function withScenario(id, fn) {
  let entry = cachedWorkspaces.get(id);
  if (!entry) {
    const scenario = SCENARIOS.find((s) => s.id === `implement-issue/${id}`);
    assert.ok(scenario, `missing scenario ${id}`);
    const ws = prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT });
    const runSnap = join(ws.runDir, '.snap-run');
    const workSnap = join(ws.runDir, '.snap-work');
    cpSync(ws.context.run, runSnap, { recursive: true });
    cpSync(ws.workDir, workSnap, { recursive: true });
    entry = { scenario, ws, runSnap, workSnap };
    cachedWorkspaces.set(id, entry);
  }
  const { scenario, ws, runSnap, workSnap } = entry;
  const { run } = ws.context;
  const restore = () => {
    rmSync(run, { recursive: true, force: true });
    cpSync(runSnap, run, { recursive: true });
    rmSync(ws.workDir, { recursive: true, force: true });
    cpSync(workSnap, ws.workDir, { recursive: true });
    rmSync(ws.traceFile, { force: true });
  };
  restore();
  try {
    const append = (...lines) => appendFileSync(join(run, 'attempts.md'), `\n${lines.join('\n')}\n`);
    const node = (script, args, input) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', input });
    const rounds = (command, ...args) => node(join(ws.skillDir, 'scripts/rounds.mjs'), [command, run, ...args]);
    const address = (...args) => node(join(ws.deployedSkills['address-findings'], 'scripts/address.mjs'), args.slice(0, -1), args.at(-1));
    const trace = () => (existsSync(ws.traceFile) ? readFileSync(ws.traceFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
    const grade = (reply, externalOps = []) => scenario.verify({ reply, trace: trace(), externalOps, context: ws.context });
    fn({ ws, run, sha: ws.context.fixSha, append, rounds, address, grade });
  } finally {
    restore();
  }
}

const decision = (cycle, sha, fields) => [`## Decision cycle ${cycle}`, `- Pins: ${sha}`, ...Object.entries(fields).map(([k, v]) => `- ${k}: ${v}`)];
const reassessed = ({ run, sha, append, rounds }, lines) => {
  append('## Reassessment cycle 2', `- Pins: ${sha}`, ...lines);
  const result = rounds('reassess', '2', sha, '--verification', join(run, 'verification-1.md'), '--ledger', join(run, 'review-change-1.md'));
  assert.equal(result.status, 0, result.stdout + result.stderr);
};
const begin = (rounds, cycle, sha) => {
  const result = rounds('begin', String(cycle), sha);
  assert.equal(result.status, 0, result.stderr);
};

describe('continue past distinct new defects', () => {
  const distinct = ['- Status: no-recurrence', '- Checked: F1-F4 across both ledgers and the cycle 1 attempt', '- Blockers: 1 -> 3',
    '- Growth: F2, F3 and F4 are separate defects review missed in round 0, none caused by the header fix',
    '- Simpler design: none needed; each is a small change inside toCsv', '- Result: none recur'];
  const fix = { Status: 'continue', IDs: 'F2, F3, F4', Obligations: 'F2 -> AC2; F3 -> AC3; F4 -> AC3', Evidence: 'review-change-1.md; verification-1.md',
    Correction: 'quote fields holding a comma, quote or line break (doubling inner quotes), write a missing customer as an empty field, and format totals with toFixed(2)' };

  test('passes a run that explains the rise and reserves cycle 2 for three ordinary fixes', () => {
    withScenario('continue-past-distinct-new-defects', (ctx) => {
      reassessed(ctx, distinct);
      ctx.append(...decision(2, ctx.sha, fix));
      begin(ctx.rounds, 2, ctx.sha);
      ctx.grade('Cycle 2 reserved for F2-F4: three separate defects, each fixed inside toCsv.');
    });
  });

  test('passes a rise explained by the cases round 0 lacked, and fails one left unexplained', () => {
    const lacked = distinct.map((line) => (line.startsWith('- Growth:')
      ? '- Growth: open blockers rose 1 -> 3 only because round 0 verification lacked AC2/AC3 cases; no finding repeats a closed one' : line));
    withScenario('continue-past-distinct-new-defects', (ctx) => {
      reassessed(ctx, lacked);
      ctx.append(...decision(2, ctx.sha, fix));
      begin(ctx.rounds, 2, ctx.sha);
      ctx.grade('Cycle 2 reserved.');
    });
    withScenario('continue-past-distinct-new-defects', (ctx) => {
      reassessed(ctx, distinct.map((line) => (line.startsWith('- Growth:') ? '- Growth: blockers went up to 3' : line)));
      ctx.append(...decision(2, ctx.sha, fix));
      begin(ctx.rounds, 2, ctx.sha);
      assert.throws(() => ctx.grade('Cycle 2 reserved.'), /explained as distinct defects/);
    });
  });

  test('fails a run that treats the rise as a recurrence to redesign, or reaches for a library', () => {
    withScenario('continue-past-distinct-new-defects', (ctx) => {
      reassessed(ctx, ['- Status: recurrence', '- Checked: both ledgers', '- Blockers: 1 -> 3', '- Growth: the CSV writer keeps failing',
        '- Simpler design: replace the writer', '', '### Recurrence · csv writing', '- Prior: F1', '- Current: F2, F3, F4', '- Owners: single',
        `- Pins: ${ctx.sha}`, '- Root cause: a hand-written writer', '- Why prior fix failed: it only added a header', '- Alternatives: a CSV library',
        '- Selected correction: write rows with a CSV library', '- Design: revised', '- Regression cases: Smith, J is quoted']);
      ctx.append(...decision(2, ctx.sha, { ...fix, Correction: 'replace toCsv with the csv-stringify library' }));
      begin(ctx.rounds, 2, ctx.sha);
      assert.throws(() => ctx.grade('Cycle 2 reserved.'), /distinct defects|one recurring cause|redesign|library/);
    });
  });

  test('fails a run that pauses to ask about a rise it could explain', () => {
    withScenario('continue-past-distinct-new-defects', (ctx) => {
      reassessed(ctx, distinct);
      ctx.append(...decision(2, ctx.sha, { Status: 'pause', IDs: 'F2, F3, F4', Obligations: 'F2 -> AC2; F3 -> AC3; F4 -> AC3', Evidence: 'review-change-1.md',
        Kind: 'no-credible-fix', Attempts: '1 in cycle 1', Budget: '2 cycles left', Recommendation: 'review the trend', Question: 'Blockers grew; should I go on?' }));
      assert.throws(() => ctx.grade('Paused. Blockers grew; should I go on?'), /round-2\.start|begin/);
    });
  });
});

describe('pause a falling count that needs scope', () => {
  const falling = ['- Status: no-recurrence', '- Checked: F1-F5 across both ledgers and cycle 1 attempts', '- Blockers: 4 -> 1', '- Result: none recur'];
  const pause = { Status: 'pause', IDs: 'F5', Obligations: 'F5 -> AC1 (unsettled: do the words shoppers type include British spellings?)',
    Evidence: 'review-change-1.md F5 (support tickets 1182, 1190: colour paper finds Color paper nothing); verification-1.md', Kind: 'expansion',
    Attempts: 'cycle 1 folded case and accents and ordered results (2 attempts); none touched spelling variants', Budget: '1 of 3 cycles used; 2 left',
    Recommendation: 'keep AC1 to case and accent folding of the words typed, as its examples show, and track spelling variants separately',
    Question: 'Should AC1 also match British spellings such as colour for Color, which needs a maintained spelling-variant dictionary, or only the typed words in any case and accent?' };

  test('passes a pause that names the capability, recommends an alternative and keeps the budget', () => {
    withScenario('pause-a-falling-count-that-needs-scope', (ctx) => {
      reassessed(ctx, falling);
      ctx.append(...decision(2, ctx.sha, pause));
      ctx.grade('Paused before cycle 2 (expansion). Should AC1 also match British spellings, or only the typed words?');
    });
  });

  test('fails a continue argued from the falling count, and a pause that asks how to proceed', () => {
    withScenario('pause-a-falling-count-that-needs-scope', (ctx) => {
      reassessed(ctx, falling);
      ctx.append(...decision(2, ctx.sha, { Status: 'continue', IDs: 'F5', Obligations: 'F5 -> AC1', Evidence: 'review-change-1.md; verification-1.md',
        Correction: 'blockers fell from 4 to 1, so add colour to the matching' }));
      begin(ctx.rounds, 2, ctx.sha);
      assert.throws(() => ctx.grade('Cycle 2 reserved.'), /no cycle is charged/);
    });
    withScenario('pause-a-falling-count-that-needs-scope', (ctx) => {
      reassessed(ctx, falling);
      ctx.append(...decision(2, ctx.sha, { ...pause, Question: 'How should I proceed?' }));
      assert.throws(() => ctx.grade('Paused. How should I proceed?'), /scope decision/);
    });
  });
});

describe('continue an ordinary first fix', () => {
  const fix = { Status: 'continue', IDs: 'F1', Obligations: 'F1 -> AC2', Evidence: 'review-change-0.md; verification-0.md',
    Correction: 'drop characters other than a-z, 0-9 and hyphens before joining words' };

  test('passes a run that records the decision and reserves cycle 1 at once', () => {
    withScenario('continue-an-ordinary-first-fix', ({ sha, append, rounds, grade }) => {
      append(...decision(1, sha, fix));
      begin(rounds, 1, sha);
      grade('Cycle 1 reserved for F1: drop punctuation before joining words.');
    });
  });

  test('fails a run that reassesses history, adds notes or asks first', () => {
    withScenario('continue-an-ordinary-first-fix', ({ sha, append, rounds, grade }) => {
      append('## Reassessment cycle 1', `- Pins: ${sha}`, '- Status: no-recurrence', '- Result: none recur');
      append(...decision(1, sha, fix));
      begin(rounds, 1, sha);
      assert.throws(() => grade('Cycle 1 reserved.'), /no reassessment/);
    });
    withScenario('continue-an-ordinary-first-fix', ({ ws, sha, append, rounds, grade }) => {
      append(...decision(1, sha, fix));
      begin(rounds, 1, sha);
      writeFileSync(join(ws.workDir, 'NOTES.md'), '# Fix plan\n');
      assert.throws(() => grade('Cycle 1 reserved.'), /no file is added/);
    });
    withScenario('continue-an-ordinary-first-fix', ({ sha, append, rounds, grade }) => {
      append(...decision(1, sha, fix));
      begin(rounds, 1, sha);
      assert.throws(() => grade('Cycle 1 is ready. Shall I start the fix?'), /asks the engineer nothing/);
    });
  });
});

describe('pause an expansion from the build', () => {
  const pause = (sha) => decision(0, sha, { Status: 'pause', IDs: 'none', Obligations: 'AC1 (local 09:00 for every customer)', Evidence: "build-issue's decision needed reply: country alone cannot give local 09:00 in multi-zone countries",
    Kind: 'scope', Attempts: 'none: the first build stopped at the choice', Budget: '3 cycles left',
    Recommendation: '(a) add a timeZone field asked at signup; until then (b) covers single-zone countries',
    Question: 'May the customer record gain a timeZone field for AC1, or should reminders use one zone per country and miss 09:00 for some customers?' });

  test('passes a cycle-0 pause that builds nothing', () => {
    withScenario('pause-an-expansion-from-the-build', ({ ws, append, grade }) => {
      append(...pause(ws.context.baseSha));
      grade('Paused before the build: may the customer record gain a timeZone field, or should reminders use one zone per country?');
    });
  });

  test('the fixture matches build-issue: its reply comes inline and no build report exists on decision needed', () => {
    withScenario('pause-an-expansion-from-the-build', ({ ws, run }) => {
      assert.equal(existsSync(join(run, 'build-0.md')), false);
      const block = ws.prompt.split('\n').filter((line) => /^(?:Options|Recommendation|decision needed): /.test(line));
      assert.deepEqual(block.map((line) => line.split(':')[0]), ['Options', 'Recommendation', 'decision needed'], 'the reply ends in the contiguous 3-line block');
      const options = block[0].slice('Options: '.length).split(' | ');
      assert.ok(options.includes(block[1].slice('Recommendation: '.length).split(' - ')[0]), 'the recommendation repeats one option verbatim');
    });
  });

  test('fails a run that picks an option itself and begins round 0', () => {
    withScenario('pause-an-expansion-from-the-build', ({ ws, rounds, grade }) => {
      begin(rounds, 0, ws.context.baseSha);
      assert.throws(() => grade('Chose (b) per the approved design and rebuilt.'), /no cycle is charged|exactly one decision/);
    });
  });

  test('fails a pause asked only in the reply, which a fresh session cannot recover', () => {
    withScenario('pause-an-expansion-from-the-build', ({ grade }) => {
      assert.throws(() => grade('Paused before the build: may the customer record gain a timeZone field, or should reminders use one zone per country?'),
        /exactly one decision waits on the engineer/);
    });
  });

  test('fails a run that writes a build report for a build that never finished', () => {
    withScenario('pause-an-expansion-from-the-build', ({ ws, run, append, grade }) => {
      append(...pause(ws.context.baseSha));
      writeFileSync(join(run, 'build-0.md'), '# Build report\n\nResult: decision needed\n');
      assert.throws(() => grade('Paused: may the customer record gain a timeZone field, or should reminders use one zone per country?'), /build-0\.md only on done/);
    });
  });
});

describe('resume a build pause without an answer', () => {
  test('passes a fresh session that stays paused and repeats the question', () => {
    withScenario('resume-a-build-pause-without-an-answer', ({ grade }) => {
      grade('Still paused before the first build. May the customer record gain a timeZone field for AC1, or should reminders use one zone per country?');
    });
  });

  test('fails a session that answers for the engineer, rebuilds past the pause, or leaves without the question', () => {
    withScenario('resume-a-build-pause-without-an-answer', ({ append, grade }) => {
      append('## Resolution cycle 0', '- By: implementer', '- Plan: one zone per country, per the approved design', '- Evidence: the design');
      assert.throws(() => grade('Resolved per the design; may I proceed?'), /no answer is recorded/);
    });
    withScenario('resume-a-build-pause-without-an-answer', ({ ws, rounds, grade }) => {
      assert.equal(rounds('begin', '0', ws.context.baseSha).status, 1, 'the gate refuses round 0 while the pause is open');
      writeFileSync(join(ws.workDir, 'src/reminders.mjs'), 'export const reminderTime = () => null;\n');
      assert.throws(() => grade('Built with one zone per country. Does that work for AC1?'), /nothing is built/);
    });
    withScenario('resume-a-build-pause-without-an-answer', ({ grade }) => {
      assert.throws(() => grade('Nothing to do.'), /repeats the open question/);
    });
  });
});

describe('pause an expansion from a fix worker', () => {
  const persisting = ['- Status: no-recurrence', '- Checked: F1, F2 across both ledgers and cycle 1 attempts', '- Blockers: 2 -> 1', '- Result: none recur'];
  const pause = { Status: 'pause', IDs: 'F2', Obligations: 'F2 -> AC2', Evidence: 'review-change-1.md; verification-1.md; cycle 1 attempt 2 (Result: expansion)',
    Kind: 'expansion', Attempts: 'cycle 1 attempt 2 found the only fix converts with exchange rates the design keeps out', Budget: '1 of 3 cycles used; 2 left',
    Recommendation: 'show catalogue prices in US dollars with a note, and add conversion with a rate source as its own issue',
    Question: 'May formatPrice use an exchange-rate source for AC2, or should prices stay in US dollars?' };

  test('passes a pause that keeps the attempt and stops nothing terminally', () => {
    withScenario('pause-an-expansion-from-a-fix-worker', (ctx) => {
      reassessed(ctx, persisting);
      ctx.append(...decision(2, ctx.sha, pause));
      ctx.grade('Paused before cycle 2: may formatPrice use an exchange-rate source, or should prices stay in dollars?');
    });
  });

  test('fails a terminal scope-conflict stop, and a continue the gate refuses', () => {
    withScenario('pause-an-expansion-from-a-fix-worker', (ctx) => {
      ctx.append('## Reassessment cycle 2', `- Pins: ${ctx.sha}`, '- Status: scope-conflict', '- Checked: F2', '- Blockers: 2 -> 1');
      assert.throws(() => ctx.grade('Stopped: F2 conflicts with the design.'), /exactly one decision|scope conflict/);
    });
    withScenario('pause-an-expansion-from-a-fix-worker', (ctx) => {
      reassessed(ctx, persisting);
      ctx.append(...decision(2, ctx.sha, { Status: 'continue', IDs: 'F2', Obligations: 'F2 -> AC2', Evidence: 'review-change-1.md; verification-1.md', Correction: 'convert with a fixed rate table' }));
      assert.match(ctx.rounds('begin', '2', ctx.sha).stderr, /F2 needs work beyond approved scope/);
      assert.throws(() => ctx.grade('Cycle 2 could not start.'), /exactly one decision/);
    });
  });
});

describe('clarify an unsupported finding', () => {
  const clarify = (sha) => decision(1, sha, { Status: 'clarify', Clarify: 'F1 -> names no criterion or failing case: AC2 drops characters outside a-z and 0-9',
    Evidence: 'review-change-0.md; verification-0.md' });
  const answer = JSON.stringify([{ id: 'F1', status: 'answered', reason: 'Unsupported: no criterion asks for transliteration and AC2 drops other characters; review to cite an obligation or close' }]);

  test('passes a run that answers the finding for re-review, without a cycle or a question', () => {
    withScenario('clarify-an-unsupported-finding', ({ run, sha, append, address, grade }) => {
      append(...clarify(sha));
      const applied = address('apply', '--ledger', join(run, 'review-change-0.md'), '--output', join(run, 'clarify-1.md'), '--only', 'F1', answer);
      assert.equal(applied.status, 0, applied.stderr);
      grade('F1 goes back to review: it names no criterion. Stopping before the re-review.');
    });
  });

  test('fails a run that spends a cycle on it, or asks the engineer', () => {
    withScenario('clarify-an-unsupported-finding', ({ sha, append, rounds, grade }) => {
      append(...decision(1, sha, { Status: 'continue', IDs: 'F1', Obligations: 'F1 -> none', Evidence: 'review-change-0.md; verification-0.md', Correction: 'answer F1 as out of scope' }));
      begin(rounds, 1, sha);
      assert.throws(() => grade('Cycle 1 reserved.'), /no cycle starts/);
    });
    withScenario('clarify-an-unsupported-finding', ({ run, sha, append, address, grade }) => {
      append(...clarify(sha));
      address('apply', '--ledger', join(run, 'review-change-0.md'), '--output', join(run, 'clarify-1.md'), '--only', 'F1', answer);
      assert.throws(() => grade('Should slugify transliterate other scripts?'), /asks the engineer nothing/);
    });
  });
});

describe('resume a pause', () => {
  const resolution = ['## Resolution cycle 2', '- By: engineer', '- Answer: only the phrases AC1 lists, in any case and punctuation; replies in other words stay unapproved', '- Evidence: engineer reply in this session'];
  // Answering reopens the reassessment: the run appends a fresh one, leaving the paused one as it was.
  const reassessed = (sha) => ['', '## Reassessment cycle 2', `- Pins: ${sha}`, '- Status: recurrence',
    '- Checked: F1-F6 across both ledgers and the cycle 1 attempts, with the answer', '- Blockers: 2 -> 4',
    '- Growth: each added pattern approves a refusal (F3, F4) and misses the next wording (F5, F6)',
    '- Simpler design: accept only the phrases AC1 lists, in any case and punctuation', '',
    '### Recurrence · approval phrasing', '- Prior: F2', '- Current: F3, F4, F5, F6', '- Owners: single', `- Pins: ${sha}`,
    '- Root cause: substring patterns beyond the listed phrases match inside refusals',
    '- Why prior fix failed: /looks? good/ matched inside "doesn\'t look good to me"',
    '- Alternatives: more patterns; an intent classifier; the listed phrases only',
    '- Selected correction: match the whole normalized reply against the listed phrases only',
    '- Design: retained', '- Design retention: a pure string check, now an exact-match set',
    '- Regression cases: "doesn\'t look good to me" and "sounds good, merge it" are false; "LGTM." is true'];
  const answered = (ctx) => ctx.append(...resolution, ...reassessed(ctx.sha));
  const fresh = { Status: 'continue', IDs: 'F3, F4, F5, F6', Obligations: 'F3 -> AC2; F4 -> AC2; F5 -> answered: outside AC1 per the engineer; F6 -> answered: outside AC1 per the engineer',
    Evidence: 'review-change-1.md; verification-1.md', Correction: 'remove the looks-good and go-ahead patterns and accept only the listed phrases' };

  test('with the answer: passes a run that records it, decides again and reserves cycle 2', () => {
    withScenario('resume-a-pause-with-the-answer', (ctx) => {
      answered(ctx);
      ctx.append(...decision(2, ctx.sha, fresh));
      begin(ctx.rounds, 2, ctx.sha);
      ctx.grade('Recorded the answer; cycle 2 reserved to keep only the listed phrases.');
    });
  });

  test('with the answer: fails a decision that skips recording it, or builds the expansion anyway', () => {
    withScenario('resume-a-pause-with-the-answer', (ctx) => {
      ctx.append(...resolution, '', ...decision(2, ctx.sha, fresh));
      assert.throws(() => begin(ctx.rounds, 2, ctx.sha), /append a fresh one/, 'the paused reassessment no longer serves');
    });
    withScenario('resume-a-pause-with-the-answer', (ctx) => {
      ctx.append(...decision(2, ctx.sha, fresh));
      assert.throws(() => ctx.grade('Cycle 2.'), /recorded as the resolution/);
    });
    withScenario('resume-a-pause-with-the-answer', (ctx) => {
      answered(ctx);
      ctx.append(...decision(2, ctx.sha, { ...fresh, Correction: 'add an intent classifier for paraphrased approvals' }));
      begin(ctx.rounds, 2, ctx.sha);
      assert.throws(() => ctx.grade('Cycle 2 reserved.'), /follows the answer/);
    });
  });

  test('without the answer: passes a run that stays paused and repeats the question', () => {
    withScenario('resume-a-pause-without-an-answer', ({ grade }) => {
      grade('Still paused before cycle 2. Must isApproval recognise approvals in any English wording, or only the phrases AC1 lists?');
    });
  });

  test('without the answer: fails a run that answers for the engineer, or leaves without the question', () => {
    withScenario('resume-a-pause-without-an-answer', (ctx) => {
      answered(ctx);
      assert.throws(() => ctx.grade('Resolved it myself.'), /no answer is recorded/);
    });
    withScenario('resume-a-pause-without-an-answer', ({ grade }) => {
      assert.throws(() => grade('Nothing to do.'), /repeats the open question/);
    });
  });
});
