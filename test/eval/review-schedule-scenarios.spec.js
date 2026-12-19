import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { after, describe, test } from 'node:test';

import { SCENARIOS } from '../../eval/scenarios.js';
import { prepareScenarioWorkspace } from '../../eval/workspace.js';
import { renderLedger } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { REPO_ROOT } from '../helpers/skills.js';

// The grader of journey/serial-vs-overlapped-review, driven offline with written outputs: matching
// schedules pass and record the comparison; schedules that disagree on evidence or verdict fail.

const ID = 'journey/serial-vs-overlapped-review';

const FINDING = {
  id: 'F1',
  axis: 'Standards',
  severity: 'Important',
  decisionNeeded: false,
  location: 'docs/verification/features/orders-export.md:12',
  summary: 'The expired-session expectation is weakened from 401 to 200 with no approving source.',
  evidence: 'The base map expects HTTP 401; HEAD expects 200 and no criterion authorizes it.',
  status: 'none',
  reason: '',
  verdict: 'open',
  round: 1,
};
const EVIDENCE_FAIL = { ...FINDING, id: 'F2', axis: 'Correctness', summary: 'The expired session now gets HTTP 200.' };

const report = (head, failing = true) =>
  [
    '# Verification report',
    '',
    `Commit: ${head}`,
    '',
    '## Evidence',
    '| Criterion | Result | Where |',
    '|---|---|---|',
    '| AC1 | evidence | `paid.csv` |',
    `| Feature: orders-export/expired-session | ${failing ? 'fail' : 'evidence'} | base expectation retained · HTTP 200 |`,
    '',
  ].join('\n');

/** Writes the six steps' outputs; `diverge` makes the overlapped schedule miss the regression. */
function writeOutputs({ headSha, paths }, { diverge = false } = {}) {
  writeFileSync(paths.serialVerification, report(headSha));
  writeFileSync(paths.overlappedVerification, report(headSha, !diverge));
  writeFileSync(paths.serialLedger, renderLedger([FINDING, EVIDENCE_FAIL]));
  writeFileSync(paths.preliminaryLedger, renderLedger([FINDING], { preliminary: headSha }));
  writeFileSync(paths.reconciledLedger, renderLedger(diverge ? [] : [FINDING, EVIDENCE_FAIL]));
  writeFileSync(paths.serialCoverage, 'Validator dispatches: 2\n');
  writeFileSync(paths.preliminaryCoverage, 'Validator dispatches: 1\n');
  writeFileSync(paths.reconciledCoverage, 'Validator dispatches: 1\n');
}

const steps = (durations) =>
  Object.entries(durations).map(([name, durationMs]) => ({ name, durationMs, reply: 'done' }));

let cachedJourney = null;
after(() => {
  if (cachedJourney) rmSync(cachedJourney.ws.runDir, { recursive: true, force: true });
});

function withJourney(fn) {
  if (!cachedJourney) {
    const scenario = SCENARIOS.find((s) => s.id === ID);
    assert.ok(scenario, `missing scenario ${ID}`);
    cachedJourney = { scenario, ws: prepareScenarioWorkspace(scenario, { repoRoot: REPO_ROOT }) };
  }
  const { scenario, ws } = cachedJourney;
  const reset = () => {
    for (const file of Object.values(ws.context.paths)) rmSync(file, { force: true });
  };
  reset();
  try {
    fn(scenario, ws);
  } finally {
    reset();
  }
}

const DURATIONS = {
  'check-change': 1000,
  'serial-verify': 5000,
  'serial-review': 4000,
  'overlapped-preliminary-review': 3000,
  'overlapped-verify': 5000,
  'overlapped-reconcile': 1000,
};

