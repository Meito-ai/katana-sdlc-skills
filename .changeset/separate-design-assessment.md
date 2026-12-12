---
"katana-sdlc-skills": minor
---

`triage-tech-design` now checks whether technical design is needed. Update and rerun `setup-katana-skills` to add it to the spec, implementation and standalone design flows.

- If your runner reads a verdict from `draft-design`, call `triage-tech-design` first with the item and any label mapping. Read `verdict`, `rationale` and `open-decisions` from the YAML report.
- For `settled`, skip drafting. For `needed`, call `draft-design` with the item and the report as `gaps` when ready. It now returns a draft on success.
- Pass the settled report or completed draft to `draft-spec` as `design-context` to avoid a second draft.
