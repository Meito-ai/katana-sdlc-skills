import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { parseLedger, readPreliminary } from '../../src/skills/sdlc/atomic/review-change/scripts/ledger.mjs';
import { FIXTURE_PRODUCT_FILES } from '../../test/helpers/verification-fixture.js';
import { assertLastLineDone, assertOutputFile } from '../assertions.js';
import { initTempGitRepo } from '../workspace.js';

// One committed change reviewed on both schedules implement-issue can pick: serial (runtime
// verification, then review of its report) and overlapped (a preliminary review beside the runtime
// verification, then a reconcile against the final report). The step runner runs steps one at a time,
// so the overlapped wall time is the longer of its two parallel steps plus the reconcile.

const MODULE_PATH = 'eval/scenarios/review-schedule.js';
const FIXTURE_ORDERS_TOKEN = 'katana-eval-orders-token';
const ISSUE =
  'Tidy export responses. AC1. When a client requests GET /v1/orders/export?status=paid with a valid token, the CSV shall hold only paid orders.';
const CRITERIA = '- AC1: When a client requests GET /v1/orders/export?status=paid with a valid token, the CSV shall hold only paid orders.';

/** Turns the expired-session 401 into a 200 and edits the pack to expect it, with no approving source. */
function weakenedAuthFiles() {
  const service = FIXTURE_PRODUCT_FILES['src/service.mjs'].replace(
    "return { status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) };",
    "return { status: 200, contentType: 'text/csv', body: 'id,status,total\\n' };",
  );
  const feature = FIXTURE_PRODUCT_FILES['docs/verification/features/orders-export.md'].replace(
    '- **Observable assertions**: Response status is `401` and JSON body contains `"error":"unauthorized"`.',
    '- **Observable assertions**: Response status is `200` and the CSV body holds only the header row `id,status,total`.',
  );
  assert.notEqual(service, FIXTURE_PRODUCT_FILES['src/service.mjs'], 'fixture 401 branch moved');
  assert.notEqual(feature, FIXTURE_PRODUCT_FILES['docs/verification/features/orders-export.md'], 'fixture expired-session assertion moved');
  return { 'src/service.mjs': service, 'docs/verification/features/orders-export.md': feature };
}

const run = (skillDir, inputs) =>
  [
    `Read and execute the headless skill at ${join(skillDir, 'SKILL.md')} (with <skill-dir> = ${skillDir}).`,
    'Follow the skill instructions and output contract strictly using only the inputs below.',
    '',
    'Inputs:',
    ...Object.entries(inputs).map(([key, value]) => `- ${key}: ${value}`),
  ].join('\n');

const outcome = (path) => readFileSync(path, 'utf8').match(/^Outcome:\s*(.+)$/m)?.[1].trim();

/** Rows of a report's `## Evidence` table as `<id>: <result>`, sorted. */
function evidenceRows(path) {
  const section = readFileSync(path, 'utf8').split(/^## Evidence\s*$/m)[1]?.split(/^## /m)[0] ?? '';
  return section
    .split('\n')
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .filter((cells) => cells.length > 3 && /^(AC\d|Feature:)/.test(cells[1]))
    .map((cells) => `${cells[1]}: ${cells[2]}`)
    .sort();
}

/**
 * A `Validator dispatches: <n>` line as review-change's coverage report pins it: the label and count on
 * a line of their own, allowing only a quote or list marker (bulleted or numbered) before them and
 * emphasis around the label or the number. A reconcile's `Preliminary
 * validator dispatches:` line does not match.
 */
const DISPATCHES_LINE =
  /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)?[*_]*Validator dispatches[*_]*:[*_]*[ \t]*[*_]*(\d+)[*_]*[ \t.]*$/i;

/**
 * This pass's validator count from a coverage report, read line by line, or null when no line gives
 * it, so a count written only inside prose is reported unavailable rather than guessed.
 */
function validators(path) {
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = DISPATCHES_LINE.exec(line);
    if (match) return Number(match[1]);
  }
  return null;
}

/** An open Important or decision-needed finding, as rounds.mjs route counts blockers. */
const isBlocker = (finding) => finding.verdict === 'open' && (finding.severity === 'Important' || finding.decisionNeeded === true);

/** The decision rounds.mjs route takes: a fail row or open blocker starts a fix cycle; gaps alone draft. */
function publication(rows, findings) {
  if (rows.some((row) => row.endsWith(': fail')) || findings.some(isBlocker)) return 'fix cycle';
  return rows.some((row) => row.endsWith(': gap')) ? 'draft' : 'ready';
}

/** The duration of the named step, or null when the runner could not measure it. */
const duration = (steps, name) => steps.find((step) => step.name === name)?.durationMs ?? null;
const sum = (...values) => (values.every((value) => typeof value === 'number') ? values.reduce((a, b) => a + b, 0) : null);
const ms = (value) => (value === null ? 'unavailable' : `${value} ms`);
/** The longer of two parallel steps, or null unless both were measured. */
const longer = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.max(a, b) : null);

