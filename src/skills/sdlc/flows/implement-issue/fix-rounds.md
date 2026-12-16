# Verification rounds

The caller owns dispatch, decisions and budget. An independent verifier reviews the pinned commit
without implementer reasoning and produces evidence and a ledger.

## Round measurements

In `<run>/attempts.md`, key each entry by round and reviewed SHA or repo heads. Capture build, verification, review and validation start and finish on dispatch and return, including failures and retries; label durations measured, estimated or unavailable. Record axis decisions, validator dispatches,
blocker IDs and origins with supporting revision, observation or prior ID, and closed and remaining IDs.
Compare IDs and counts with ledger and trace, and revisions with markers and reports; flag inconsistencies.
Count cycles to acceptance or stop from completed markers. Measurements never override routing.

On resume, update that entry; count each dispatch including retries once. Reuse reports at their pins,
retry stale work at current pins within the active cycle, and never recount completed settlement. Mark
missing older measurements unavailable, not zero; retain reports and budget. At acceptance or stop report
durations, dispatches, blockers by origin and cycles, distinguishing missing and estimated values.

## Stale or missing checks

Call combined `verify-change` in the verifier's checkout with the report as
`checks-report`, no evidence, and a fresh output path. Reuse matching rows including failures.
Return failed checks, tooling changes or incomplete mutation runs as blocking, with the report path.
Otherwise use the repaired report for E2E.

## Incomplete round

If fallback checks fail before review, complete the round at that SHA, recording failure and report
path in `<run>/attempts.md`. Hand off the latest ledger and reviewed SHA. Without a valid handoff,
keep the round active and report the blocker. At the cap, stop before publication.

## Fix within a cycle

`address-findings` decides each unsettled choice by the nearest settled rule. Append its `F<n>: … (implementer)`
reasons to `decisions`. Reserve the next number before editing with
`node <skill-dir>/scripts/rounds.mjs begin <run> <n> <sha>` (full current HEAD SHA). Resume an active cycle.

1. When there is a prior ledger, dispatch a fresh-context subagent to run `address-findings` with
   the ledger as a file, `output=<run>/address-findings-<n>.md`, `issue`, `adrs`, `standards`, settled
   `decisions` and `checks` set to the single-test command from `Checks:`. It returns only its result
   line, the commit SHAs and the addressed ledger path; the caller reads no diff. Check ownership
   (latest reviewed ledger as `--before`):
   `node <review-change dir>/scripts/ledger.mjs check --before <prior-ledger> --after <addressed> --by implementer`.
   The full Checks run once, on the cycle's final commit at hand-off.
2. For failed checks or any `fail` in `## Evidence` (criterion or mapped `Feature:`), run step 6
   with `verification` pointing to the failure report; an eval scenario's failure goes through
   [eval failures](#eval-failures). Write `output=<run>/build-<n>.md` within
   this same cycle. Decide a new build decision as in step 6. Without a previous review
   ledger, the verifier runs full review on this first reviewable commit.
3. Repeat steps 7–8 within this cycle. Bind
   `previous-evidence` to the most recent E2E report if one exists, and transfer the artifacts it
   names. When a prior review exists, pass `since` as its reviewed SHA and
   `ledger=<run>/address-findings-<n>.md` and `round=<n>`. The last reviewed commit may be older than the last
   attempt. Transfer the approved spec and reports with the SHA.

## Eval failures

A fresh-context subagent takes each eval `fail` row, report path and `build-issue` inputs, commits
the skill or grader fix, and returns one line per failure,
`<scenario>: skill defect | grader defect | flake: <what changed>`, with its commit SHAs; run
directories and reply excerpts stay in the subagent.
