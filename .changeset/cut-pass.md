---
"katana-sdlc-skills": patch
---

`implement-issue` and `open-pr` now cut what a change doesn't need before its PR is ready. A fresh reviewer asks what can go from the code, tests and docs while every criterion still holds, and the PR says what went. `open-pr` runs this pass on a branch that has no result yet, so it can commit cuts before it opens the PR.
