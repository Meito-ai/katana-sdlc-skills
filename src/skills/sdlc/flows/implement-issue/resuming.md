# Resuming

Applies when the current branch belongs to the issue and has commits ahead of `base`.

Recover approved decisions from the issue or, for offline publication, the open PR. Recheck them per
step 5. Restore `(implementer)` decisions from `Decided:` trailers and the latest ledger's reasons. Keep `approved at pickup` if the issue's original-body comment or open PR shows the gate ran.
Use existing commits and skip recorded ADRs.

Use [round status](SKILL.md#8-verify-independently) before retrying a build, fix or verification. If a
round is active, continue within it. Locate existing build and address outputs, verify committed
progress since the start SHA, and rerun only unfinished phases or stale outputs. In cycle three, reuse
the saved [reassessment](fix-rounds.md#before-cycle-three) and its approved decisions before any edit.
Reconcile any pending tracker write in `<run>/execution.json` against live state via `execution.mjs`;
never run `capture` on resume or infer a missing original pickup state. When the last round
is complete, route from its reports and count. If HEAD changed after completion, verify the new
commit in the next available cycle before publishing. If the budget is exhausted or cannot be
established, stop and report; keep every marker and report: deleting old state never gains cycles.
