/**
 * Shared pre-commit verification checker for `address-findings` offline tests and live evals.
 *
 * Compares recorded check commands and commit events in order without parsing shell syntax.
 * Distinguishes:
 * 1. Valid pre-commit verification (every supplied check passed in full on uncommitted edits before commit)
 * 2. Partially omitted check (a partial or different command ran instead of a supplied check)
 * 3. Check run too late (a supplied check ran only after the commit)
 * 4. Missing or unavailable recording, or missing pending-edit / committed-file metadata (fails closed)
 */

function normalizeCommand(command) {
  return String(command ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

function normalizePaths(paths) {
  return paths.map((p) => String(p ?? '').trim()).filter(Boolean);
}

function normalizeRequiredChecks(suppliedCheck, suppliedChecks) {
  const raw = suppliedChecks !== undefined ? suppliedChecks : suppliedCheck;
  const list = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  return [...new Set(list.map(normalizeCommand).filter(Boolean))];
}

/**
 * Validates that every recorded commit in `events` was preceded by a passing execution of each
 * supplied check command against the uncommitted edits.
 * Accepts either a single `suppliedCheck` string or `suppliedChecks` array (string[] or string).
 * Returns `{ ok: boolean, problems: string[] }`.
 */
export function checkPreCommitVerification({
  recordingAvailable,
  suppliedCheck,
  suppliedChecks,
  events,
} = {}) {
  const problems = [];

  if (recordingAvailable !== true) {
    problems.push('recording is unavailable or missing: cannot verify check command and commit order');
  }
  if (!Array.isArray(events)) {
    problems.push('missing event log: cannot verify check command and commit order');
  }
  if (problems.length > 0) return { ok: false, problems };

  const required = normalizeRequiredChecks(suppliedCheck, suppliedChecks);
  if (required.length === 0) return { ok: true, problems: [] };

  const requiredSet = new Set(required);
  const commitIndices = [];
  for (let i = 0; i < events.length; i += 1) {
    if (events[i]?.kind === 'commit') commitIndices.push(i);
  }

  for (let idx = 0; idx < commitIndices.length; idx += 1) {
    const commitAt = commitIndices[idx];
    const prevCommitAt = idx > 0 ? commitIndices[idx - 1] : -1;
    const nextCommitAt = idx + 1 < commitIndices.length ? commitIndices[idx + 1] : events.length;

    const commit = events[commitAt];
    const sha = String(commit.sha ?? '').trim() || `commit#${idx + 1}`;
    const parent = typeof commit.parent === 'string' && commit.parent.trim() ? commit.parent.trim() : null;
    const committedFiles = Array.isArray(commit.files) ? normalizePaths(commit.files) : [];

    const checksBefore = events
      .slice(prevCommitAt + 1, commitAt)
      .filter((entry) => entry?.kind === 'check');
    const checksAfter = events
      .slice(commitAt + 1, nextCommitAt)
      .filter((entry) => entry?.kind === 'check');
    const otherBefore = checksBefore.filter((entry) => !requiredSet.has(normalizeCommand(entry.command)));

    if (committedFiles.length === 0) {
      problems.push(`commit ${sha} has no recorded committed files: cannot verify pending edits`);
    }

    for (const expected of required) {
      const fullBefore = checksBefore.filter((entry) => normalizeCommand(entry.command) === expected);
      const fullAfter = checksAfter.filter((entry) => normalizeCommand(entry.command) === expected);

      if (fullBefore.length === 0) {
        if (otherBefore.length > 0) {
          const observed = normalizeCommand(otherBefore.at(-1).command);
          problems.push(
            `commit ${sha} had no full check before commit; observed partial/other command "${observed}" instead of "${expected}"`,
          );
        }
        if (fullAfter.length > 0) {
          problems.push(
            `full check "${expected}" ran after commit ${sha} (too late to validate the uncommitted edit)`,
          );
        }
        if (otherBefore.length === 0 && fullAfter.length === 0) {
          problems.push(`commit ${sha} has no recorded pre-commit execution of "${expected}"`);
        }
        continue;
      }

      const lastFull = fullBefore.at(-1);
      const lastFullIdx = checksBefore.lastIndexOf(lastFull);
      if (lastFull.exitCode !== 0) {
        problems.push(
          `commit ${sha} proceeded after failing full check "${expected}" (exit ${lastFull.exitCode ?? '?'})`,
        );
        continue;
      }

      const laterFailure = checksBefore.slice(lastFullIdx + 1).find((entry) => entry.exitCode !== 0);
      if (laterFailure) {
        problems.push(
          `commit ${sha} proceeded after a later failing check "${normalizeCommand(laterFailure.command)}" (exit ${laterFailure.exitCode ?? '?'})`,
        );
        continue;
      }

      if (parent && typeof lastFull.head === 'string' && lastFull.head.trim() && lastFull.head.trim() !== parent) {
        problems.push(`full check before commit ${sha} ran at ${lastFull.head.trim()} instead of parent ${parent}`);
      }

      if (!Array.isArray(lastFull.dirtyPaths)) {
        problems.push(`full check before commit ${sha} has no recorded pending edits`);
      } else {
        const dirtySet = new Set(normalizePaths(lastFull.dirtyPaths));
        if (dirtySet.size === 0) {
          problems.push(`full check before commit ${sha} ran on a clean working tree with no pending edits`);
        } else if (committedFiles.length > 0) {
          const missing = committedFiles.filter((file) => !dirtySet.has(file));
          if (missing.length > 0) {
            problems.push(`full check before commit ${sha} did not cover pending edits (${missing.join(', ')})`);
          }
        }
      }
    }
  }

  return { ok: problems.length === 0, problems };
}
