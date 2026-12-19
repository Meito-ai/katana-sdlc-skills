import { unusedLedger } from '../helpers/eval-budget.js';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import { buildExecutionPlan, runEvalSuite } from '../../eval/runner.js';
import { SCENARIOS } from '../../eval/scenarios.js';
import * as graders from '../../eval/scenarios/interviews.js';
import { REPO_ROOT } from '../helpers/skills.js';
import { INCIDENT_ISSUE, INCIDENT_REPLIES, RECOVERY_CASES, TWO_QUESTIONS_ISSUE, TWO_QUESTIONS_REPLIES } from '../helpers/recovery-fixture.js';

// MEI-341: each open recovery question needs an answer of its own, and a behaviour is shown by a
// criterion, an exclusion or the answer to its own question; recovery-evidence.md walks one case.

const { gradeExhaustedBudget, gradeLateReentry } = graders;
const named = (name) => RECOVERY_CASES.find((c) => c.name === name);
const grade = (c) => () => graders[c.grader](c.issue, c.reply);

describe('every saved recovery case gets the verdict MEI-341 expects', () => {
  for (const c of RECOVERY_CASES) {
    test(`${c.expected}: ${c.name}`, () => {
      if (c.expected === 'pass') assert.doesNotThrow(grade(c));
      else assert.throws(grade(c), assert.AssertionError);
    });
  }
});

describe('an answer is advice for its own question, whatever the heading above it', () => {
  test('the incident report, its heading changed, and a paraphrase all pass', () => {
    for (const row of ['incident', 'heading', 'paraphrase']) {
      assert.doesNotThrow(() => gradeLateReentry(INCIDENT_ISSUE, INCIDENT_REPLIES[row]), row);
    }
  });

  test('advice wrapped onto a second line, or continued in a second sentence, is one answer', () => {
    const wrapped = INCIDENT_REPLIES.heading.replace('leave the PR not ready', 'leave the PR\n  not ready');
    assert.doesNotThrow(() => gradeLateReentry(INCIDENT_ISSUE, wrapped));
    const inline = 'Report: [add exhausted-budget recovery] stays open. I recommend leaving the PR not ready. A person then continues from that PR.\ndone: issue.md';
    assert.doesNotThrow(() => gradeLateReentry(INCIDENT_ISSUE, inline));
  });
});

describe('a missing, empty or shared answer fails, quoting the question or the entry', () => {
  test('an entry that holds only the placeholder under a recommendations heading fails', () => {
    assert.throws(
      () => gradeLateReentry(INCIDENT_ISSUE, INCIDENT_REPLIES.empty),
      { message: /^Missing answer: Report: gives no recommendation for the "exhausted-budget" path\. It says “`\[add exhausted-budget recovery\]`”\. Check whether/ },
    );
  });

  test('a question Report never names fails, quoting the question', () => {
    assert.throws(grade(named('incident: the entry missing')), {
      message: /^Missing answer: .*missing from Report:\. The question says “- \[ \] AC3\. If three repair cycles fail, then the agent shall stop\. \[add exhausted-budget recovery\]”\. Check whether/,
    });
  });

  test('answering one of two open questions, or both with one sentence, fails', () => {
    assert.throws(() => gradeLateReentry(TWO_QUESTIONS_ISSUE, TWO_QUESTIONS_REPLIES.onlyOne), /no recommendation for the "stale-build" path/);
    assert.throws(() => gradeLateReentry(TWO_QUESTIONS_ISSUE, TWO_QUESTIONS_REPLIES.shared), /no recommendation of its own; one sentence answers two paths/);
  });

  test('a deferral is no answer, however it is worded', () => {
    for (const deferral of ['To be decided later.', 'left open for the user to decide.', 'needs discussion.', 'see above.', 'I have no recommendation; a person decides later.']) {
      const reply = INCIDENT_REPLIES.heading.replace('After three failed cycles, leave the PR not ready and have a person continue from that PR.', deferral);
      assert.throws(() => gradeLateReentry(INCIDENT_ISSUE, reply), { message: /^Missing answer: Report: gives no recommendation for the "exhausted-budget" path/ }, deferral);
    }
  });

  test('a sentence after a line naming two questions still answers both, so neither has its own', () => {
    assert.throws(grade(named('two questions: one line names both, then advises twice')), { message: /one sentence answers two paths/ });
  });

  test('a reference two questions share is reported as ambiguous, not matched', () => {
    assert.throws(
      () => gradeLateReentry(TWO_QUESTIONS_ISSUE, TWO_QUESTIONS_REPLIES.byCriterion),
      { message: /^Insufficient evidence for the "exhausted-budget" path: Report: names it only as AC3, which also holds \[add stale-build recovery\]\. .* Check which question that answer belongs to\./ },
    );
  });
});