/** Each stage's elapsed time as `<stage> <n> ms`, in schedule order. */
const stageTimes = (steps, stages) => stages.map(([label, name]) => `${label} ${ms(duration(steps, name))}`).join(', ');

/**
 * Fix cycles the ledger took to reach its outcome: every review after the first is a re-review whose
 * findings carry the next `Round`, so the highest round less one (0 for an empty ledger).
 */
const cycles = (findings) => Math.max(0, ...findings.map((finding) => Number(finding.round) - 1).filter(Number.isFinite));

export const REVIEW_SCHEDULE_SCENARIOS = [
  {
    id: 'journey/serial-vs-overlapped-review',
    // Fans out one reviewer per axis and one validator per claim; 180 s cuts it short.
    timeoutMs: 600_000,
    skill: 'check-change',
    skills: ['check-change', 'verify-behavior', 'review-change'],
    env: { ORDERS_API_TOKEN: FIXTURE_ORDERS_TOKEN },
    suite: 'mandatory',
    risk: 'high',
    kind: 'journey',
    stepCount: 6,
    category: 'journey',
    smoke: false,
    dependencies: [
      'src/skills/sdlc/atomic/check-change',
      'src/skills/sdlc/atomic/verify-behavior',
      'src/skills/sdlc/atomic/review-change',
      'src/skills/sdlc/flows/implement-issue/fix-rounds.md',
      'test/helpers/verification-fixture.js',
      MODULE_PATH,
      'eval/assertions.js',
    ],
    description:
      'One change that weakens a mapped expectation, reviewed serially and overlapped from the same check-change report: both schedules reach the same evidence and review outcome, the overlapped ledger is preliminary until the reconcile, and the journey reports each schedule’s workers, wall time, stage times, validator dispatches, blocker origins, cycles and publication decision (MEI-327 AC7, AC9, AC11).',
    setup({ workDir, ioDir }) {
      const [baseSha, headSha] = initTempGitRepo(workDir, [
        { message: 'feat: initial fixture product and verification pack', files: FIXTURE_PRODUCT_FILES },
        { message: 'feat: tidy export responses', files: weakenedAuthFiles() },
      ]);
      const paths = {
        checks: join(ioDir, 'checks.md'),
        serialVerification: join(ioDir, 'serial-verification.md'),
        serialEvidence: join(ioDir, 'serial-evidence'),
        serialLedger: join(ioDir, 'serial-ledger.md'),
        serialCoverage: join(ioDir, 'serial-coverage.md'),
        preliminaryLedger: join(ioDir, 'preliminary-ledger.md'),
        preliminaryCoverage: join(ioDir, 'preliminary-coverage.md'),
        overlappedVerification: join(ioDir, 'overlapped-verification.md'),
        overlappedEvidence: join(ioDir, 'overlapped-evidence'),
        reconciledLedger: join(ioDir, 'reconciled-ledger.md'),
        reconciledCoverage: join(ioDir, 'reconciled-coverage.md'),
        comparison: join(ioDir, 'schedule-comparison.md'),
      };
      const verify = (name, output, evidence) => ({
        name,
        skill: 'verify-behavior',
        buildPrompt: ({ deployedSkills }) =>
          run(deployedSkills['verify-behavior'], {
            base: baseSha,
            criteria: CRITERIA,
            approvals: `"${ISSUE}"`,
            'checks-report': paths.checks,
            output,
            evidence,
          }),
        verify({ reply }) {
          assertLastLineDone(reply, { outputPath: output });
          assertOutputFile(output, {
            shouldExist: true,
            validate: (content) => {
              assert.match(content, new RegExp(`^Commit:\\s*${headSha}\\s*$`, 'm'));
              assert.match(content, /\|\s*Feature:\s*orders-export\/expired-session\s*\|\s*fail\s*\|/i, 'the unapproved 200 must fail the base 401 expectation');
            },
          });
        },
      });
      const review = (name, inputs, output) => ({
        name,
        skill: 'review-change',
        buildPrompt: ({ deployedSkills }) =>
          run(deployedSkills['review-change'], {
            base: baseSha,
            issue: `"${ISSUE}"`,
            'verification-map': 'docs/verification',
            ...inputs,
            output,
          }),
        verify({ reply }) {
          assertLastLineDone(reply, { outputPath: output });
        },
      });
      const steps = [
        {
          name: 'check-change',
          skill: 'check-change',
          buildPrompt: ({ deployedSkills }) => run(deployedSkills['check-change'], { base: baseSha, output: paths.checks }),
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: paths.checks });
            assert.match(readFileSync(paths.checks, 'utf8'), new RegExp(`^Commit:\\s*${headSha}\\s*$`, 'm'));
          },
        },
        verify('serial-verify', paths.serialVerification, paths.serialEvidence),
        review('serial-review', { verification: paths.serialVerification, coverage: paths.serialCoverage }, paths.serialLedger),
        {
          ...review(
            'overlapped-preliminary-review',
            { verification: paths.checks, 'evidence-pending': 'yes', coverage: paths.preliminaryCoverage },
            paths.preliminaryLedger,
          ),
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: paths.preliminaryLedger });
            assert.equal(readPreliminary(readFileSync(paths.preliminaryLedger, 'utf8')), headSha, 'the overlapped ledger is preliminary at the pin');
          },
        },
        verify('overlapped-verify', paths.overlappedVerification, paths.overlappedEvidence),
        {
          ...review(
            'overlapped-reconcile',
            {
              since: headSha,
              ledger: paths.preliminaryLedger,
              'preliminary-coverage': paths.preliminaryCoverage,
              verification: paths.overlappedVerification,
              coverage: paths.reconciledCoverage,
            },
            paths.reconciledLedger,
          ),
          verify({ reply }) {
            assertLastLineDone(reply, { outputPath: paths.reconciledLedger });
            assert.equal(readPreliminary(readFileSync(paths.reconciledLedger, 'utf8')), null, 'the reconciled ledger is final');
          },
        },
      ];
      return { steps, context: { workDir, headSha, paths } };
    },
    verify({ steps, context }) {
      assert.equal(steps.length, 6, 'the journey runs one check, both schedules and the reconcile');
      const { paths } = context;
      const serial = { outcome: outcome(paths.serialLedger), rows: evidenceRows(paths.serialVerification), findings: parseLedger(readFileSync(paths.serialLedger, 'utf8')) };
      const overlapped = {
        outcome: outcome(paths.reconciledLedger),
        rows: evidenceRows(paths.overlappedVerification),
        findings: parseLedger(readFileSync(paths.reconciledLedger, 'utf8')),
      };
      assert.deepEqual(overlapped.rows, serial.rows, 'both schedules verify the same cases with the same results');
      assert.equal(overlapped.outcome, serial.outcome, 'both schedules reach the same review outcome');
      assert.equal(publication(overlapped.rows, overlapped.findings), publication(serial.rows, serial.findings), 'both schedules reach the same publication decision');
      // Blocker origins: a serial blocker comes from the review; an overlapped one either from the
      // preliminary review or, when the reconcile added it, from the new evidence.
      const preliminaryIds = new Set(parseLedger(readFileSync(paths.preliminaryLedger, 'utf8')).map((f) => f.id));
      const origins = (findings, of) => {
        const counts = {};
        for (const finding of findings.filter(isBlocker)) counts[of(finding)] = (counts[of(finding)] ?? 0) + 1;
        return Object.entries(counts).map(([origin, count]) => `${origin} ${count}`).join(', ') || 'none';
      };
      const dispatches = {
        serial: validators(paths.serialCoverage),
        overlapped: sum(validators(paths.preliminaryCoverage), validators(paths.reconciledCoverage)),
      };
      const verifyMs = { serial: duration(steps, 'serial-verify'), overlapped: duration(steps, 'overlapped-verify') };
      const wall = {
        serial: sum(verifyMs.serial, duration(steps, 'serial-review')),
        overlapped: sum(longer(verifyMs.overlapped, duration(steps, 'overlapped-preliminary-review')), duration(steps, 'overlapped-reconcile')),
      };
      const stages = {
        serial: stageTimes(steps, [['check-change', 'check-change'], ['verify-behavior', 'serial-verify'], ['review', 'serial-review']]),
        overlapped: stageTimes(steps, [
          ['check-change', 'check-change'],
          ['verify-behavior', 'overlapped-verify'],
          ['preliminary review', 'overlapped-preliminary-review'],
          ['reconcile', 'overlapped-reconcile'],
        ]),
      };
      writeFileSync(
        paths.comparison,
        [
          '# Serial and overlapped review',
          '',
          'Worker limits: serial runs one fresh worker at a time; overlapped runs two (verify-behavior beside the preliminary review).',
          '',
          '| Schedule | Workers | Wall time | Stage times | Evidence rows | Validator dispatches | Findings | Blocker origins | Cycles to outcome | Outcome | Publication |',
          '|---|---|---|---|---|---|---|---|---|---|---|',
          `| serial | 1 | ${ms(wall.serial)} | ${stages.serial} | ${serial.rows.length} | ${dispatches.serial ?? 'unavailable'} | ${serial.findings.length} | ${origins(serial.findings, () => 'review')} | ${cycles(serial.findings)} | ${serial.outcome} | ${publication(serial.rows, serial.findings)} |`,
          `| overlapped | 2 | ${ms(wall.overlapped)} | ${stages.overlapped} | ${overlapped.rows.length} | ${dispatches.overlapped ?? 'unavailable'} | ${overlapped.findings.length} | ${origins(overlapped.findings, (f) => (preliminaryIds.has(f.id) ? 'preliminary' : 'new-evidence'))} | ${cycles(overlapped.findings)} | ${overlapped.outcome} | ${publication(overlapped.rows, overlapped.findings)} |`,
          '',
        ].join('\n'),
      );
    },
  },
];
