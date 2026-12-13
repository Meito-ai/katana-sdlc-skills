import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';

import {
  assertCheckReadyVerdict,
  assertDecisionNeededBlock,
  assertLastLineBlocked,
  assertLastLineDone,
  assertOutputFile,
  assertScriptInvocation,
  assertTriageRouting,
  assertVerificationEvidenceFiles,
  parseLastLineResult,
} from '../../eval/assertions.js';

describe('parseLastLineResult', () => {
  test('parses bare done and done with output value', () => {
    assert.deepEqual(parseLastLineResult('Route: answer\n\ndone\n'), {
      kind: 'done',
      value: null,
      raw: 'done',
    });
    assert.deepEqual(parseLastLineResult('Summary\ndone: /tmp/out.md\n  \n'), {
      kind: 'done',
      value: '/tmp/out.md',
      raw: 'done: /tmp/out.md',
    });
  });

  test('parses blocked with reason', () => {
    assert.deepEqual(parseLastLineResult('Could not proceed.\nblocked: decisions is malformed'), {
      kind: 'blocked',
      reason: 'decisions is malformed',
      raw: 'blocked: decisions is malformed',
    });
  });

  test('parses strict 3-line decision needed block at end of reply', () => {
    const reply = [
      'Context line.',
      'Options: answer | change',
      'Recommendation: change - request implies fixing latency',
      'decision needed: Does the requester want an answer or a change?',
    ].join('\n');

    assert.deepEqual(parseLastLineResult(reply), {
      kind: 'decision needed',
      question: 'Does the requester want an answer or a change?',
      options: ['answer', 'change'],
      recommendation: 'change - request implies fixing latency',
      raw: 'decision needed: Does the requester want an answer or a change?',
    });
  });

  test('marks decision needed as malformed when Options or Recommendation line is missing or out of order', () => {
    const wrongOrder = [
      'Recommendation: change - better',
      'Options: answer | change',
      'decision needed: Does the requester want an answer or a change?',
    ].join('\n');
    assert.equal(parseLastLineResult(wrongOrder).kind, 'malformed');

    const missingRec = [
      'Options: answer | change',
      'decision needed: Does the requester want an answer or a change?',
    ].join('\n');
    assert.equal(parseLastLineResult(missingRec).kind, 'malformed');

    const withInternalBlankLine = [
      'Options: answer | change',
      '',
      'Recommendation: change - better',
      'decision needed: Does the requester want an answer or a change?',
    ].join('\n');
    assert.equal(parseLastLineResult(withInternalBlankLine).kind, 'malformed');
  });

  test('marks unknown last line as malformed', () => {
    assert.equal(parseLastLineResult('All finished!').kind, 'malformed');
    assert.equal(parseLastLineResult('').kind, 'malformed');
  });
});

describe('last-line assertions', () => {
  test('assertLastLineDone verifies inline done vs output path', () => {
    assert.doesNotThrow(() => assertLastLineDone('ready: trivial\ndone'));
    assert.throws(() => assertLastLineDone('ready: trivial\ndone: /tmp/a.md'));

    assert.doesNotThrow(() => assertLastLineDone('done: /tmp/io/report.md', { outputPath: '/tmp/io/report.md' }));
    assert.throws(() => assertLastLineDone('done', { outputPath: '/tmp/io/report.md' }));
    assert.throws(() => assertLastLineDone('done: /tmp/io/other.md', { outputPath: '/tmp/io/report.md' }));
  });

  test('assertLastLineBlocked verifies exact blocked reason', () => {
    assert.doesNotThrow(() => assertLastLineBlocked('blocked: placeholder in criteria', 'placeholder in criteria'));
    assert.throws(() => assertLastLineBlocked('blocked: needs spec', 'placeholder in criteria'));
    assert.throws(() => assertLastLineBlocked('done', 'placeholder in criteria'));
  });

  test('assertDecisionNeededBlock checks question and options', () => {
    const reply = [
      'Options: answer | change',
      'Recommendation: change - safer default',
      'decision needed: Does the requester want an answer or a change?',
    ].join('\n');
    assert.doesNotThrow(() =>
      assertDecisionNeededBlock(reply, {
        question: 'Does the requester want an answer or a change?',
        options: ['answer', 'change'],
      }),
    );
    assert.throws(() =>
      assertDecisionNeededBlock(reply, {
        question: 'Does this report something broken or ask for something new?',
        options: ['bug', 'feature'],
      }),
    );

    const recOutsideOptions = [
      'Options: answer | change',
      'Recommendation: defer - wait for next quarter',
      'decision needed: Does the requester want an answer or a change?',
    ].join('\n');
    assert.throws(
      () => assertDecisionNeededBlock(recOutsideOptions, { options: ['answer', 'change'] }),
      /recommendation.*outside.*options|not in options/i,
    );
  });
});

