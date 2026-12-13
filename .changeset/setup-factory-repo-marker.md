---
"katana-sdlc-skills": patch
---

`setup-factory-repo` now recognises the factory repo by its `<!-- factory-repo:start -->` block, whatever its folder is called; a name such as `acme-factory` only flags a candidate to adopt. A rerun pre-selects the repos recorded in both the block and its area files, and matches a bare-clone container by its remote. Nothing to do: rerun it as before.
