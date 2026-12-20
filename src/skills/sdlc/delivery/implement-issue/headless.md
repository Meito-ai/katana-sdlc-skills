# Headless worker mode

Read this when invoked as an unattended worker on a bounded task (for example, inside an external orchestrator or cloud worker).

- Use the context and provisioned checkouts supplied by the caller.
- Perform only the assigned task: do not expand scope, invent workflow transitions, or open PRs unless explicitly assigned.
- Do not prompt or wait for human input. If a significant technical decision, ambiguous requirement, or missing prerequisite blocks completion, stop cleanly and report it.
- Touch the issue tracker or pull requests only when explicitly assigned by the task.
- Return results in plain prose: what changed, tested commit SHAs and branches per repo, checks run and their outcomes, any verification gaps, and any open decisions or blockers.
