---
"katana-sdlc-skills": patch
---

- `triage-request`: header lines (`Route:`, `Goal:`, `Next:`, `Kind:`, `Duplicate of:`) now carry only the exact value token, keeping rationale under `## Evidence`.
- `triage-tech-design`: `significant-decisions` entries always prefix a significance rubric line rather than an artifact-lifecycle row name, and `routine-choices` entries name the concrete prior-art symbol, route, or file.
- `draft-design`: `## Coupling` writes bare `none` when no cross-module integration applies, `## Alternatives` explicitly compares all four axes, and `## Open choices` keeps options pipe-separated.
- `build-issue`: `decision needed` blocks repeat one declared option verbatim in `Recommendation: <option> - <why>`.
- `reproduce-bug`: both the report file and inline reply begin with `Reproduction: <outcome>` on line 1 even when `output` is passed.
- `verify-change`: `## Evidence` rows record literal artifact paths and exact `<feature-id>/<case-id>` identifiers.
