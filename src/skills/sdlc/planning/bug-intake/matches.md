# Matches

Applies to matches in step 3, handed over or found there, and in step 7's fresh **Search**:

- **Duplicate** (open issue tracking the same bug by domain concept): the original was only discovered, so
  it stays read-only until the user agrees.
  1. Show both links and ask once to **Comment** the report text on the original and, for a tracker item,
     **Close as duplicate** against it (free text has nothing to close).
  2. On yes, write exactly that; on no, write nothing. If the user says it is a different bug, record that and
     carry on with the flow instead of stopping.
  3. **Unattended** (for example, an error monitor filed the issue and triggered the run): never write to
     the original or close anything. On the reported item only, post triage notes (**Comment**) and add
     `needs-info` so nothing builds it, moving per [moves.md](moves.md). Skip this when its notes already
     name that original. For free text, only report.
     ```markdown
     ## Triage notes
     **Possible duplicate:** <original id and title>, because <evidence>.
     **Next steps:** close this issue as a duplicate, or reply `"not a duplicate"` and rerun `/bug-intake <id>`.
     ```
  4. Stop and report both links and what was written (refining the original requires running `bug-intake`
     on its id).
- **`## Already works` match**: keep in area notes and continue to reproduction — `confirmed`
  overrides the match; `failed` cites it in the inquiry.
