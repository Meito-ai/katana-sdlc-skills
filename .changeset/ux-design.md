---
"katana-sdlc-skills": patch
---

`ux-design` is now available as an optional design skill to shape UX flows, critique proposals in a separate pass (including zero-write `/ux-design review`), obtain explicit Product Designer approval for an exact revision and destinations, and publish engineering handoffs under `## Sources` (linking only affected UI slices while leaving `needs-ui-design` removal to the designer).

- Requires APM `>= 0.39.4` to opt in; run `/setup-katana-skills` and select `ux-design` (teams that do not select it keep the existing manual UX workflow with no action required).
- `build-up-spec` now offers four UX paths (no UX needed, already approved, design now, or defer to a PD) independently of technical design whenever `ux-design` is installed, keeping `needs-ui-design` and `needs-tech-design` independent.
- `implement-issue` now rechecks remaining gates after a designer clears `needs-ui-design`, verifies affected UI behavior against the approved UX handoff revision, and reports verification gaps.
