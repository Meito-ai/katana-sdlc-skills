---
"katana-sdlc-skills": patch
---

Clarify output and formatting contracts across six atomic skills discovered during dual-model behavioral evaluation:

- `triage-request`: keep header fields (`Route:`, `Goal:`, `Next:`, `Kind:`, `Duplicate of:`) to exact tokens on their own lines, with rationale under `## Evidence`.
- `triage-tech-design`: prefix `significant-decisions` entries with a significance rubric line rather than an artifact-lifecycle row name, and name concrete prior-art symbols, routes, or files in `routine-choices`.
- `draft-design`: write bare `none` under `## Coupling` when no cross-module integration applies, cover all four comparison axes explicitly in `## Alternatives`, and keep `## Open choices` options pipe-separated.
- `build-issue`: repeat one declared option verbatim in `Recommendation: <option> - <why>` in the contiguous 3-line `decision needed` block.
- `reproduce-bug`: start both the report and inline reply with `Reproduction: <outcome>` on line 1 even when `output` is passed.
- `verify-change`: write literal evidence artifact paths (never abbreviated with `...`) and exact `<feature-id>/<case-id>` identifiers in `## Evidence`.
