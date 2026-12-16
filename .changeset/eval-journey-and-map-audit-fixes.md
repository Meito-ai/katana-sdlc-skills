---
"katana-sdlc-skills": patch
---

- `draft-spec` adds a placeholder only for an unsettled entry path into a situation a criterion already covers. A failure case no input raises, such as an empty result or an unrecognised value, becomes a recommendation in `Report:` instead of a placeholder criterion, so a fully decided issue no longer drafts as unready. An issue's `## WSJF` heading stays empty for the caller to score, never `[add WSJF]`.
- `check-ready` keeps its spec review reasons inside the `Spec review:` parentheses and ends with the result line.
- `maintain-verification-map` runs `verify-change` in full for the live pass and the recheck: its plan, every case, then `confirm`. A case that fails on the pack's steps is driven again with the current source's steps, and passing only then makes it drift rather than a suspected regression. The report keeps the template's lines, including the filtered `Scope:` line and `path:line` source references.
