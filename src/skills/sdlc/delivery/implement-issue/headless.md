# Headless worker mode

Read this when invoked as an unattended worker on a bounded task (for example, inside an external orchestrator or cloud worker).

- Use the context and provisioned checkouts supplied by the caller.
- Perform only the assigned task: do not expand scope, invent workflow transitions, or push branches unless explicitly assigned.
- Do not prompt or wait for human input. If a tracked item fails readiness checks (missing info, incomplete spec, `needs-ui-design`, unresolved blockers) or a significant technical decision, ambiguous requirement, or missing prerequisite blocks completion, stop cleanly and report it without modifying code or the tracker. When the item is ready and a decision or missing prerequisite blocks only some requirements, finish and commit the independent ones and report the gap.
- On a rerun, continue from the commits already on the branch per [resuming.md](resuming.md). If a completed requirement changed in the spec since, stop and report it without changing code.
- **Never modify trackers or PRs unless explicitly assigned:** skip `implement-issue` Step 1's tracker move, do not comment on, label, or update tracker items, and skip Step 5's push and `open-pr` handoff. When tracker updates are explicitly assigned, use `issue-tracker` with mapped states/labels and incremental label updates.
- Commit verified implementation and any fixes locally before running `code-review` and `security-review` so `base...HEAD` covers the actual commits.
- Run the [cut pass](../open-pr/cut-pass.md) even when the diff is small. Leave it to the integrated change only when the caller says the task is part of a larger delivery.
- Return results in plain prose: what changed, tested commit SHAs and branches per repo, checks run and their outcomes, review findings, the `**Cut pass:**` line, any verification gaps, and any open decisions or blockers.
