# Edits at the preview

Applies when the user chooses _edit_ in step 8. Record the edit and rerun the owning step:

- **Framing / `outcome-framing` question** -> step 6.
- **Scope, requirement, or seam** -> recheck technical design and any approved UX design in step 4
  (reusing settled answers; a material change invalidates earlier UX approval and requires fresh
  critique and PD approval or deferring with `needs-ui-design`), then step 5.
- **UX revision** -> reopen the affected UX choice under a new `Q` number marked `(supersedes Q<n>)`,
  revise and re-critique in `ux-design`, and obtain fresh PD approval (or defer with
  `needs-ui-design`) before step 5.
- **Technical choice** -> reopen the affected choice under a new `Q` number marked
  `(supersedes Q<n>)`, redraft in `tech-design` as the next revision, and ask design approval again
  before step 5.
- **WSJF input** (when `wsjf` is installed) -> step 7 with the user's overrides.
- **Target** -> fetch new target **Labels** and rerun step 5.

Refresh the findings the edit put out of date ([restate.md](restate.md#findings-handed-over)). Show changes
and ask `Approve publication?` again: a material edit voids the earlier yes.
