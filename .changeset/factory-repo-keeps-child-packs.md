---
"katana-sdlc-skills": patch
---

`setup-factory-repo` now leaves each child repo's verification pack and its `Verification:` line in that repo, and never installs, builds or launches a child repo's product while it inventories. Its report points at `/create-verification-map`, run from the factory repo, for a child that has something to run and no pack.
