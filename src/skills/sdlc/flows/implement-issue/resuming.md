# Resuming

Applies when the current branch belongs to the issue and has commits ahead of `base`.

Recover approved decisions from issue, PRD or PR first. Restore `(implementer)` decisions from `Decided:` trailers and the latest ledger's reasons, plus significant decisions or formal models (`Significant-Decision:`, `Formal-Model:` in `git log <base>..HEAD` and reports); verify evidence against current commits and constraints, rerunning missing or stale checks first, keeping records intact. Keep `approved at pickup` if the original-body comment or open PR shows the gate ran; use existing commits and skip recorded ADRs. With pickup design settled, skip step 5's approval gate for resumed in-scope choices (resolve autonomously); escalate only a [scope change](design-gate.md#scope-change) or contradiction.

Check [round status](SKILL.md#8-verify-independently) before retrying a build, fix or verification.
Continue active rounds, verifying committed progress since `start`, rerunning only unfinished or
stale work (`state-rules` included), and keeping consumed per-class attempts in `<run>/attempts.md` intact (uncommitted
failures included). Before cycle 2 or 3 edits, validate and reuse the saved
[reassessment](fix-rounds.md#reassessment-and-stop) at matching pins via `rounds.mjs reassess`.
Reconcile pending tracker writes in `<run>/execution.json` via `execution.mjs`; never run `capture`
on resume or infer a missing pickup state. Restore missing or inconsistent round records before
retrying `rounds.mjs complete`. When the last round is complete, route from its reports; if HEAD
moved, verify in the next cycle. Stop and report when budget is exhausted, unavailable or on
`scope-conflict`: deleting old state never gains cycles.
