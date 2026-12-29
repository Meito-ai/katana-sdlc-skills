---
"katana-sdlc-skills": patch
---

`implement-issue` now continues an interrupted build when you run it again. It finds the item's branch, rechecks the requirements its commits name and builds the rest. If a finished requirement changed in the spec since, it names the requirement and asks whether to continue or restart. An unattended run stops and reports it instead.
