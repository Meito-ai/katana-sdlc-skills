# Resuming

Applies when the current branch belongs to the issue and has commits ahead of `base`.

Recover approved decisions from the issue or open PR; recheck per step 5. Restore `(implementer)` decisions from `Decided:` trailers and the latest ledger's reasons. Keep `approved at pickup` if the issue's original-body comment or open PR shows the gate ran. Use existing commits and skip recorded ADRs.

Check [round status](SKILL.md#8-verify-independently) before retrying a build, fix or verification.
Continue an active round, verifying committed progress since `start` and rerunning only unfinished or
stale work; keep consumed per-class attempts in `<run>/attempts.md` intact (including failed
uncommitted attempts). Before cycle 2 or 3 edits, validate and reuse the saved
[reassessment](fix-rounds.md#reassessment-and-stop) at matching pins via `rounds.mjs reassess`.
Reconcile pending tracker writes in `<run>/execution.json` via `execution.mjs`; never run `capture`
on resume or infer a missing original pickup state. Restore missing or inconsistent round records
before retrying `rounds.mjs complete`. When the last round is complete, route from its reports; if
HEAD moved after completion, verify in the next cycle. Stop and report when budget is exhausted,
unavailable or on `scope-conflict`; never delete markers or history.
