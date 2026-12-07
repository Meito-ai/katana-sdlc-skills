# Edits at the preview

Read this when the user answers step 8's preview with _edit_.

An edit goes back to the step that owns it, without a round of its own: append it to the decisions file,
and run that step's skill again.

- **The framing** goes to `outcome-framing`. An answer to its question is appended to the decisions
  file like any edit, and `outcome-framing` runs again; a second `decision needed` is put in the next
  preview.
- **A requirement, a seam, or an answer to the drafting skill's question** goes to step 5.
- **A WSJF input** goes to `wsjf` through its `overrides` input, `<run>/overrides.json`.
- **Another target** lists that target's labels, and runs the drafting skill again with them.

Then show what changed, and ask again: _publish / edit_.
