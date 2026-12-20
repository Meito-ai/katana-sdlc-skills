# Headless worker mode

Read this when invoked as an unattended worker on a bounded task (for example, inside an external orchestrator or cloud worker).

- Use the context and provisioned checkouts supplied by the caller.
- Perform only the assigned task: do not expand scope, invent workflow transitions, or push branches unless explicitly assigned.
- Do not prompt or wait for human input. If a significant technical decision, ambiguous requirement, or missing prerequisite blocks completion, stop cleanly and report it.
- **Never modify trackers or PRs unless explicitly assigned:** skip `implement-issue` Step 1's tracker move, do not comment on or update tracker items, and skip Step 5's push and `open-pr` handoff.
- Commit verified implementation and any fixes locally before running `code-review` and `security-review` so `base...HEAD` covers the actual commits.
- Return results in plain prose: what changed, tested commit SHAs and branches per repo, checks run and their outcomes, review findings, any verification gaps, and any open decisions or blockers.
