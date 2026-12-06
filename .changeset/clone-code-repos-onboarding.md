---
"katana-sdlc-skills": patch
---

`clone-code-repos` now clones into the team folder, the folder that holds the factory repo, from a plain clone or any worktree of a bare-clone one. Before, run from a worktree, it scanned and cloned inside the factory repo's own container. It clones in the bare-clone layout every repo whose pointer ends `Bare-clone layout.`, and recognises a repo you already cloned through an SSH alias as the same repo, offering a move instead of a duplicate clone. A user-wide install now brings `grilling` too.
