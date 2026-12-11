# Formal model

Read in step 5 of [SKILL.md](SKILL.md), only with a model answer of `yes`.

Model the part of the design whose invariants tests can't cover well (concurrency, distributed state, a
protocol, a state machine), check the model, and write `<model>/report.md` in plain words a reviewer
reads without knowing the modelling language. The tool is `tool`, else TLA+.

## 1. Checker

Confirm the tool's checker is installed on this machine (for TLA+, TLC or Apalache). If absent, remove
any files written into `<model>` and end `blocked: no checker for <tool>`, naming the install command.

## 2. Draft and check

Write the specification and checker configuration inside `<model>/` and nowhere else, so checker output
stays inside `<model>/` too (leaving any pre-existing unrelated files in `<model>/` intact):

- Model only the state, actions and invariants needed. Tie each variable to the code field or table it
  stands for, and each action to the function or handler that performs it.
- Run the checker with the smallest bounds that exercise every action more than once (two processes,
  three messages, …). A pass holds within those bounds; a failure gives a trace.

Write `<model>/report.md` with:

- **Invariants**: one plain sentence each naming the harm prevented ("No two workers hold the same job,
  so no job is charged twice"), tied to the model and the code.
- **Result**: `pass`, or `counterexample`.
- **Counterexample** (when any): the trace as a short sequence of steps in the code's words ("Worker A
  claims job 7; the lease expires; worker B claims job 7; A commits"), rather than a raw state dump.
- **Scope**: the bounds and assumptions, and what it leaves out. A pass covers the model, not the system.
- **Criteria**: one EARS acceptance criterion per invariant, for a property test at the item's seam.

## 3. Apply result to the draft

- **Pass**: add the report's criteria to the draft's `## New criteria` and summarize the invariants,
  result, scope and added criteria in `## Formal model`.
- **Counterexample**: revise the design draft so the sequence can no longer happen, update the model and
  re-check once, updating `<model>/report.md`. If a counterexample remains after one revision, record it
  under `## Open choices` with the revision tried so the gate sees every failing model.
