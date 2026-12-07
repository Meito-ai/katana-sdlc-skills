---
"katana-sdlc-skills": patch
---

A skill that reads an issue or a `decisions` file now gets the same result from the copy a tracker stored as from the original, and stops on a `decisions` file it cannot read.

- `check-ready`, `triage-design`: a placeholder counts with or without backslash escapes, so `\[add bound\]` (how Linear stores `[add bound]`) ends `check-ready` as `blocked: placeholder in criteria`.
- `draft-prd`, `draft-issue`, `draft-slices`, `draft-design`, `reproduce-bug`, `build-issue`, `outcome-framing`: `decisions` is read as published Markdown. One wrapping code fence is removed and a backslash before a punctuation mark is ignored.
- The same skills end `blocked: decisions is malformed` when a non-blank line of `decisions` is not `<question> -> <answer> (<who answered>)`. Before, they read such a line as best they could. A file written as `<question> -> <answer> (<who answered>)` lines, one per line, is unaffected.
- `outcome-framing`: the time-boxed container, Activity and carried-section rules moved to `special-cases.md`, behind a pointer. No change in what it does.
