---
"katana-sdlc-skills": patch
---

New flow `create-verification-map`: run `/create-verification-map` to give an application repository its first verification pack. It reads the repository and asks only for facts the code cannot tell. It drafts the pack on a candidate worktree away from your checkout and proves it live through `verify-change` in `features-only` mode. It installs the pack and its `Verification:` line, in one local commit, only after you approve the diff, evidence and gaps. A rejected or unproved draft installs nothing and leaves its reports, evidence and draft patch in the run folder. Install it with `/setup-katana-skills`; it needs `verify-change`.
