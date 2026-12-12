# Resuming

Applies when the current branch belongs to the issue with commits ahead of `base`.

Recover approved decisions from the issue or, for offline publication, the open PR. Recheck
them per step 5 even if previously settled. Keep `approved at pickup` if an `Original before
implement-issue` comment or open PR shows the gate ran. Skip already committed ADRs. Use the
full suite to identify remaining criteria and refresh an open PR.

Continue review rounds from the highest `<run>/review-change-<n>.md` and `.commit`. If `<run>` contains
legacy `review-<n>.md`, finish on the old version or delete `<run>` and restart rounds.
