# Calling Katana from an orchestrator

A local [flow](../README.md#two-execution-models) handles the conversation, tracker operations
and retries. To run the same building blocks unattended, install the atomic skills you need and
give those responsibilities to your runner. A **stage** below is the work between two points
where your runner may wait for a person.

## Binding inputs and outputs

Read the [atomic skill contracts](./atomic-skills.md) for each call. Supply every required
input and path explicitly. Fetch the issue, PRD, labels and any blockers from your tracker.
Keep short results inline where the receiving skill accepts text. Use paths for files,
directories and data that must survive a worker handoff.

A practical convention is to create `<run>` outside the checkout, for example
`$TMPDIR/katana/<item-key>/`. Keep separate paths for each ticket and review round.
Your runner supplies these bindings. The skills won't infer them from a directory name.

| Call | Example bindings |
| --- | --- |
| `check-ready` | Pass `item` and any `prd` or `blockers` inline. Read the report in the reply. |
| `triage-tech-design` | Pass requirements or a published `item` and any `adr-conventions`. Read the YAML report. A `routine` verdict needs no Engineer. |
| `draft-design` | For a `significant` verdict, pass the same `item` and the report as `gaps`. Route the draft (including `## Alternatives` when present) to an Engineer; save `## Coupling` alongside interfaces, omit `## Alternatives` on save, and record rejected options in proposed ADRs. |
| `build-issue` | Pass the issue as `issue`, the repo commands as `checks` and any approved `design`. Keep the build report inline. |
| `verify-change` | Set `output` to `<run>/verify-change.md`. To collect evidence, pass both `criteria` and an `evidence` directory. |
| `review-change` | Pass `base`, the verification path and the issue. Set `output` to `<run>/review-change-0.md` and save the reviewed commit. |

During specification, a `routine` verdict lets `draft-spec` draft through its `design`
directory without approval. Ask about timing only if the verdict is `significant` and timing
is open. Pass the approved draft to `draft-spec` as `design-context`. If the team defers,
pass `deferred=yes` instead. At implementation, repeat the assessment and draft immediately
when it is significant. `build-issue` decides a routine seam the issue doesn't list, records it
as a `Decided:` commit trailer and reports it under **Decided in the build**. When the `needs-tech-design` label is the only significance
(`requested`), ask a person whether to draft anyway or clear the label.

Use a fresh output path distinct from all inputs. An existing output can be overwritten.
Bring the repository's `Checks:` line into each worker for verification. Review needs a harness
that can launch sub-agents.

## Results and decisions

Read the **last line** of each reply for the result and preserve it verbatim. Parse the report
separately for the verdict that determines the next step.

- `done` or `done: <path or URL>` means the call completed. Inspect the result before advancing.
  For example, `check-ready` starts with the readiness kind, then `Bug: yes` or `Bug: no`.
  Only a bug has a `Spec review:` line. A verification report can record failing checks even
  when the call ends in `done: <path>`.
- `decision needed: <question>` sends the question and the two preceding lines, `Options:` and
  `Recommendation:`, to a person. Record the answer and call the same skill again.
- `blocked: <reason>` stops that chain. Report the reason. If you're routing an initial request,
  pass a blocked readiness line to `triage-request` as `readiness` so it can route missing specs
  or reproduction work.

Pass answers only through `decisions`, inline or as a file. Use one line per answer.

```text
Generate a formal model of this design? -> no (Sam)
```

The last answer for a question holds. A `(provisional)` answer lasts only until a person answers.
When reading published Markdown, skills unwrap one outer code fence and ignore backslashes before
punctuation. Other nonblank lines that don't match the format yield `blocked: decisions is malformed`.

## Review and PRs

Read `Outcome:` in the review ledger, even when the result is `done: <path>`.

- `accepted` lets the runner proceed to final verification and the PR.
- `revision needed` starts a fix round.
- `decision needed` sends each new flagged finding to a person. Record the choice against the
  finding ID, update the approved design and pass the answer via `decisions` to `build-issue`.
  After the build, run a fix round for the same ledger.

For each fix round, run `address-findings` on the review ledger with a fresh output path.
It marks decision findings `escalated`. Run `verify-change` for the current commit, then
`review-change` with `since` set to the previous reviewed commit and `ledger` set to the
**addressed** ledger. Save the new review ledger and commit ID together.

Escalated findings stay open, so `Outcome:` can remain `decision needed`. Check IDs against
the choices already recorded. Ask only about new decisions. If other important findings
remain, continue the fix rounds. Otherwise disclose the settled escalations and choices in the PR.
Before opening it, rerun verification with evidence unless the report already contains evidence
for `HEAD`. A round that changed no code can still replace the report with one without evidence.

The runner sets the retry limit. The local implementation flow allows three fix rounds before
asking a person whether to change approach or disclose remaining important findings in the PR.

To have your own integration post the PR, call `open-pr` with `describe-only: yes` and the
required `base`, `title`, `ledger`, `verification` and `output`. It writes the description
without pushing, contacting a code host or requiring `gh` or `glab`. An installed `visual-pr`
adds its block in file mode. If that fails, `open-pr` reports the block and leaves the plain
description at `output`. Calling `visual-pr` directly takes either an existing PR or an `output`
file, never both.

## Persistence and re-entry

Treat a worker's run directory as disposable. Keep the branch, reviewed commit IDs, stage
results and any files required by the next stage in durable storage. One arrangement is to
keep the card, PRD and approved design in the tracker, the decisions in one fenced issue
comment edited in place, the reproduction report in another comment, and the exact findings
ledger in one PR comment once the PR exists. Keep ledger versions and their commit IDs paired.

After a pause, fetch the current issue, branch and decisions again. Restart the chain, reusing
a completed step only if its inputs and commit still match. A skill asking for a decision
must run again with the answer. `build-issue` can resume from its commits. Regenerate missing
area notes, model reports and verification evidence as needed. A stale verification stamp
blocks review, and a malformed ledger must be restored before proceeding.

## Warp build stage

In a Warp factory, keep the blueprint, stage prompt, routing rules and skill references in the
factory repo. Katana supplies the skills. This example starts each build in a fresh container.

1. **Enter.** Check out the issue branch. Use Warp's integration skills to fetch the issue into
   `<run>/issue.md` and the decisions comment, when present, into `<run>/decisions.md`.
2. **Build and verify.** Bind `build-issue` as above, passing the decisions. On completion run
   `verify-change`. Feed failing checks back into `build-issue` through `verification`, within
   the stage's retry limit. Push the branch so the next worker can recover its commits.
3. **Report.** Return the last skill's result line unchanged as `result` and any options and
   recommendation as `detail`. Pass the verification report to review or regenerate it there
   on the same commit.
4. **Route.** A completed build with passing checks goes to review. On `decision needed` the
   foreman asks a person, updates the decisions comment with the answer and their handle,
   and restarts the build stage at step 1. On `blocked`, route to `end` and report the reason.
5. **Review.** Map the ledger outcomes `accepted`, `revision needed` and `decision needed` to
   `accepted`, `revision_needed` and `human_decision_needed` respectively, accounting for
   [settled escalations](#review-and-prs) before routing. Once ready, use `open-pr` in
   description-only mode and Warp's GitHub tools to open or update the PR. Publish the ledger
   as a PR comment and edit it in place on subsequent rounds.
