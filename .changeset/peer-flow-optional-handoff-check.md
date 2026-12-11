---
"katana-sdlc-skills": patch
---

`bug-intake` and `build-up-spec` no longer abort before step 1 when their peer flow is not installed: each now checks for the peer flow only if a wrong-kind run-folder hand-off actually triggers.
