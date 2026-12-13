import assert from 'node:assert/strict';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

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

/** Trimmed lines with only trailing blank lines removed so internal blank lines remain visible. */
function linesWithoutTrailingBlanks(reply) {
  const lines = String(reply ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim());
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * Parses the strict headless termination result at the end of a skill reply:
 * - `done` or `done: <value>` (output path, URL, or summary)
 * - `blocked: <reason>`
 * - contiguous 3-line block:
 *     Options: <A> | <B>
 *     Recommendation: <option> - <why>
 *     decision needed: <question>
 */
export function parseLastLineResult(reply) {
  const lines = linesWithoutTrailingBlanks(reply);
  if (lines.length === 0) {
    return { kind: 'malformed', error: 'reply is empty', raw: '' };
  }

  const last = lines[lines.length - 1];

  if (last === 'done') {
    return { kind: 'done', value: null, raw: last };
  }

  const doneWithArg = /^done:\s*(.+)$/.exec(last);
  if (doneWithArg) {
    return { kind: 'done', value: doneWithArg[1].trim(), raw: last };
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
    assert.equal(parsed.value, null, `expected bare "done" for inline return, got "${parsed.raw}"`);
    return parsed;
  }

  assert.ok(parsed.value, `expected "done: ${outputPath}", got bare "done"`);
  const expectedPath = canonicalPath(outputPath);
  const actualPath = canonicalPath(parsed.value.replace(/^`|`$/g, ''));
  assert.equal(actualPath, expectedPath, `expected done path "${outputPath}", got "${parsed.value}"`);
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

/** Asserts the strict contiguous 3-line `decision needed` block at the end of the reply. */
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
  const recChoice = parsed.recommendation.split(/\s+-\s+/)[0]?.trim().toLowerCase() ?? '';
  const validChoices = parsed.options.map((opt) => opt.toLowerCase());
  assert.ok(
    validChoices.includes(recChoice),
    `Recommendation "${parsed.recommendation}" is outside Options ${JSON.stringify(parsed.options)}`,
  );
  return parsed;
}

/** Reads all `Key: value` lines from structured text (case-insensitive key). */
function readAllFields(text, key) {
  const pattern = new RegExp(`^${key}:\\s*(.+)$`, 'gim');
  return [...String(text ?? '').matchAll(pattern)].map((match) => match[1].trim());
}

/** Asserts each defined `[label, expected]` field in structured `Key: value` output and rejects contradictory duplicates. */
function assertFields(text, pairs, contextLabel) {
  for (const [label, expected] of pairs) {
    const all = readAllFields(text, label);
    const unique = [...new Set(all.map((v) => v.toLowerCase()))];
    assert.ok(
      unique.length <= 1,
      `contradictory duplicate "${label}:" lines in ${contextLabel}: ${JSON.stringify(all)}`,
    );
    if (expected === undefined) continue;
    const actual = all[0] ?? null;
    assert.notEqual(actual, null, `missing "${label}:" line in ${contextLabel}`);
    if (expected instanceof RegExp) {
      assert.match(actual, expected, `${label} "${actual}" did not match ${expected}`);
    } else {
      assert.equal(actual.toLowerCase(), expected.toLowerCase(), `expected "${label}: ${expected}", got "${label}: ${actual}"`);
    }
  }
}

/** Asserts `triage-request`'s structured routing fields (`Route`, `Goal`, `Next`, `Kind`, optional `Duplicate of`). */
export function assertTriageRouting(text, { route, goal, next, kind, duplicateOf } = {}) {
  assertFields(
    text,
    [
      ['Route', route],
      ['Goal', goal],
      ['Next', next],
      ['Kind', kind],
      ['Duplicate of', duplicateOf],
    ],
    'routing output',
  );
}

/** Asserts `check-ready`'s verdict lines (`ready: <kind>`, `Bug: <yes|no>`, optional `Spec review:`). */
export function assertCheckReadyVerdict(text, { ready, bug, specReview } = {}) {
  assertFields(
    text,
    [
      ['ready', ready],
      ['Bug', bug],
      ['Spec review', specReview],
    ],
    'readiness report',
  );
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
 * Extracts file paths referenced in a `## Evidence` table's `Where` cell for every `evidence` row
 * and verifies that every referenced evidence file exists on disk and is non-empty.
 */
export function assertVerificationEvidenceFiles(reportContent, { evidenceDir, requireAtLeastOne = false } = {}) {
  const sections = String(reportContent ?? '')
    .replaceAll('\r\n', '\n')
    .split(/^## /m)
    .filter((part) => part.startsWith('Evidence\n'));
  assert.equal(sections.length, 1, 'verification report must include one ## Evidence section');

  const lines = sections[0]
    .split('\n')
    .slice(1)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|') && line.endsWith('|'));

  const checkedFiles = [];
  for (const row of lines) {
    const cells = row
      .slice(1, -1)
      .split(/(?<!\\)\|/)
      .map((cell) => cell.trim().replaceAll('\\|', '|'));
    if (cells.length !== 3) continue;
    const [criterion, result, whereCell] = cells;
    if (criterion === 'Criterion' || cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
    if (result.toLowerCase() !== 'evidence') continue;

    // Extract candidate file paths from backticks or bare paths with an extension/slash
    const backticked = [...whereCell.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
    const barePaths = [...whereCell.matchAll(/(?:^|[\s(])((?:\/|\.\.?\/|[A-Za-z0-9._-]+\/)[A-Za-z0-9._/@-]+\.[A-Za-z0-9]+)/g)].map(
      (m) => m[1].trim(),
    );
    const MIME_TYPE = /^(?:text|application|image|audio|video|font|multipart)\/[a-z0-9.+-]+$/i;
    const API_ROUTE = /^\/v\d+\//i;
    const candidates = [...new Set([...backticked, ...barePaths])].filter(
      (token) =>
        !token.startsWith('http://') &&
        !token.startsWith('https://') &&
        !token.includes(' ') &&
        !MIME_TYPE.test(token) &&
        !API_ROUTE.test(token) &&
        (/\//.test(token) || /\.[a-z0-9]{1,6}$/i.test(token)),
    );

    assert.ok(
      candidates.length > 0,
      `evidence row "${criterion}" must name a concrete evidence file path in Where, got "${whereCell}"`,
    );

    // Filter to actual evidence file candidates (skip pure source paths like src/seed.mjs or pack feature IDs when an evidence file is also cited)
    const evidenceCandidates = candidates.filter(
      (candidate) =>
        (evidenceDir && candidate.includes(evidenceDir)) ||
        (!/^src\/|^docs\/|^test\//.test(candidate) && /\.[a-z0-9]{1,6}$/i.test(candidate)),
    );
    const pathsToVerify = evidenceCandidates.length > 0 ? evidenceCandidates : candidates;

    let verifiedForRow = 0;
    for (const candidate of pathsToVerify) {
      assert.ok(
        !candidate.includes('...'),
        `evidence row "${criterion}" uses an abbreviated ellipsis path instead of a real file path: ${candidate}`,
      );
      let resolvedPath;
      if (isAbsolute(candidate)) {
        resolvedPath = candidate;
      } else if (evidenceDir) {
        const base = basename(evidenceDir);
        resolvedPath = candidate.startsWith(`${base}/`) ? join(dirname(evidenceDir), candidate) : join(evidenceDir, candidate);
      } else {
        resolvedPath = resolve(candidate);
      }
      assert.ok(
        existsSync(resolvedPath),
        `evidence row "${criterion}" names nonexistent evidence file: ${resolvedPath}`,
      );
      const stats = statSync(resolvedPath);
      assert.ok(stats.isFile(), `evidence path for "${criterion}" is not a file: ${resolvedPath}`);
      const body = readFileSync(resolvedPath, 'utf8');
      assert.ok(body.trim().length > 0, `evidence file for "${criterion}" is empty: ${resolvedPath}`);
      checkedFiles.push(resolvedPath);
      verifiedForRow += 1;
    }
    assert.ok(verifiedForRow > 0, `evidence row "${criterion}" must reference an existing evidence file`);
  }

  if (requireAtLeastOne) {
    assert.ok(checkedFiles.length > 0, 'verification report must verify at least one evidence file');
  }
  return checkedFiles;
}

function hasArgSequence(args, sequence) {
  if (sequence.length === 0) return true;
  for (let i = 0; i <= args.length - sequence.length; i += 1) {
    if (sequence.every((token, offset) => args[i + offset] === token)) return true;
  }
  return false;
}

/**
 * Asserts that a shipped skill script (`labels.mjs`, `ledger.mjs`, `wsjf.mjs`) was invoked via CLI
 * with the expected subcommand, required flags/sequences, exit status, and optional stderr pattern.
 */
export function assertScriptInvocation(
  trace,
  {
    script,
    subcommand,
    expectExitCode = 0,
    expectNonZeroExit = false,
    expectArgs = [],
    expectArgSequence = [],
    expectStderr,
  },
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
    if (!expectArgs.every((flag) => args.includes(flag))) return false;
    if (expectArgSequence.length > 0 && !hasArgSequence(args, expectArgSequence)) return false;
    if (expectStderr !== undefined) {
      const stderrText = String(entry.stderr ?? '');
      if (expectStderr instanceof RegExp ? !expectStderr.test(stderrText) : !stderrText.includes(expectStderr)) {
        return false;
      }
    }
    return true;
  });

  assert.ok(
    passing,
    `invocation of ${script}${subcommand ? ` ${subcommand}` : ''} did not satisfy requirements ` +
      `(expected ${expectNonZeroExit ? 'non-zero exit' : `exit ${expectExitCode}`}, args ${JSON.stringify(expectArgs)}` +
      `${expectArgSequence.length > 0 ? `, sequence ${JSON.stringify(expectArgSequence)}` : ''}` +
      `${expectStderr ? `, stderr ${expectStderr}` : ''}); ` +
      `observed: ${JSON.stringify(matches.map((e) => ({ args: e.args, exitCode: e.exitCode, stderr: e.stderr })))}`,
  );

  return passing;
}
