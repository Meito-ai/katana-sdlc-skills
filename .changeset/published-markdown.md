---
"katana-sdlc-skills": patch
---

`check-ready`, `triage-design` and the skills that read `decisions` now give the same result on a copy a tracker stored as on the original, and stop on a `decisions` file they cannot read.

- `check-ready`, `triage-design`: a placeholder counts with or without backslash escapes, so `\[add bound\]` (how a tracker may store `[add bound]`) ends `check-ready` as `blocked: placeholder in criteria`.
- `draft-prd`, `draft-issue`, `draft-slices`, `draft-design`, `reproduce-bug`, `build-issue`, `outcome-framing`: `decisions` is read as published Markdown. One wrapping code fence is removed and a backslash before a punctuation mark is ignored.
- The same skills end `blocked: decisions is malformed` when a non-blank line of `decisions` is not `<question> -> <answer> (<who answered>)`. Before, they read such a line as best they could. A file written as `<question> -> <answer> (<who answered>)` lines, one per line, is unaffected.
