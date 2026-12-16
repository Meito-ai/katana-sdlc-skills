# Verification rounds

The caller owns dispatch, decisions and the round budget. The implementer changes and commits code.
The verifier reviews a pinned commit and produces evidence and a ledger. Never supply implementer
reasoning or use the implementer as the verifier.

## Stale or missing checks

In the verifier's checkout, call combined `verify-change` with the supplied report as
`checks-report`, no evidence, and a fresh output path. Reuse matching rows including failures.
Return any failed checks, changes left by tooling or incomplete configured mutation run to the
caller as blocking, with the actual report path. Otherwise use this repaired report for E2E.

## Incomplete round

If fallback checks failed before review, complete the round at that SHA with the failure and
actual report path recorded in `<run>/attempts.md`. Use the most recent available ledger and reviewed
SHA for the next handoff. If the implementer cannot produce a valid handoff, keep the round active
and report the blocker. In the last cycle, include the cap report from step 8 and stop before publication.

## Fix within a cycle

No decision goes back to a person here: `address-findings` decides each unsettled choice by the nearest
settled rule. Append each `F<n>: … (implementer)` line its reasons record to `decisions`. Reserve the next number before editing with
`node <skill-dir>/scripts/rounds.mjs begin <run> <n> <sha>` (use the full current HEAD SHA). If a cycle
is active, resume it in place.

1. When there is a prior ledger, dispatch a fresh-context subagent to run `address-findings` with
   the ledger as a file, `output=<run>/address-findings-<n>.md`, `issue`, `adrs`, `standards`, settled
   `decisions` and `checks` set to the single-test command from `Checks:`. It returns only its result
   line, the commit SHAs and the addressed ledger path; the caller reads no diff. Check ownership
   (latest reviewed ledger as `--before`):
   `node <review-change dir>/scripts/ledger.mjs check --before <prior-ledger> --after <addressed> --by implementer`.
   The full Checks run once, on the cycle's final commit at hand-off.
2. For failed scripted checks or any `fail` row in `## Evidence` (criterion or mapped `Feature:`
   regression), run step 6 with `verification` pointing to the report that recorded the failure
   (scripted report when verification stopped before E2E); an eval scenario's failure goes through
   [eval failures](#eval-failures). Write `output=<run>/build-<n>.md` within
   this same cycle. Decide a new build decision as in step 6. Without a previous review
   ledger, the verifier runs full review on this first reviewable commit.
3. Repeat steps 7–8 within this cycle. Bind
   `previous-evidence` to the most recent E2E report if one exists, and transfer the artifacts it
   names. When a prior review exists, pass `since` as its reviewed SHA and
   `ledger=<run>/address-findings-<n>.md`. The last reviewed commit may be older than the last
   attempt. Transfer the approved spec and reports with the SHA.

## Eval failures

A fresh-context subagent takes an eval scenario's `fail` row, the report path and `build-issue`'s
inputs, commits the fix to the skill or the grader, and returns one line per failure,
`<scenario>: skill defect | grader defect | flake: <what changed>`, with its commit SHAs; run
directories and reply excerpts stay in the subagent.
