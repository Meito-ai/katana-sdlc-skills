# Evidence

Read in step 4 of `SKILL.md` when an `evidence` directory was passed.

Go through the criteria. A criterion is **user-visible** when a person using the running app can see
it hold or fail: a page, a message, a flow, an output a person reads. A criterion about internals, a
build, a log line or a data shape is not, and needs no evidence; list it as `not user-visible`.

For each user-visible criterion, collect one piece of e2e evidence: drive the running app through the
criterion and save what shows it, such as a screenshot or the output of the run, as
`<evidence>/<criterion id>.<ext>`, creating the directory when it is missing. The report lists each
file's path as written, so a file in the directory that the report does not list is not from this run.

- **With a tool:** when the harness has a browser tool or a computer-use tool, use it. It is the way to
  see the app as a person does.
- **Without one:** run the `E2E:` command and save its output as the evidence. When it covers several
  criteria, the same output is the evidence for each, and the report says which part shows which.

A criterion gets **no evidence** when the app cannot be started, the tool cannot reach what the
criterion describes, there is no tool and no `E2E:` line, or the command's output does not show the
criterion. Record it as a **gap**, with the reason. Evidence is only what the run observed, and every
user-visible criterion is in the report, with evidence or a gap.

Missing evidence does not change the result. The run still ends `done`, gaps and all.

Done when every criterion is `evidence`, `gap` or `not user-visible`.
