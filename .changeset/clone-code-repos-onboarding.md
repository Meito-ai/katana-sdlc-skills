---
"katana-sdlc-skills": patch
---

`clone-code-repos` now gets a teammate's machine into the team's shape from any clone of the factory repo:

- It clones and moves repos into the team folder, the folder that holds the factory repo, from a plain clone or any worktree of a bare-clone one. Before, run from a worktree, it scanned and cloned inside the factory repo's own container.
- It clones in the bare-clone layout every repo whose pointer carries `Bare-clone layout.`
- It recognises a repo you already cloned through an SSH alias as the same repo, and offers a move instead of a duplicate clone.
- A user-wide install now brings `grilling` too.
