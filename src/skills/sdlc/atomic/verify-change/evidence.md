# Evidence

For each criterion decide whether a person can observe it in the running product (including a CLI's
output). Internal-only criteria get `not user-visible`; record every other criterion as follows.

1. Drive the running product with browser or computer use where the criterion applies to that
   interface and the tools can reach it. If unavailable or unsuitable, use the configured `E2E:`
   command or an equivalent scripted E2E run covering the same behavior.
2. Record `evidence` when the criterion held, or `fail` when the observed behavior failed the criterion.
   Save an artifact as `<evidence>/<criterion id>.<ext>`, and name it and the observed result in the
   report. A harness error, unstartable app, inaccessible dependency or script that never exercises the
   criterion yields a `gap`; name the exact reason. A nonzero exit only proves failure when its output
   demonstrates a mismatch. If a script covers several criteria, cite the relevant output for each.
3. On a recheck, compare the previous report's stamped commit with HEAD. Re-exercise changed or
   dependent behavior, newly required scenarios, and all prior failures or gaps. Carry forward a
   passing result only when its artifact is available and the criterion, relevant code, dependencies
   and test environment still apply. Cite the original commit and why it still applies in the current
   report. If history is missing, the diff is ambiguous, or an artifact is missing, run the scenario.
4. Check HEAD and cleanliness before writing the final result. A verification run that changed the
   checkout cannot supply an observation about the committed state.

Finish the report in this round with a row for every criterion. Escape literal pipes in cells as `\|`.