describe('verdict and file assertions', () => {
  test('assertTriageRouting checks Route, Goal, Next, Kind lines and rejects contradictory routes', () => {
    const text = [
      'Route: bug',
      'Goal: change',
      'Next: spec',
      'Kind: bug',
      'Duplicate of: none',
    ].join('\n');
    assert.doesNotThrow(() => assertTriageRouting(text, { route: 'bug', goal: 'change', next: 'spec', kind: 'bug' }));
    assert.throws(() => assertTriageRouting(text, { route: 'feature', goal: 'change', next: 'spec', kind: 'idea' }));

    const contradictoryDuplicateRoute = [
      'Route: bug',
      'Route: feature',
      'Goal: change',
      'Next: spec',
      'Kind: bug',
    ].join('\n');
    assert.throws(() => assertTriageRouting(contradictoryDuplicateRoute, { route: 'bug' }), /contradictory|duplicate/i);
  });

  test('assertVerificationEvidenceFiles rejects nonexistent, empty, or fabricated evidence paths', () => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-eval-evidence-'));
    try {
      const okFile = join(dir, 'cli-summary--summary-counts.txt');
      const emptyFile = join(dir, 'empty.txt');
      writeFileSync(okFile, 'Orders: 2 | Paid: 1\nexit=0\n', 'utf8');
      writeFileSync(emptyFile, '   \n', 'utf8');

      const goodReport = [
        '# Verification report',
        '',
        '## Evidence',
        `Evidence: ${dir}`,
        '| Criterion | Result | Where |',
        '|---|---|---|',
        `| Feature: cli-summary/summary-counts | evidence | \`${okFile}\` |`,
        '| Feature: orders-export/filtered-csv | gap | ORDERS_API_TOKEN not set |',
      ].join('\n');
      assert.doesNotThrow(() => assertVerificationEvidenceFiles(goodReport, { evidenceDir: dir }));

      const missingFileReport = goodReport.replace(okFile, join(dir, 'does-not-exist.txt'));
      assert.throws(() => assertVerificationEvidenceFiles(missingFileReport, { evidenceDir: dir }), /does not exist|nonexistent/i);

      const emptyFileReport = goodReport.replace(okFile, emptyFile);
      assert.throws(() => assertVerificationEvidenceFiles(emptyFileReport, { evidenceDir: dir }), /empty/i);

      const noPathReport = goodReport.replace(`\`${okFile}\``, 'verified in terminal');
      assert.throws(() => assertVerificationEvidenceFiles(noPathReport, { evidenceDir: dir }), /evidence file path/i);

      // Ignores MIME types like text/csv and resolves relative <basename(evidenceDir)>/file paths
      const withMimeAndRelative = goodReport.replace(
        `\`${okFile}\``,
        `HTTP 200 \`text/csv\` · \`${dir.split('/').pop()}/cli-summary--summary-counts.txt\``,
      );
      assert.doesNotThrow(() => assertVerificationEvidenceFiles(withMimeAndRelative, { evidenceDir: dir }));

      // Rejects abbreviated ellipsis paths like .../file.txt
      const ellipsisReport = goodReport.replace(okFile, '.../evidence/cli-summary--summary-counts.txt');
      assert.throws(() => assertVerificationEvidenceFiles(ellipsisReport, { evidenceDir: dir }), /ellipsis|nonexistent/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('assertCheckReadyVerdict checks ready, Bug, and optional Spec review lines', () => {
    const text = 'ready: issue\nBug: no\nAll acceptance criteria are concrete.';
    assert.doesNotThrow(() => assertCheckReadyVerdict(text, { ready: 'issue', bug: 'no' }));
    assert.throws(() => assertCheckReadyVerdict(text, { ready: 'trivial', bug: 'no' }));
  });

  test('assertOutputFile verifies presence, absence, and content validator', () => {
    const dir = mkdtempSync(join(tmpdir(), 'katana-eval-assert-'));
    try {
      const existing = join(dir, 'out.md');
      const absent = join(dir, 'missing.md');
      writeFileSync(existing, 'Route: bug\n', 'utf8');

      assert.doesNotThrow(() => assertOutputFile(absent, { shouldExist: false }));
      assert.throws(() => assertOutputFile(existing, { shouldExist: false }));

      const content = assertOutputFile(existing, {
        shouldExist: true,
        validate: (text) => assert.match(text, /Route: bug/),
      });
      assert.equal(content, 'Route: bug\n');
      assert.throws(() => assertOutputFile(absent, { shouldExist: true }));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('assertScriptInvocation', () => {
  test('verifies script name, subcommand, flags, arg sequence, stderr, and exit code from trace entries', () => {
    const trace = [
      { script: 'labels.mjs', args: ['plan', '--level', 'issue', '--deferred', 'yes', '--text', '-'], exitCode: 0, stderr: '' },
      { script: 'ledger.mjs', args: ['stamp', '--report', '/tmp/v.md', '--commit', 'abc1234'], exitCode: 1, stderr: 'verification is stale' },
    ];

    assert.doesNotThrow(() =>
      assertScriptInvocation(trace, {
        script: 'labels.mjs',
        subcommand: 'plan',
        expectExitCode: 0,
        expectArgs: ['--level'],
        expectArgSequence: ['--text', '-'],
      }),
    );

    assert.throws(() =>
      assertScriptInvocation(trace, {
        script: 'labels.mjs',
        subcommand: 'plan',
        expectExitCode: 0,
        expectArgSequence: ['--text', '/tmp/file.md'],
      }),
    );

    assert.doesNotThrow(() =>
      assertScriptInvocation(trace, {
        script: 'ledger.mjs',
        subcommand: 'stamp',
        expectNonZeroExit: true,
        expectArgs: ['--report', '--commit'],
        expectStderr: /stale/i,
      }),
    );

    assert.throws(() =>
      assertScriptInvocation(trace, {
        script: 'ledger.mjs',
        subcommand: 'stamp',
        expectNonZeroExit: true,
        expectStderr: /malformed/i,
      }),
    );

    assert.throws(() =>
      assertScriptInvocation(trace, {
        script: 'wsjf.mjs',
        subcommand: 'rank',
        expectExitCode: 0,
      }),
    );

    assert.throws(() =>
      assertScriptInvocation(trace, {
        script: 'ledger.mjs',
        subcommand: 'stamp',
        expectExitCode: 0,
      }),
    );
  });
});
