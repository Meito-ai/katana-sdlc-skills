---
"katana-sdlc-skills": patch
---

- New skill `setup-factory-repo`: run it from the folder holding your team's git repos. It inventories them, settles every decision through `grilling`, shows one plan plus the new `AGENTS.md` for approval, then moves shared skills and docs into one factory repo, removes the copies from each child repo on its own branch, and commits both locally. Nothing is pushed. Implements the "Home Repo" pattern from aihero.dev.
- New skill `clone-code-repos`: run it from a freshly cloned factory repo to place every repo it points at beside it, cloning missing ones and offering to move or re-clone any found elsewhere. Never pulls, pushes or deletes.
