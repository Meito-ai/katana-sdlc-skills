# Verification rounds

## Round measurements

Key `<run>/attempts.md` by round and reviewed heads. Record stage dispatch/return times (including retries),
axis decisions, validator dispatches, blocker origins with evidence, and closed/remaining IDs. Link each
correction's rule, cause and IDs to commits or failure reports, including cycles without review. Check
counts/pins against trace, ledgers, markers and reports; reuse pinned outputs, retry stale work in-cycle,
count each dispatch once. Record each round's [schedule](#schedule) and worker limit. At acceptance or
stop, report durations (measured, estimated or unavailable), dispatches, origins and completed cycles.
Route independently.

## Schedule

Both schedules route alike. With two fresh workers at once (**overlapped**), run `review-change` beside
`verify-behavior` with `evidence-pending: yes`, `verification=<run>/checks-<n>.md`,
`output=<run>/review-change-<n>.pre.md`, `coverage=<run>/coverage-<n>.pre.md` and any cycle `since`,
`ledger` and `round`; reconcile after `verify-behavior`: `since` at pinned HEAD, that `ledger` and
coverage as `preliminary-coverage`, `verification=<run>/verification-<n>.md`. Otherwise (**serial**)
review after `verify-behavior`. Only a reconciled or serial ledger routes. A moved pin, stale report or
missing evidence discards the preliminary ledger for a repeat at current pins; resume reuses it only at
the current pin.

## Stale or missing checks

Run `check-change` in the verifier's checkout with `checks-report`, no evidence and fresh output. A
report `rounds.mjs ready` withholds blocks with its path; otherwise pass to `verify-behavior`.

## Incomplete round

If fallback checks fail before review, record failure/path in `attempts.md`. With a valid handoff,
complete at that SHA carrying last ledger and reviewed SHA forward; else leave round active and report
blocker. At cap, stop before publication.

## Fix within a cycle

`address-findings` decides each unsettled choice by nearest settled rule; append `F<n>: … (implementer)` to
`decisions`. Before cycle-three edits, apply [the reassessment gate](#before-cycle-three). Reserve next
number before editing: `node <skill-dir>/scripts/rounds.mjs begin <run> <n> <sha>` (full HEAD SHA).
Resume active cycle.

1. With a prior ledger, dispatch a fresh-context subagent to run `address-findings` with the ledger as a
   file, `output=<run>/address-findings-<n>.md`, `issue`, `adrs`, `standards`, settled `decisions`,
   `history=<run>/attempts.md`, `start` (cycle start marker) and `checks` set to the single-test command
   from `Checks:`. It returns only its result line, the commit SHAs and the addressed ledger path; caller
   reads no diff. Check ownership:
   `node <review-change dir>/scripts/ledger.mjs check --before <prior-ledger> --after <addressed> --by implementer`.
   Record per-ID reasons; reuse valid outputs/commits on resume. The full Checks run once, on the cycle's
   final commit at hand-off.
2. For failed checks or `fail` in `## Evidence` (criterion or `Feature:`), rerun step 6 with that report as
   `verification` and `output=<run>/build-<n>.md`. Handle [eval failures](#eval-failures) and build decisions in-cycle.
3. Repeat steps 7–8 with approved spec, pinned SHA and reports, passing latest E2E report/artifacts as
   `previous-evidence`. Re-review with `since` (last reviewed SHA), `ledger=<run>/address-findings-<n>.md`
   and `round=<n>` on the round's [schedule](#schedule); without a prior ledger, review in full.

## Before cycle three

Before cycle three starts or resumes edits, compare blockers against both cycles' attempts, ledgers and
verification results. Match by rule and cause across moved locations, replacement IDs and regressions.
Use latest ledger and recorded failures when review did not run.

Record each recurring blocker's root cause, why prior fixes failed, reassessed design, chosen correction,
and regression cases in `attempts.md` before edits, citing prior/current IDs, failed cases, owners and
cycle-two pins (or note none recur). Preserve approved decisions; stop if no correction honors them or
reassessment evidence is missing. Pass history to fix workers and correction/cases to build retries.

At cap, report route `blockers` (IDs, reasons), failed checks/cases, attempted corrections and repo heads.
After incomplete review, label last-known verdicts and unverified corrections.

## Eval failures

A fresh-context subagent takes each eval `fail` row, report path and `build-issue` inputs, commits
the skill or grader fix, and returns one line per failure,
`<scenario>: skill defect | grader defect | flake: <what changed>`, with its commit SHAs; run
directories and reply excerpts stay in the subagent.
