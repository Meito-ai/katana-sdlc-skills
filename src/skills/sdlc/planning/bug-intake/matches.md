# Matches

Applies in step 3:

- **Duplicate** (open issue tracking the same bug by domain concept): the original was only discovered, so
  it stays read-only until the user agrees.
  1. Show both links and ask once to **Comment** the report text on the original and, for a tracker item,
     **Close as duplicate** against it (free text has nothing to close).
  2. On yes, write exactly that. Otherwise, or with nobody to ask, write nothing.
  3. Stop and report links to the original and the report, and whether it was closed (refining the original requires running
     `bug-intake` on its id).
- **`## Already works` match**: keep in area notes and continue to reproduction — `confirmed`
  overrides the match; `failed` cites it in the inquiry.
