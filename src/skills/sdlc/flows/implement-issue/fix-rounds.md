# Verification rounds

## Round measurements

Capturing times as stages run, before `rounds.mjs complete` record `## Round <n>` in `<run>/attempts.md`: `Schedule`,
`Worker limit`, `Reviewed commits`, ISO-8601 `dispatch=`/`return=` times for `Verification`, `Review`,
`Validation` (`count=<n>`) and `Fixes` (count each retry once; `skipped (<reason>)` or
`unavailable (<reason>)`), `Closed IDs`, `Remaining IDs`, `New finding origins` (`initial (<ref>)`,
later `introduced-by-fix`, `regression-of-closed-finding` citing the ID, `previously-missed` or
`new-evidence`), `Attempts`, `Recurrences`, `Duration` (`measured`/`estimated`/`unavailable (<reason>)`),
`Tokens` (or `unavailable (<reason>)`) and `Outcome`. Persist every fix
attempt (failed uncommitted included) under `## Attempts` (`### Cycle <n> · Attempt <1..3> · <Class>`
with `IDs`, `Owners`, `Approach`, `Result`, `Check`, `Commit`, `Evidence`) as workers return.

Restore evidence before retrying a withheld `complete`. A justified `unavailable (<reason>)` never blocks publication. At acceptance or stop,
report these measurements.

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
and failure evidence, then complete without `--ledger` if valid; else keep the round active and report the blocker. At cap, stop before publication.

## Boundary and decisions

Before the first build, append `## Verification boundary` to `attempts.md`: `Requirements`,
`Obligations` (criteria, required safety and regression checks), `Cases` (representative passes and
failures) and `Limits` (e.g. supplied examples, not every paraphrase). A passing sample never outweighs
a real counterexample; a new example alone widens nothing.

Before `begin` for cycle `<n>`, after any cycle 2–3 [reassessment](#reassessment-and-stop) (even to pause), append `## Decision cycle <n>` (`Pins`, `IDs`, `Obligations` as
`<ID> -> <obligation>`, `Evidence` (report and current ledger paths), `Status`), deciding every open blocker. First, blockers lacking obligation, evidence or
consequence take `Status: clarify` (`Clarify`: `<ID> -> <gap>`), never a pause or cycle: mark them `answered`
(`<address-findings dir>/scripts/address.mjs apply --only <IDs>`), re-review at HEAD, then decide again; each ID once.
Otherwise `continue` with a specific in-scope `Correction`, unasked; or `pause` with `Kind`
(`scope`/`expansion`/`no-credible-fix`), `Attempts`, `Budget`, `Recommendation` and the smallest single `Question`. Work beyond the boundary (code, tests or eval tooling), judged on the cumulative change, takes the simplest
adequate option; a new capability, broader guarantee or design departure pauses (`expansion`, cycle 0 during the first build) first.
Only the Engineer authorizes expansion or scope change.

At a pause, ask its `Question` with those fields and stop without edits, publication or retries; terminal stops win.
Record the reply as `## Resolution cycle <n>` (`By: engineer`, `Answer`, `Evidence`; `no-credible-fix`
also takes `By: implementer` with a materially different `Plan`), re-read requirements, commits and evidence, then
append a new decision. A resolution closes no finding.

## Fix within a cycle

`address-findings` decides each unsettled choice by nearest settled rule; append `F<n>: … (implementer)` to
`decisions`. After the [decision](#boundary-and-decisions), reserve the number before editing via `node <skill-dir>/scripts/rounds.mjs begin <run> <n> <sha>`, or resume the active cycle.

1. With a prior ledger, dispatch a fresh-context subagent to run `address-findings` with the ledger as a
   file, `output=<run>/address-findings-<n>.md`, `issue`, `adrs`, `standards`, settled `decisions`,
   `history=<run>/attempts.md`, `cycle=<n>`, `state-rules`, `state-rules-output=<run>/state-rules-<n>.md`, `start` (cycle start marker) and `checks` set to the
   single-test command from `Checks:`. It returns only its result line, the commit SHAs and the
   addressed ledger path (plus attempt records and any `scope-conflict`); caller reads no diff.
   `expansion` pauses after the cycle. Check ownership via
   `node <review-change dir>/scripts/ledger.mjs check --before <prior-ledger> --after <addressed> --by implementer`,
   and stop terminally on `scope-conflict`. The full Checks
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
(no `--ledger` without review): reuse valid assessments at matching pins; stop before edits on
missing evidence.

Record `## Reassessment cycle <n>` in `attempts.md` (`Pins`, `Status`: `recurrence`/`no-recurrence`/`scope-conflict`, `Checked`, `Blockers` open per round, e.g. `9 -> 12`, Nits,
checks and gaps apart). Growth or recurrence adds `Growth` and `Simpler design`; distinct new defects skip redesign. For each recurrence (`### Recurrence · <Class>`), record `Prior`,
`Current`, `Owners`, `Pins`, `Root cause`, `Why prior fix failed`, `Alternatives`,
`Selected correction`, `Design` (`retained`/`revised`), `Design retention:` (unless revised),
`Regression cases` and `Materially different:` (after exhaustion). With none, record
`Status: no-recurrence` and `Result: none recur`. If a proven conflict leaves no viable fix in approved scope, record
`Status: scope-conflict` and stop terminally; uncertainty pauses instead. Pass correction and cases to build retries.

At cap or `scope-conflict`, stop before publication and report blockers, failed checks/cases,
attempts, measurements and repo heads (marking last-known verdicts after incomplete review).

## Eval failures

A fresh-context subagent takes each eval `fail` row, report path and `build-issue` inputs, commits
the skill or grader fix, and returns one line per failure,
`<scenario>: skill defect | grader defect | flake: <what changed>`, with its commit SHAs; run
directories and reply excerpts stay in the subagent.
