# Resuming

Applies when the current branch belongs to the issue with commits ahead of `base`.

Rerun `draft-design` on the current issue (approved designs were written back or posted to the open PR, so
it returns `Design: settled`; keep `approved at pickup` if an `Original before implement-issue` comment or
open PR shows the gate ran). Committed ADRs count as approved; full test suite identifies remaining
criteria; an open PR is refreshed.

Continue review rounds from the highest `<run>/review-change-<n>.md` and `.commit`. If `<run>` contains
legacy `review-<n>.md`, finish on the old version or delete `<run>` and restart rounds.
