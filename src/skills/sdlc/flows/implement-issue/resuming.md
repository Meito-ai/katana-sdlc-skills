# Resuming

Read this when the current branch belongs to the issue and has commits ahead of the base: the run picks
up where the last one stopped.

Run `draft-design` again against the issue as it now stands: a design approved at the gate was written
back (while no tracker tool was reachable, into the open PR), so it returns `Design: settled`; the triage
line still says `approved at pickup` when an `Original before implement-issue` comment or the open PR
shows the gate ran. Committed ADRs count as approved, the full suite shows which criteria still fail, and
an open PR is refreshed.

The run folder holds the review rounds so far: the highest `<run>/review-change-<n>.md` is the last round
and `<run>/review-change-<n>.commit` the commit it reviewed, and the next round continues from them
rather than starting the count again. A folder holding `review-<n>.md` in their place was written by an
earlier version of this skill: finish the run on that version, or remove the folder and restart the
rounds.
