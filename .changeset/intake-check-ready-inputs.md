---
"katana-sdlc-skills": patch
---

`intake` now writes an epic's PRD and an item's blockers when fetching a tracker item, and passes `prd`, `blockers` and `label-map` into `check-ready` so custom label names and open blockers are respected during triage.
