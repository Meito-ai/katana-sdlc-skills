# Formal model

Read in step 5 of `SKILL.md`, only with a model answer of `yes`.

Write the draft to `<model>/design.md`, and run `formal-model` with `item`
set to it, `area-notes`, `tool` when passed, `output` at `<model>/report.md` and `model` at `<model>`.
Its result routes the run:

- `done` with a passing check: its criteria join the draft's new criteria.
- `done` with a counterexample: revise the draft so that the sequence can no longer happen, rewrite
  `<model>/design.md`, and run `formal-model` again on the revision. A counterexample left after one
  revision goes into the draft as an open choice, with the revision tried, so the gate sees every model
  that fails.
- `blocked: <reason>`: end the run `blocked: formal-model: <reason>`.
