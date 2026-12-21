---
"katana-sdlc-skills": patch
---

`wsjf` is now optional across Katana's planning flows:

- `setup-katana-skills` no longer pulls `wsjf` in as a required dependency of `build-up-spec`, `bug-intake`, `slice-spec`, or `intake`. On first setup, `wsjf` starts selected and can be unchecked; on later runs and upgrades, it starts selected only if already installed. Teams can install or remove `wsjf` independently, and removing it clears the setup-managed `WSJF scope:` setting while preserving scores on existing tickets.
- `build-up-spec`, `bug-intake`, `slice-spec`, and `draft-spec` publish cleanly without `wsjf` (skipping score-reference searches, scoring, and score writes, while continuing to classify tasks, inherit epic priority, order slices by dependencies and approved order, and preserve existing `## WSJF` blocks on updates).
- `wsjf` (and `scripts/wsjf.mjs`) now accepts ad hoc comparable examples supplied directly for the current run — including completed work — to inform estimates while keeping those examples (`calibration: true`) out of live rankings and tracker write-back.
