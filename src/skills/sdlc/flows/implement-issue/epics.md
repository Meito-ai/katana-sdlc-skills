# An epic as the input

Applies when the input is an epic or `check-ready` returns `ready: epic-as-issue`.

- **With children**: list its **Frontier** (open unblocked children, highest WSJF first); proceed with the
  user's pick as the issue.
- **No children**: fetch card + **Epic PRD** into context; let `check-ready` judge single-session fit.

On `ready: epic-as-issue`, report why one session suffices and build the epic as the issue: PRD requirements
are criteria, PRD seams are testing seams, step 5 passes `level=epic`, design gate writes to the PRD, and
the PR closes the epic (card measures are evaluated post-release).
