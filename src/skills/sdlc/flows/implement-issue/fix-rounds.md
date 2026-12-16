# Verification rounds

## Round measurements

Key `<run>/attempts.md` by round and reviewed heads. Record stage dispatch and return times (including
retries), axis decisions, validator dispatches, blocker origins with evidence, and closed and remaining
IDs. Link each attempted correction's rule, cause and IDs to commits or failure reports, including
cycles without review. Check counts and pins against trace, ledgers, markers and reports. Reuse pinned
outputs, retry stale work in-cycle and count each dispatch once. Record each round's
[schedule](#schedule) and worker limit. At acceptance or stop report durations (measured, estimated or
unavailable), dispatches, origins and completed cycles. Route independently.

## Schedule

Both schedules must route alike. With two fresh workers at once (**overlapped**), run `review-change`
beside `verify-behavior` with `evidence-pending: yes`, `verification=<run>/checks-<n>.md`,
`output=<run>/review-change-<n>.pre.md`, `coverage=<run>/coverage-<n>.pre.md` and any cycle `since`,
`ledger` and `round`, then reconcile after `verify-behavior`: `since` at the pinned HEAD, that `ledger`
and coverage as `preliminary-coverage`, `verification=<run>/verification-<n>.md`.
Otherwise (**serial**) review after `verify-behavior`. Only a reconciled or serial ledger routes. A
moved pin, stale report or missing evidence discards the preliminary ledger for a repeat at current pins
within the round; resume reuses it only at the current pin.

## Stale or missing checks

Run `check-change` in the verifier's checkout with `checks-report`, no evidence and fresh output. A
report `rounds.mjs ready` withholds blocks with its path; otherwise it goes to `verify-behavior`.

## Incomplete round

If fallback checks fail before review, record failure and path in `attempts.md`. With a valid handoff,
complete at that SHA and carry the last ledger and reviewed SHA forward. Otherwise leave the round
active and report the blocker. At the cap, stop before publication.

## Fix within a cycle

`address-findings` decides each unsettled choice by the nearest settled rule. Append its `F<n>: … (implementer)`
reasons to `decisions`. Before any cycle-three edit, apply [the reassessment gate](#before-cycle-three).
Reserve the next number before editing with
`node <skill-dir>/scripts/rounds.mjs begin <run> <n> <sha>` (full current HEAD SHA). Resume an active cycle.

1. When there is a prior ledger, dispatch a fresh-context subagent to run `address-findings` with
   the ledger as a file, `output=<run>/address-findings-<n>.md`, `issue`, `adrs`, `standards`, settled
   `decisions`, `history=<run>/attempts.md`, `start` from this cycle's start marker and `checks` set
   to the single-test command from `Checks:`. It returns only its result line, the commit SHAs and the
   addressed ledger path. The caller reads no diff.
   Check ownership against the last reviewed ledger:
   `node <review-change dir>/scripts/ledger.mjs check --before <prior-ledger> --after <addressed> --by implementer`.
   Record per-ID reasons and reuse valid outputs and commits on resume. The full Checks run once,
   on the cycle's final commit at hand-off.
2. For failed checks or any `fail` in `## Evidence` (criterion or mapped `Feature:`), run step 6
   with the failure report as `verification` and `output=<run>/build-<n>.md`. Handle [eval failures](#eval-failures)
   and build decisions within this cycle.
3. Repeat steps 7–8 with approved spec, pinned SHA and reports. Pass the latest E2E report and
   artifacts as `previous-evidence` when available. Re-review with `since` at the last reviewed SHA,
   `ledger=<run>/address-findings-<n>.md` and `round=<n>`, on the round's [schedule](#schedule).
   Without a prior ledger, review in full.

## Before cycle three

Before cycle three starts or resumes edits, compare outstanding blockers against both cycles' attempts,
ledgers and verification results. Match by rule and cause across moved locations, replacement IDs and
regressions of closed claims. Use the latest ledger and recorded failures when review did not run.

Record each recurring blocker's root cause, why prior fixes failed, reassessed design, chosen correction,
and regression cases in `attempts.md` before edits. Cite prior and current IDs or failed cases, owners
and cycle-two pins. Record when none recur. Preserve approved decisions and stop if no correction
can honor them. Pass the history to fix workers and the correction and cases to
build retries. Stop before editing if the evidence needed for reassessment is missing.

At the cap, report route `blockers` with IDs and reasons, failed checks or cases, attempted corrections
and repo heads. After incomplete review, label last-known verdicts and unverified corrections.

## Eval failures

A fresh-context subagent takes each eval `fail` row, report path and `build-issue` inputs, commits
the skill or grader fix, and returns one line per failure,
`<scenario>: skill defect | grader defect | flake: <what changed>`, with its commit SHAs; run
directories and reply excerpts stay in the subagent.
