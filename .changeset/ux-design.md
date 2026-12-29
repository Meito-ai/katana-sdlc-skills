---
"katana-sdlc-skills": patch
---

Add the optional `ux-design` skill and wire UX critique and handoffs across planning, setup, and delivery:

- `ux-design`: shapes new UX flows (via target-scoped `impeccable` `reference/shape.md` without implicit engine downloads), critiques each revision in a separate pass (`design-critique`), supports review-only mode (`/ux-design review ...`) with zero tracker writes, requires explicit Product Designer approval for the exact revision and destinations, publishes the handoff (`design-handoff`) once under `## Sources` (linking only affected UI slices, reconciling uncertain writes and conflicts, and leaving `needs-ui-design` removal to the designer).
- `build-up-spec`, `draft-spec`, `slice-spec`, `check-ready`, and `intake`: when `ux-design` is installed, offer four UX paths (no UX needed, already approved, design now, or defer to a PD) independently of technical design even when engineering work is routine; preserve `needs-tech-design` and `needs-ui-design` independently; keep the manual UX workflow when `ux-design` is not installed.
- `implement-issue`: recheck remaining gates after `needs-ui-design` is cleared, verify affected UI behavior against the approved UX handoff revision, and report verification gaps.
- `setup-katana-skills`: offer `ux-design` as an optional pick (requiring APM >= 0.39.4), deploy target-scoped `pbakaus/impeccable` and individual `anthropics/knowledge-work-plugins` skill folders, and flag incompatible pins with recovery options without silently replacing user choices.
