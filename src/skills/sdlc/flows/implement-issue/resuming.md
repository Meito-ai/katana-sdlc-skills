# Resuming

Applies when the current branch belongs to the issue and has commits ahead of `base`.

Recover approved decisions from the issue or, for offline publication, the open PR. Recheck them per
step 5. Restore `(implementer)` decisions from `Decided:` trailers and the latest ledger's reasons. Keep `approved at pickup` if the issue's original-body comment or open PR shows the gate ran.
Use existing commits, skip recorded ADRs, and continue from the next unfinished phase.

Use [round status](SKILL.md#8-verify-independently) before retrying a build, fix or verification. If a
round is active, continue within it. Locate existing build and address outputs, verify committed
progress since the start SHA, and rerun only unfinished phases or stale outputs. When the last round
is complete, route from its reports and count. If HEAD changed after completion, verify the new
commit in the next available cycle before publishing. If the budget is exhausted, stop and report.

For runs predating the markers, recover consumed cycles from the numbered reviews, `.commit` files,
addressed ledgers and attempt history, including unfinished cycles. Seed the markers in order for
proven completed rounds; resume the highest used round if its final evidence is missing. If the
previous budget cannot be established, stop and report the artifacts needed to recover it. Never
delete old state to gain cycles.
