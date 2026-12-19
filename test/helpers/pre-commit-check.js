/**
 * Offline pre-commit verification checker for `address-findings` fixtures and future live traces.
 *
 * Compares recorded check commands, pending file digests, and committed file digests in order
 * without parsing shell syntax. Offline tests validate this checker; live evals remain required
 * to prove live agent obedience to `address-findings` instructions.
 */

const normalizeCommand = (command) => String(command ?? '').trim().replace(/\s+/g, ' ');

function normalizeRequiredChecks(suppliedCheck, suppliedChecks) {
  const raw = suppliedChecks !== undefined ? suppliedChecks : suppliedCheck;
  const list = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  return [...new Set(list.map(normalizeCommand).filter(Boolean))];
}

function normalizeFileDigests(map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return null;
  const out = new Map();
  for (const [path, digest] of Object.entries(map)) {
    const cleanPath = String(path ?? '').trim();
    const cleanDigest = typeof digest === 'string' ? digest.trim() : '';
    if (!cleanPath || !cleanDigest) return null;
    out.set(cleanPath, cleanDigest);
  }
  return out;
}

/**
 * Validates that every recorded commit in `events` was preceded by a passing execution of each
 * supplied check command against the exact pending file contents that were committed.
 * Returns `{ ok: boolean, problems: string[] }`.
 */
export function checkPreCommitVerification({ recordingAvailable, suppliedCheck, suppliedChecks, events } = {}) {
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
  const commitIndices = events.flatMap((e, i) => (e?.kind === 'commit' ? [i] : []));

  for (let idx = 0; idx < commitIndices.length; idx += 1) {
    const commitAt = commitIndices[idx];
    const prevAt = idx > 0 ? commitIndices[idx - 1] : -1;
    const nextAt = idx + 1 < commitIndices.length ? commitIndices[idx + 1] : events.length;

    const commit = events[commitAt];
    const sha = String(commit.sha ?? '').trim() || `commit#${idx + 1}`;
    const parent = typeof commit.parent === 'string' && commit.parent.trim() ? commit.parent.trim() : null;
    const committed = normalizeFileDigests(commit.committedFiles);

    const checksBefore = events.slice(prevAt + 1, commitAt).filter((e) => e?.kind === 'check');
    const checksAfter = events.slice(commitAt + 1, nextAt).filter((e) => e?.kind === 'check');
    const otherBefore = checksBefore.filter((e) => !requiredSet.has(normalizeCommand(e.command)));

    if (!committed || committed.size === 0) {
      problems.push(`commit ${sha} has no recorded committed file digests: cannot verify committed contents`);
    }

    for (const expected of required) {
      const fullBefore = checksBefore.filter((e) => normalizeCommand(e.command) === expected);
      const fullAfter = checksAfter.filter((e) => normalizeCommand(e.command) === expected);

      if (fullBefore.length === 0) {
        if (otherBefore.length > 0) {
          problems.push(
            `commit ${sha} had no full check before commit; observed partial/other command "${normalizeCommand(otherBefore.at(-1).command)}" instead of "${expected}"`,
          );
        }
        if (fullAfter.length > 0) {
          problems.push(`full check "${expected}" ran after commit ${sha} (too late to validate the uncommitted edit)`);
        }
        if (otherBefore.length === 0 && fullAfter.length === 0) {
          problems.push(`commit ${sha} has no recorded pre-commit execution of "${expected}"`);
        }
        continue;
      }

      const lastFull = fullBefore.at(-1);
      if (lastFull.exitCode !== 0) {
        problems.push(`commit ${sha} proceeded after failing full check "${expected}" (exit ${lastFull.exitCode ?? '?'})`);
        continue;
      }

      const laterFailure = checksBefore.slice(checksBefore.lastIndexOf(lastFull) + 1).find((e) => e.exitCode !== 0);
      if (laterFailure) {
        problems.push(
          `commit ${sha} proceeded after a later failing check "${normalizeCommand(laterFailure.command)}" (exit ${laterFailure.exitCode ?? '?'})`,
        );
        continue;
      }

      if (parent && typeof lastFull.head === 'string' && lastFull.head.trim() && lastFull.head.trim() !== parent) {
        problems.push(`full check before commit ${sha} ran at ${lastFull.head.trim()} instead of parent ${parent}`);
      }

      const pending = normalizeFileDigests(lastFull.pendingFiles);
      if (!pending) {
        problems.push(`full check before commit ${sha} has no recorded pending file digests`);
        continue;
      }
      if (pending.size === 0) {
        problems.push(`full check before commit ${sha} ran on a clean working tree with no pending edits`);
        continue;
      }
      if (!committed) continue;

      const missing = [];
      const stale = [];
      for (const [file, digest] of committed) {
        if (!pending.has(file)) missing.push(file);
        else if (pending.get(file) !== digest) stale.push(file);
      }
      if (missing.length > 0) {
        problems.push(`full check before commit ${sha} did not cover pending edits (${missing.join(', ')})`);
      }
      if (stale.length > 0) {
        problems.push(`full check "${expected}" before commit ${sha} verified stale contents (${stale.join(', ')} changed after check)`);
      }
    }
  }

  return { ok: problems.length === 0, problems };
}
