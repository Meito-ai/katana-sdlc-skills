---
"katana-sdlc-skills": minor
---

`draft-design`, `draft-spec`, `tech-design`, `implement-issue` and `build-up-spec` now assess cross-module coupling and draft parallel design alternatives for significant decisions with multiple defensible options. Update any runner that parses `draft-design` drafts to save `## Coupling` and keep `## Alternatives` for the gate only.

- `draft-design` adds `coupling.md` (Balanced Coupling: abstraction level, integration strength, distance, domain volatility, balance rule and lifecycle coupling) and emits `## Coupling` in every draft (`- <A> → <B>: shares <knowledge>; <strength>, <distance>, <volatility>; balanced | <action>`, or `none`). Strong, distant and volatile integrations are revised or listed under `## Open choices` before emitting.
- When `gaps` holds an unsettled significant decision with two or more defensible options, `draft-design` runs at most one DESIGN-IT-TWICE fan-out (three fresh sub-agents in parallel, plus a fourth for weakest integration strength when the coupling lens applies; sequential in context when sub-agents are unavailable), compares them in `## Alternatives` on depth, locality, seam placement and coupling, and recommends one. When no such decision is open, it drafts a single design with no fan-out.
- `draft-spec`, `tech-design`, `implement-issue` and `build-up-spec` save `## Coupling` alongside `## Key interfaces` (issue) or `## Implementation decisions` (epic PRD), present `## Alternatives` at the Engineer's gate without saving it, and record rejected alternatives as alternatives considered in `## Proposed ADRs`.
