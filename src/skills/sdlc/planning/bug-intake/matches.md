# Matches

Applies in step 3 without asking the user:

- **Duplicate** (open issue tracking the same bug by domain concept):
  1. **Comment** on the original with the report text.
  2. For a tracker item, **Close as duplicate** against the original (free text has nothing to close).
  3. Stop and report links to the original and closed report (refining the original requires running
     `bug-intake` on its id).
- **`## Already works` match**: keep in area notes and continue to reproduction — `confirmed`
  overrides the match; `failed` cites it in the inquiry.
