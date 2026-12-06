---
"katana-sdlc-skills": patch
---

`setup-factory-repo` now works end to end on apm 0.39:

- `apm install -g setup-factory-repo@katana` installs `grilling` with it. On apm 0.39 a user-wide install skipped it, so the interview could not run on a clean machine.
- Every bare-clone repo's pointer carries `Bare-clone layout.`, not only where a repo differs from the rest, so a teammate's `/clone-code-repos` recreates the layout.
- The managed block says `../<dir>` is relative to the factory repo itself, its container in the bare-clone layout, and a rerun works from any worktree of it.
- Pointers carry the real remote, such as `git@github.com:<org>/<repo>.git`, even when you reach GitHub through an SSH alias with an `insteadOf` rule. An alias no rule explains becomes a question in step 1 instead of being copied.

Rerun `/setup-factory-repo` from inside your factory repo to rewrite its pointers.
