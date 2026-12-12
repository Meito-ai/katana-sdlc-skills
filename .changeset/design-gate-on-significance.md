---
"katana-sdlc-skills": minor
---

`triage-tech-design`, `draft-spec`, `build-issue` and `open-pr` now separate architecturally significant design decisions, the ones worth an ADR and an Engineer, from routine choices. Update any runner that calls them.

- `triage-tech-design` returns `verdict: significant` or `verdict: routine` and lists `significant-decisions` and `routine-choices` in place of `open-decisions`. `settled` and `needed` are gone. Route `significant` to `draft-design` and an Engineer, and continue on `routine`.
- Each significant decision names the rubric line it meets. Pass the repo's ADR conventions as `adr-conventions` to judge by them instead of the default rubric. The `needs-tech-design` label adds `requested`.
- `draft-spec` takes only an approved draft as `design-context`. Its `design` directory marks each interface and seam it drafts `(agent-chosen; prior art: …)`.
- `build-issue` decides a routine seam the issue doesn't list and keeps building. It records the choice as a `Decided:` commit trailer and lists it under **Decided in the build**. An unlisted significant choice still ends `decision needed`.
- `open-pr` takes `Design: routine in <issue>` as its design `triage-line`. Its `design` input can carry the choices decided in the build.
