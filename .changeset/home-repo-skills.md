---
"katana-sdlc-skills": patch
---

- New skill `setup-home-repo`: run it from the folder holding your team's git repos. It inventories them, settles every decision through `grilling`, shows one plan plus the new `AGENTS.md` for approval, then moves shared skills and docs into one Home Repo, removes the copies from each child repo on its own branch, and commits both locally. Nothing is pushed.
- New skill `clone-home-repos`: run it from a freshly cloned Home Repo to place every repo it points at beside it, cloning missing ones and offering to move or re-clone any found elsewhere. Never pulls, pushes or deletes.
