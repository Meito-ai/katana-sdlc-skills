---
"katana-sdlc-skills": patch
---

New flow `create-verification-map`: run `/create-verification-map` to give an application repository its first verification pack.

- From a factory repo, it lists the child repos, covers the one you pick, and records the pack on a new branch of that child, built from its remote default branch, without touching the child's checkouts. Push the branch and open a PR in the child. Inside a single repo or a monorepo, it records the pack on the current branch.
- It reads the code and asks only for facts the code cannot tell, drafts the pack on a candidate worktree, and proves it live through `verify-change` in `features-only` mode: one journey per surface, then every indexed feature, with at most three corrections.
- It records the pack and its `Verification:` line, in one local commit, only after you approve the diff, evidence and gaps. A rejected or unproved draft records nothing and leaves its reports, evidence and draft patch in the run folder.

Install it with `/setup-katana-skills`; it needs `verify-change`.
