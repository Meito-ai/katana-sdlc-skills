---
"katana-sdlc-skills": patch
---

`setup-katana-skills`, `setup-factory-repo`, `clone-code-repos` and `resolve-workspace` now read worktree paths with spaces correctly and treat `C:\` and `\\server` remotes as local paths. A repository git cannot read is reported as such instead of as missing.
