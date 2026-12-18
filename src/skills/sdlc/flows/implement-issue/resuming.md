# Resuming

Applies when the current branch belongs to the issue and has commits ahead of `base`.

Recover approved decisions from the issue or open PR; recheck per step 5. Restore `(implementer)` decisions from `Decided:` trailers and the latest ledger's reasons, plus any significant decisions or formal models (`Significant-Decision:`, `Formal-Model:` in `git log <base>..HEAD` and build/attempt reports); verify evidence against current commits and approved constraints, rerunning missing or stale checks before claiming verification, keeping existing records and ordinary PR evidence intact. Keep `approved at pickup` if the original-body comment or open PR shows the gate ran. Use existing commits and skip recorded ADRs.

Check [round status](SKILL.md#8-verify-independently) before retrying a build, fix or verification.
Continue active rounds, verifying committed progress since `start`, rerunning only unfinished or
stale work, and keeping consumed per-class attempts in `<run>/attempts.md` intact (uncommitted
failures included). Before cycle 2 or 3 edits, validate and reuse the saved
[reassessment](fix-rounds.md#reassessment-and-stop) at matching pins via `rounds.mjs reassess`.
Reconcile pending tracker writes in `<run>/execution.json` via `execution.mjs`; never run `capture`
on resume or infer a missing pickup state. Restore missing or inconsistent round records before
retrying `rounds.mjs complete`. When the last round is complete, route from its reports; if HEAD
moved, verify in the next cycle. Stop and report when budget is exhausted, unavailable or on
`scope-conflict`: deleting old state never gains cycles.