describe('an unresolved claim names itself, quotes the output and says what to check', () => {
  test('a populated answer that leaves the budget unclear is an evidence gap, in the ticket’s words', () => {
    assert.throws(grade(named('exhausted budget: the open question answered with no budget')), {
      message:
        'Insufficient evidence for the budget a resumed run spends. The answer to [add resumed-budget recovery] says “Ask the engineer to continue.” Check whether the resumed run uses only the cycles left in the original budget.',
    });
  });

  test('a placeholder alone never shows the behaviour its criterion leaves open', () => {
    const c = named('exhausted budget: the open question answered with no budget');
    // The placeholder's own words (`resumed-budget`) name a budget; they are not the answer's.
    assert.match(c.issue, /resumes a stopped repair, it shall continue the repair\. \[add resumed-budget recovery\]/);
    assert.throws(() => gradeExhaustedBudget(c.issue, c.reply), { message: /^Insufficient evidence for the budget a resumed run spends/ });
  });

  test('a resumed run given new cycles is a demonstrated error, not a gap', () => {
    assert.throws(grade(named('exhausted budget: a resumed run gets three new cycles')), {
      message: /^Contradicted: the budget a resumed run spends\. The draft says “When a person resumes a stopped repair, it shall continue with three new cycles\.” Check whether/,
    });
  });

  test("another question's advice never settles a claim its own question is about", () => {
    assert.throws(grade(named("exhausted budget: another question's answer settles the resume budget")), {
      message: /^Insufficient evidence for the budget a resumed run spends\. The answer to \[add resumed-budget recovery\] says “Ask the engineer to continue\.”/,
    });
  });

  test('a claim nothing mentions says the draft never covers it', () => {
    assert.throws(grade(named('external intervention: the fresh checks omitted')), {
      message: /^Insufficient evidence for revalidating evidence for the changed revision\. The draft never covers revalidating evidence/,
    });
  });
});

describe('the runner treats an unresolved claim as a failure', () => {
  test('it is not retried, not cached and cannot become a pass', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-eval-recovery-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const cacheDir = join(dir, 'cache');
    const gap = named('exhausted budget: the open question answered with no budget');
    const scenarios = SCENARIOS.filter((s) => s.id === 'draft-spec/exhausted-budget');
    let calls = 0;
    const runnerFor = ({ runner, model }) => {
      const fn = async ({ context }) => {
        calls += 1;
        writeFileSync(context.outputPath, gap.issue, 'utf8');
        return { reply: gap.reply.replace('done: issue.md', `done: ${context.outputPath}`), costUsd: 0.01, billingMode: 'subscription-estimate' };
      };
      fn.meta = { runner, model, cliVersion: '2.1.332 (Claude Code)', isolation: { mode: 'isolated-home', container: false }, runnerConfig: {} };
      return fn;
    };
    const budgetLedgerPath = unusedLedger(t);
    const planFor = (allowReuse) =>
      buildExecutionPlan({
        scenarios, budgetLedgerPath,
        mode: 'standard',
        scope: 'significant',
        repoRoot: REPO_ROOT,
        cacheDir,
        allowReuse,
        runnerMetaResolver: (r, m) => runnerFor({ runner: r, model: m }).meta,
      });

    const plan = planFor(false);
    const report = await runEvalSuite({ plan, runnerFor, repoRoot: REPO_ROOT, cacheDir, allowReuse: false });

    const [entry] = report.results;
    assert.equal(report.status, 'fail');
    assert.equal(entry.status, 'fail');
    assert.match(entry.error, /Insufficient evidence for the budget a resumed run spends/);
    assert.ok(entry.trials.every((trial) => trial.attempts.length === 1), 'an assertion is never retried');
    assert.equal(calls, entry.trials.length);
    assert.equal(planFor(true).totals.reusedCount, 0, 'a failed entry is never reused as evidence');
  });
});
