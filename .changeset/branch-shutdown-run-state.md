---
"katana-sdlc-skills": patch
---

`branch-shutdown` now removes a retired branch's katana run state in a plain clone:
`<git-dir>/katana/<branch>/`, where `implement-issue` keeps its review ledgers and verification
reports, and any parent folder that leaves empty. In a bare clone, removing the worktree already
removes it.
