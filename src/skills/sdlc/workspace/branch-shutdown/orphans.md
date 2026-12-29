# ORPHANS: what is being discarded

Applies when the gate returns **ORPHANS** (commits/files exist nowhere else). Stop until resolved.

Show what would be lost, from the gate's output: `commits`, `files` (those that differ on the default
branch) and `tip`, the recovery handle.

Offer three options:

1. **Merge or open a PR** (preferred), then re-run Gate.
2. **Cherry-pick valuable commits** elsewhere, then re-run Gate.
3. **Discard deliberately**: user must name each listed file individually, or each commit when
   no file is listed (a general yes is not enough).
   Only this lets Step 3c use `git branch -D` on an ORPHANS branch.
