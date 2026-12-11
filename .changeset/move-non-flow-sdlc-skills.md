---
"katana-sdlc-skills": minor
---

`issue-tracker`, `bare-clone-workflow`, and `branch-shutdown` move out of `src/skills/sdlc/flows/`: `issue-tracker` now lives at `src/skills/sdlc/adapters/issue-tracker`, and `bare-clone-workflow` and `branch-shutdown` live under `src/skills/sdlc/utilities/`. Run `/setup-katana-skills` after upgrading to rewrite existing `apm.yml` pins automatically through its moved-paths migration table.
