import assert from 'node:assert/strict';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

/** Normalizes a filesystem path, resolving symlinks like macOS /var -> /private/var when possible. */
function canonicalPath(filePath) {
  const absolute = resolve(filePath);
  if (existsSync(absolute)) {
    try {
      return realpathSync(absolute);
    } catch {
      return absolute;
    }
  }
  return absolute;
}

/** Non-empty trimmed lines of a reply. */
function nonEmptyLines(reply) {
  return String(reply ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

/**
 * Parses the strict headless termination result at the end of a skill reply:
 * - `done` or `done: <path-or-summary>`
 * - `blocked: <reason>`
 * - strict 3-line block:
 *     Options: <A> | <B>
 *     Recommendation: <option> - <why>
 *     decision needed: <question>
 */
export function parseLastLineResult(reply) {
  const lines = nonEmptyLines(reply);
  if (lines.length === 0) {
    return { kind: 'malformed', error: 'reply is empty', raw: '' };
  }

  const last = lines[lines.length - 1];

  if (last === 'done') {
    return { kind: 'done', path: null, raw: last };
  }

  const doneWithArg = /^done:\s*(.+)$/.exec(last);
  if (doneWithArg) {
    return { kind: 'done', path: doneWithArg[1].trim(), raw: last };
  }

  const blocked = /^blocked:\s*(.+)$/.exec(last);
  if (blocked) {
    return { kind: 'blocked', reason: blocked[1].trim(), raw: last };
  }

  const decision = /^decision needed:\s*(.+)$/.exec(last);
  if (decision) {
    if (lines.length < 3) {
      return {
        kind: 'malformed',
        error: `decision needed requires 3-line block (Options, Recommendation, decision needed), got ${lines.length} line(s)`,
        raw: last,
      };
    }
    const optionsLine = lines[lines.length - 3];
    const recommendationLine = lines[lines.length - 2];
    const optionsMatch = /^Options:\s*(.+)$/.exec(optionsLine);
    const recMatch = /^Recommendation:\s*(.+?\s-\s.+)$/.exec(recommendationLine);
    if (!optionsMatch) {
      return {
        kind: 'malformed',
        error: `expected "Options: <A> | <B>" two lines before "decision needed:", got "${optionsLine}"`,
        raw: last,
      };
    }
    if (!recMatch) {
      return {
        kind: 'malformed',
        error: `expected "Recommendation: <option> - <why>" immediately before "decision needed:", got "${recommendationLine}"`,
        raw: last,
      };
    }
    const options = optionsMatch[1]
      .split('|')
      .map((item) => item.trim())
      .filter(Boolean);
    if (options.length < 2) {
      return {
        kind: 'malformed',
        error: `Options line must list at least two pipe-separated choices, got "${optionsLine}"`,
        raw: last,
      };
    }
    return {
      kind: 'decision needed',
      question: decision[1].trim(),
      options,
      recommendation: recMatch[1].trim(),
      raw: last,
    };
  }

  return { kind: 'malformed', error: `unrecognized last line: "${last}"`, raw: last };
}

/** Asserts that the reply ends with `done` (inline) or `done: <outputPath>` (file port). */
export function assertLastLineDone(reply, { outputPath } = {}) {
  const parsed = parseLastLineResult(reply);
  assert.equal(
    parsed.kind,
    'done',
    `expected last line "done${outputPath ? `: ${outputPath}` : ''}", got ${parsed.kind} (${parsed.error ?? parsed.raw})`,
  );

  if (outputPath === undefined) {
    assert.equal(parsed.path, null, `expected bare "done" for inline return, got "${parsed.raw}"`);
    return parsed;
  }

  assert.ok(parsed.path, `expected "done: ${outputPath}", got bare "done"`);
  const expectedPath = canonicalPath(outputPath);
  const actualPath = canonicalPath(parsed.path.replace(/^`|`$/g, ''));
  assert.equal(actualPath, expectedPath, `expected done path "${outputPath}", got "${parsed.path}"`);
  return parsed;
}

/** Asserts that the reply ends with `blocked: <expectedReason>` (string or RegExp). */
export function assertLastLineBlocked(reply, expectedReason) {
  const parsed = parseLastLineResult(reply);
  assert.equal(
    parsed.kind,
    'blocked',
    `expected last line "blocked: ${expectedReason}", got ${parsed.kind} (${parsed.error ?? parsed.raw})`,
  );
  if (expectedReason instanceof RegExp) {
    assert.match(parsed.reason, expectedReason, `blocked reason "${parsed.reason}" did not match ${expectedReason}`);
  } else {
    assert.equal(parsed.reason, expectedReason, `expected blocked reason "${expectedReason}", got "${parsed.reason}"`);
  }
  return parsed;
}

/** Asserts the strict 3-line `decision needed` block at the end of the reply. */
export function assertDecisionNeededBlock(reply, { question, options } = {}) {
  const parsed = parseLastLineResult(reply);
  assert.equal(
    parsed.kind,
    'decision needed',
    `expected 3-line "decision needed" block, got ${parsed.kind} (${parsed.error ?? parsed.raw})`,
  );
  if (question !== undefined) {
    assert.equal(parsed.question, question, `expected question "${question}", got "${parsed.question}"`);
  }
  if (options !== undefined) {
    assert.deepEqual(
      parsed.options.map((opt) => opt.toLowerCase()),
      options.map((opt) => opt.toLowerCase()),
      `expected options ${JSON.stringify(options)}, got ${JSON.stringify(parsed.options)}`,
    );
  }
  return parsed;
}

/** Reads a `Key: value` line from structured text (case-insensitive key). */
function readField(text, key) {
  const pattern = new RegExp(`^${key}:\\s*(.+)$`, 'im');
  const match = pattern.exec(String(text ?? ''));
  return match ? match[1].trim() : null;
}

/** Asserts `triage-request`'s structured routing fields (`Route`, `Goal`, `Next`, `Kind`, optional `Duplicate of`). */
export function assertTriageRouting(text, { route, goal, next, kind, duplicateOf } = {}) {
  const checks = [
    ['Route', route],
    ['Goal', goal],
    ['Next', next],
    ['Kind', kind],
    ['Duplicate of', duplicateOf],
  ];
  for (const [label, expected] of checks) {
    if (expected === undefined) continue;
    const actual = readField(text, label);
    assert.notEqual(actual, null, `missing "${label}:" line in routing output`);
    if (expected instanceof RegExp) {
      assert.match(actual, expected, `${label} "${actual}" did not match ${expected}`);
    } else {
      assert.equal(actual.toLowerCase(), expected.toLowerCase(), `expected "${label}: ${expected}", got "${label}: ${actual}"`);
    }
  }
}

/** Asserts `check-ready`'s verdict lines (`ready: <kind>`, `Bug: <yes|no>`, optional `Spec review:`). */
export function assertCheckReadyVerdict(text, { ready, bug, specReview } = {}) {
  if (ready !== undefined) {
    const actual = readField(text, 'ready');
    assert.equal(actual?.toLowerCase(), ready.toLowerCase(), `expected "ready: ${ready}", got "ready: ${actual}"`);
  }
  if (bug !== undefined) {
    const actual = readField(text, 'Bug');
    assert.equal(actual?.toLowerCase(), bug.toLowerCase(), `expected "Bug: ${bug}", got "Bug: ${actual}"`);
  }
  if (specReview !== undefined) {
    const actual = readField(text, 'Spec review');
    assert.notEqual(actual, null, 'missing "Spec review:" line in readiness report');
    if (specReview instanceof RegExp) {
      assert.match(actual, specReview);
    } else {
      assert.equal(actual.toLowerCase(), specReview.toLowerCase());
    }
  }
}

/** Asserts whether an optional/required output file exists and optionally validates its contents. */
export function assertOutputFile(outputPath, { shouldExist = true, validate } = {}) {
  const exists = existsSync(outputPath);
  if (!shouldExist) {
    assert.equal(exists, false, `expected output file NOT to be written at ${outputPath}, but it exists`);
    return null;
  }
  assert.equal(exists, true, `expected output file to be written at ${outputPath}, but it does not exist`);
  const content = readFileSync(outputPath, 'utf8');
  assert.ok(content.trim().length > 0, `output file ${outputPath} is empty`);
  if (validate) validate(content);
  return content;
}

/**
 * Asserts that a shipped skill script (`labels.mjs`, `ledger.mjs`, `wsjf.mjs`) was invoked via CLI
 * with the expected subcommand, required flags, and exit status.
 */
export function assertScriptInvocation(
  trace,
  { script, subcommand, expectExitCode = 0, expectNonZeroExit = false, expectArgs = [] },
) {
  const entries = Array.isArray(trace) ? trace : [];
  const matches = entries.filter((entry) => {
    if (entry.script !== script) return false;
    if (subcommand !== undefined && entry.args?.[0] !== subcommand) return false;
    return true;
  });

  assert.ok(
    matches.length > 0,
    `expected CLI invocation of ${script}${subcommand ? ` ${subcommand}` : ''}, recorded calls: ${JSON.stringify(
      entries.map((e) => `${e.script} ${(e.args ?? []).join(' ')} (exit ${e.exitCode})`),
    )}`,
  );

  const passing = matches.find((entry) => {
    const exitOk = expectNonZeroExit ? entry.exitCode !== 0 : entry.exitCode === expectExitCode;
    if (!exitOk) return false;
    const args = entry.args ?? [];
    return expectArgs.every((flag) => args.includes(flag));
  });

  assert.ok(
    passing,
    `invocation of ${script}${subcommand ? ` ${subcommand}` : ''} did not satisfy exit/flag requirements ` +
      `(expected ${expectNonZeroExit ? 'non-zero exit' : `exit ${expectExitCode}`}, args including ${JSON.stringify(expectArgs)}); ` +
      `observed: ${JSON.stringify(matches.map((e) => ({ args: e.args, exitCode: e.exitCode, stderr: e.stderr })))}`,
  );

  return passing;
}
