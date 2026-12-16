# Preliminary review and reconcile

Applies when `evidence-pending: yes` is passed (a **preliminary** review that runs while runtime
evidence is collected at the same pins) or when `ledger` is a preliminary ledger (its **reconcile**).
Each section overrides the matching step in `SKILL.md`, after [re-review.md](re-review.md) and
[repos.md](repos.md) when they apply.

The **pin** is the commit the final verification report is stamped with: `HEAD`, or across repos the
home checkout at the handoff's map candidate.

## Preliminary review

- **1. Preconditions.** `verification` is `check-change`'s report at the pin; across repos it may be
  the handoff itself, whose per-repo checks stand in, and the integrated stamp check is skipped.
- **3. Review.** Reviewers judge the diff and the scripted results. A claim that needs a runtime
  observation (a criterion's observed behavior, a map journey, a contract seen running) waits: record it
  in coverage as `evidence-dependent: <what it needs>` and confirm nothing on it yet.
- **6. Ledger.** Render with `--preliminary <pin>` and write the ledger to `output`, then self-check it
  with `ledger.mjs parse --input <output> --preliminary <pin>` until it parses. No caller routes or
  publishes it: `ledger.mjs parse` refuses it without the matching `--preliminary`.
- **7. Report.** Label the coverage preliminary and list every evidence-dependent item.

## Reconcile

A re-review with `since` at the pin (across repos, the same handoff), the preliminary `ledger`, its
`preliminary-coverage` and the final `verification`.

- **1. Preconditions.** Parse with `ledger.mjs parse --input <ledger> --preliminary <pin>`: a failure
  (the ledger reviewed another commit, or the pin moved) ends `blocked: malformed ledger`, so the
  caller repeats the review at the current pins.
- **2-3. Gather and review.** Review no diff. Read the final report and the evidence-dependent items of
  `preliminary-coverage`, and select every axis an observation bears on (Spec for criteria rows, the
  axis of each pending item, Correctness for a failed journey).
- **4. Validate.** Copy every preliminary entry unchanged: it was validated at this pin, so dispatch no
  validator for it. Validate each new claim independently.
- **6. Ledger.** New findings take the preliminary ledger's highest `Round` (1 when empty) and the
  origin `new-evidence`, citing the observation. Render with `--before <ledger>` and without
  `--preliminary`.
- **7. Report.** Merge `preliminary-coverage` with what the evidence settled. Report this pass's
  `Validator dispatches: <count>` and `Preliminary validator dispatches: <count>` as
  `preliminary-coverage` reports it, each on its own [coverage report](contracts.md#coverage-report) line.