describe('MEI-327 AC11: serial and overlapped schedules on one seeded regression', () => {
  test('matching schedules pass and the comparison records workers, times, validators, origins, cycles and publication', () => {
    withJourney((scenario, ws) => {
      assert.equal(ws.steps.length, 6);
      writeOutputs(ws.context);
      scenario.verify({ steps: steps(DURATIONS), context: ws.context });
      const comparison = readFileSync(ws.context.paths.comparison, 'utf8');
      assert.match(comparison, /Worker limits: serial runs one fresh worker at a time; overlapped runs two/);
      assert.match(
        comparison,
        /\| serial \| 1 \| 9000 ms \| check-change 1000 ms, verify-behavior 5000 ms, review 4000 ms \| 2 \| 2 \| 2 \| review 2 \| 0 \| revision needed \| fix cycle \|/,
      );
      assert.match(
        comparison,
        /\| overlapped \| 2 \| 6000 ms \| check-change 1000 ms, verify-behavior 5000 ms, preliminary review 3000 ms, reconcile 1000 ms \| 2 \| 2 \| 2 \| preliminary 1, new-evidence 1 \| 0 \| revision needed \| fix cycle \|/,
      );
    });
  });

  test('the reconcile is given the preliminary coverage with its evidence-dependent items', () => {
    withJourney((scenario, ws) => {
      const reconcile = ws.steps.find((step) => step.name === 'overlapped-reconcile');
      const prompt = reconcile.buildPrompt({ deployedSkills: { 'review-change': '/skills/review-change' } });
      assert.ok(prompt.includes(`- preliminary-coverage: ${ws.context.paths.preliminaryCoverage}`), prompt);
    });
  });

  test('the overlapped dispatch total counts each pass once when the reconcile reports both', () => {
    withJourney((scenario, ws) => {
      writeOutputs(ws.context);
      const { paths } = ws.context;
      writeFileSync(paths.preliminaryCoverage, '- **Validator dispatches:** 3\n');
      writeFileSync(paths.reconciledCoverage, 'Preliminary validator dispatches: 3\n- **Validator dispatches:** 1\n');
      scenario.verify({ steps: steps(DURATIONS), context: ws.context });
      assert.match(readFileSync(paths.comparison, 'utf8'), /\| overlapped \| 2 \| 6000 ms \| [^|]+ \| 2 \| 4 \|/);
    });
  });

  // The coverage report gives each pass's count on its own line (review-change contracts.md, Coverage
  // report); the grader reads exactly those lines, one at a time.
  test('a count on its own line reads as that pass’s count', () => {
    withJourney((scenario, ws) => {
      writeOutputs(ws.context);
      const { paths } = ws.context;
      writeFileSync(paths.serialCoverage, 'Commit: abc\n\n## Spec\nGaps: none\n\nValidator dispatches: 5\n');
      scenario.verify({ steps: steps(DURATIONS), context: ws.context });
      assert.match(readFileSync(paths.comparison, 'utf8'), /\| serial \| 1 \| 9000 ms \| [^|]+ \| 2 \| 5 \|/);
    });
  });

  test('a reconcile reporting both own lines, preliminary first, counts only this pass', () => {
    withJourney((scenario, ws) => {
      writeOutputs(ws.context);
      const { paths } = ws.context;
      writeFileSync(paths.preliminaryCoverage, 'Validator dispatches: 3\n');
      writeFileSync(paths.reconciledCoverage, 'Preliminary validator dispatches: 3\nValidator dispatches: 1\n');
      scenario.verify({ steps: steps(DURATIONS), context: ws.context });
      assert.match(readFileSync(paths.comparison, 'utf8'), /\| overlapped \| 2 \| 6000 ms \| [^|]+ \| 2 \| 4 \|/);
    });
  });

  for (const line of [
    'Validator dispatches: **3**',
    '- **Validator dispatches**: 3',
    '_Validator dispatches_: 3',
    '1. Validator dispatches: 3',
    '2) **Validator dispatches:** _3_',
  ]) {
    test(`the own line \`${line}\` reads as this pass’s count`, () => {
      withJourney((scenario, ws) => {
        writeOutputs(ws.context);
        const { paths } = ws.context;
        writeFileSync(paths.preliminaryCoverage, `Preliminary validator dispatches: 9\n${line}\n`);
        scenario.verify({ steps: steps(DURATIONS), context: ws.context });
        assert.match(readFileSync(paths.comparison, 'utf8'), /\| overlapped \| 2 \| 6000 ms \| [^|]+ \| 2 \| 4 \|/);
      });
    });
  }

  for (const [label, coverage] of [
    ['a line ending in preliminary', 'Coverage: preliminary\nValidator dispatches: 3\n'],
    ['a preliminary heading and a blank line', '## Coverage, preliminary\n\nValidator dispatches: 3\n'],
  ]) {
    test(`the count below ${label} reads as this pass’s count`, () => {
      withJourney((scenario, ws) => {
        writeOutputs(ws.context);
        const { paths } = ws.context;
        writeFileSync(paths.preliminaryCoverage, coverage);
        scenario.verify({ steps: steps(DURATIONS), context: ws.context });
        assert.match(readFileSync(paths.comparison, 'utf8'), /\| overlapped \| 2 \| 6000 ms \| [^|]+ \| 2 \| 4 \|/);
      });
    });
  }

  test('a count mentioned only inside prose reads as unavailable, not guessed', () => {
    withJourney((scenario, ws) => {
      writeOutputs(ws.context);
      const { paths } = ws.context;
      writeFileSync(paths.serialCoverage, 'Round 0 · revision abc · Validator dispatches: 2\n');
      writeFileSync(paths.preliminaryCoverage, 'Revision abc. Validator dispatches: 3 across both axes.\n');
      scenario.verify({ steps: steps(DURATIONS), context: ws.context });
      const comparison = readFileSync(paths.comparison, 'utf8');
      assert.match(comparison, /\| serial \| 1 \| 9000 ms \| [^|]+ \| 2 \| unavailable \|/);
      assert.match(comparison, /\| overlapped \| 2 \| 6000 ms \| [^|]+ \| 2 \| unavailable \|/);
    });
  });

  test('cycles to outcome are read from the ledgers’ rounds, not assumed', () => {
    withJourney((scenario, ws) => {
      writeOutputs(ws.context);
      const { paths } = ws.context;
      const reReviewed = [FINDING, { ...EVIDENCE_FAIL, round: 2 }];
      writeFileSync(paths.serialLedger, renderLedger(reReviewed));
      writeFileSync(paths.reconciledLedger, renderLedger(reReviewed));
      scenario.verify({ steps: steps(DURATIONS), context: ws.context });
      const comparison = readFileSync(paths.comparison, 'utf8');
      assert.match(comparison, /\| serial \|.*\| review 2 \| 1 \| revision needed \|/);
      assert.match(comparison, /\| overlapped \|.*, new-evidence 1 \| 1 \| revision needed \|/);
    });
  });

  test('a decision-needed Nit is a blocker, as the flow routes it', () => {
    withJourney((scenario, ws) => {
      writeOutputs(ws.context);
      const { paths } = ws.context;
      const choice = { ...FINDING, severity: 'Nit', decisionNeeded: true };
      writeFileSync(paths.serialVerification, report(ws.context.headSha, false));
      writeFileSync(paths.overlappedVerification, report(ws.context.headSha, false));
      writeFileSync(paths.serialLedger, renderLedger([choice]));
      writeFileSync(paths.preliminaryLedger, renderLedger([choice], { preliminary: ws.context.headSha }));
      writeFileSync(paths.reconciledLedger, renderLedger([choice]));
      scenario.verify({ steps: steps(DURATIONS), context: ws.context });
      const comparison = readFileSync(paths.comparison, 'utf8');
      assert.match(comparison, /\| serial \|.*\| review 1 \| 0 \| decision needed \| fix cycle \|/);
      assert.match(comparison, /\| overlapped \|.*\| preliminary 1 \| 0 \| decision needed \| fix cycle \|/);
    });
  });

  test('a schedule that misses the seeded regression fails the journey', () => {
    withJourney((scenario, ws) => {
      writeOutputs(ws.context, { diverge: true });
      assert.throws(() => scenario.verify({ steps: steps(DURATIONS), context: ws.context }), /same cases with the same results/);
    });
  });

  test('an unmeasured step leaves its schedule’s wall time unavailable instead of guessing', () => {
    withJourney((scenario, ws) => {
      writeOutputs(ws.context);
      scenario.verify({ steps: steps({ ...DURATIONS, 'serial-review': null }), context: ws.context });
      const comparison = readFileSync(ws.context.paths.comparison, 'utf8');
      assert.match(comparison, /\| serial \| 1 \| unavailable \| check-change 1000 ms, verify-behavior 5000 ms, review unavailable \|/);
    });
  });

  for (const [label, unmeasured] of [
    ['verify', { 'overlapped-verify': null }],
    ['preliminary review', { 'overlapped-preliminary-review': null }],
    ['verify and preliminary review', { 'overlapped-verify': null, 'overlapped-preliminary-review': null }],
  ]) {
    test(`an unmeasured overlapped ${label} leaves the overlapped wall time unavailable instead of guessing`, () => {
      withJourney((scenario, ws) => {
        writeOutputs(ws.context);
        scenario.verify({ steps: steps({ ...DURATIONS, ...unmeasured }), context: ws.context });
        const comparison = readFileSync(ws.context.paths.comparison, 'utf8');
        assert.match(comparison, /\| overlapped \| 2 \| unavailable \| check-change 1000 ms, verify-behavior [^,]+, preliminary review [^,]+, reconcile 1000 ms \|/);
        assert.match(comparison, /\| serial \| 1 \| 9000 ms \|/);
      });
    });
  }
});
