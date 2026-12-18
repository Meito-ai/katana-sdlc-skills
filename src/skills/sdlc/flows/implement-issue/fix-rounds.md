# Verification rounds

## Round measurements

Before `rounds.mjs complete`, record `## Round <n>` in `<run>/attempts.md`: `Schedule`,
`Worker limit`, `Reviewed commits`, ISO-8601 `dispatch=`/`return=` times for `Verification`,
`Review`, `Validation` (`count=<n>`) and `Fixes` (count each retry once; distinguish
`skipped (<reason>)` from `unavailable (<reason>)`), `Closed IDs`, `Remaining IDs`,
`New finding origins` (`initial (<ref>)` initially; `introduced-by-fix`,
`regression-of-closed-finding` citing the closed ID, `previously-missed` or `new-evidence` later),
`Attempts`, `Recurrences`, `Duration` (`measured`/`estimated`/`unavailable (<reason>)`), `Tokens`
(or `unavailable (<reason>)`) and `Outcome`. Persist every internal fix attempt (failed uncommitted
included) under `## Attempts` (`### Cycle <n> · Attempt <1..3> · <Class>` with `IDs`, `Owners`,
`Approach`, `Result`, `Check`, `Commit`, `Evidence`) as workers return.

`rounds.mjs complete` reconciles pins, reports, ledger and coverage and withholds `round-<n>.complete`
naming discrepancies; restore evidence before retrying. Round 0 and failures before review complete
cleanly; justified `unavailable (<reason>)` never blocks publication. At acceptance or stop, report
durations, dispatches, origins, attempts, recurrences, tokens, cycles and outcome.

## Schedule

With two fresh workers at once (**overlapped**), run `review-change` beside
`verify-behavior` with `evidence-pending: yes`, `verification=<run>/checks-<n>.md`,
`output=<run>/review-change-<n>.pre.md`, `coverage=<run>/coverage-<n>.pre.md` and cycle `since`,
`ledger`, `round`; reconcile after `verify-behavior`: `since` at pinned HEAD, that `ledger` and
coverage as `preliminary-coverage`, `verification=<run>/verification-<n>.md`. Otherwise (**serial**)
review after `verify-behavior`. Only a reconciled or serial ledger routes. A moved pin, stale report or
missing evidence discards the preliminary ledger; resume reuses it only at current pin.

## Stale or missing checks

Run `check-change` in verifier checkout with `checks-report`, no evidence and fresh output. A report
`rounds.mjs ready` withholds blocks with its path; else pass to `verify-behavior`.

## Incomplete round

When checks fail before review, record `Review: skipped (<reason>)`, `Validation: skipped (<reason>)`
and failure evidence in `attempts.md`, then complete without `--ledger` if valid; else keep round
active and report blocker. At cap, stop before publication.

## Fix within a cycle

`address-findings` decides each unsettled choice by nearest settled rule; append `F<n>: … (implementer)` to
`decisions`. Before cycle 2 or 3 edits (resume included), apply [the reassessment gate](#reassessment-and-stop).
Reserve next number before editing: `node <skill-dir>/scripts/rounds.mjs begin <run> <n> <sha>` (full HEAD SHA).
Resume active cycle.

1. With a prior ledger, dispatch a fresh-context subagent to run `address-findings` with the ledger as a
   file, `output=<run>/address-findings-<n>.md`, `issue`, `adrs`, `standards`, settled `decisions`,
   `history=<run>/attempts.md`, `cycle=<n>`, `state-rules`, `state-rules-output=<run>/state-rules-<n>.md`, `start` (cycle start marker) and `checks` set to the
   single-test command from `Checks:`. It returns only its result line, the commit SHAs and the
   addressed ledger path (plus attempt records and any `scope-conflict`); caller reads no diff.
   Persist all returned attempts (failed included) in `attempts.md`, check ownership via
   `node <review-change dir>/scripts/ledger.mjs check --before <prior-ledger> --after <addressed> --by implementer`,
   and stop terminally on `scope-conflict`. Reuse valid outputs/commits on resume. The full Checks
   run once, on the cycle's final commit at hand-off.
2. For failed checks or `fail` in `## Evidence` (criterion or `Feature:`), rerun step 6 with that report as
   `verification` and `output=<run>/build-<n>.md`. Handle [eval failures](#eval-failures) and build decisions in-cycle.
3. Repeat steps 7–8 with approved spec, pinned SHA and reports (`previous-evidence` = latest E2E report/artifacts).
   Re-review with `since` (last reviewed SHA), `ledger=<run>/address-findings-<n>.md` and `round=<n>` on the
   round's [schedule](#schedule); without a prior ledger, review in full.

## Reassessment and stop

Before cycle 2 or 3 edits (resume included), match blockers and failed cases against prior open and
closed findings, attempts and failures by shared rule or cause across ID, location and repo changes
(without a new review, use last ledger and failures). Validate via
`node <skill-dir>/scripts/rounds.mjs reassess <run> <n> <pins...> --verification <report> --ledger <ledger>`
(omit `--ledger` without review): reuse valid assessments at matching pins; stop before edits on
missing evidence.

Record `## Reassessment cycle <n>` in `attempts.md` (`Pins`, `Status`: `recurrence` | `no-recurrence` |
`scope-conflict`, `Checked`). For each recurrence (`### Recurrence · <Class>`), record `Prior`,
`Current`, `Owners`, `Pins`, `Root cause`, `Why prior fix failed`, `Alternatives`,
`Selected correction`, `Design` (`retained` | `revised`), `Design retention:` (unless `Design: revised`),
`Regression cases`, and `Materially different:` (after prior exhaustion). With none, record
`Status: no-recurrence` and `Result: none recur`. If no viable fix fits approved scope, record
`Status: scope-conflict` and stop terminally. Pass history to fix workers and correction/cases to
build retries.

At cap or `scope-conflict`, stop before publication and report blockers, failed checks/cases,
attempts, measurements and repo heads (marking last-known verdicts after incomplete review).

## Eval failures

A fresh-context subagent takes each eval `fail` row, report path and `build-issue` inputs, commits
the skill or grader fix, and returns one line per failure,
`<scenario>: skill defect | grader defect | flake: <what changed>`, with its commit SHAs; run
directories and reply excerpts stay in the subagent.
