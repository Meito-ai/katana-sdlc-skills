# Edits at the preview

Applies when the user chooses _edit_ in step 8. Append the edit to `decisions` and rerun the owning step:

- **Framing / `outcome-framing` question** -> step 6 (any new `decision needed` goes in next preview).
- **Scope, requirement or seam** -> recheck design in step 4, reusing settled answers, then step 5.
- **Technical choice** -> reopen the affected choice under a new `Q` number marked `(supersedes Q<n>)`, redraft as the next design revision and ask its approval again before step 5.
- **WSJF input** -> step 7 with `<tmp>/overrides.json`.
- **Target** -> fetch new target **Labels** and rerun step 5.

Show changes and ask `Approve publication?` again: a material edit voids the earlier yes.
