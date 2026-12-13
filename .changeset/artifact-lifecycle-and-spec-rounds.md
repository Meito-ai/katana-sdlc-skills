---
"katana-sdlc-skills": patch
---

`draft-design`, `triage-tech-design` and `build-up-spec` now check every durable artifact's lifecycle, frame design questions in one consistent grilling round, and publish one item per spec session.

- `draft-design` adds `lifecycle.md` and emits `## Artifact lifecycle` (one nine-row table per added or changed durable artifact: `creates`, `reads`, `modifies`, `validates`, `detects drift`, `when missing`, `existing consumers and parsers`, `automated callers`, and `precedence when two artifacts disagree`, or `none`). Any row code and inputs cannot answer is written `open: <the question>` and listed under `## Open choices` with options and a recommendation.
- `triage-tech-design` ships the same `lifecycle.md` and reports each unanswerable durable-artifact lifecycle row among the choices judged under its significance rubric.
- `build-up-spec` runs `draft-design` before asking any engineering question when design is settled now, turns `draft-design`'s open choices and `open:` lifecycle rows into one numbered grilling design round, blocks approval and publication while any lifecycle row is open, re-checks duplicates across all pages before the preview, publishes one item per session (offering a separate item only as its own explicit grilling question), and asks once after publishing a ready epic whether to slice it now or stop with `/slice-spec <id>`.
- `draft-spec`, `tech-design` and `implement-issue` preserve `## Artifact lifecycle` alongside `## Coupling` and require resolving `open:` lifecycle rows before design approval.
