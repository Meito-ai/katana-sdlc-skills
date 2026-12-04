# An epic as the input

Read this when the input is an epic, or `check-ready` reports `ready: epic-as-issue`.

- **An epic with children**: list its **frontier** (**Frontier**), the open children with no open
  blocker, highest WSJF first, and continue with the one the user picks as the issue.
- **An epic with no children**: fetch it and its PRD (**Epic PRD**), and write them to the pickup
  folder as step 1 says. `check-ready` decides whether one session can build it.

On `ready: epic-as-issue`, tell the user the report's reason why one fresh session can finish it, and
build the epic as the issue: its PRD's requirements are the criteria and its seams the testing seams,
step 6 runs `draft-design` with `level` set to `epic`, the design gate writes into the PRD, and the PR
closes the epic. The card's success measures are judged after release.
