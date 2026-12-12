---
"katana-sdlc-skills": patch
---

The flows no longer stop for an Engineer when a change's design is routine.

- `build-up-spec` drafts routine interfaces and test seams without the timing question, and shows them at the spec gate with the prior art each follows.
- `tech-design` names why a routine item needs no Engineer and asks **draft anyway / stop**. When `needs-tech-design` is the only reason, it asks **draft anyway / clear the label**, and so does `implement-issue`.
- `build-issue` decides a routine seam the issue doesn't list, keeps building and lists it under **Decided in the build**. `implement-issue` carries that list into the PR. An unlisted significant choice still ends `decision needed`.
