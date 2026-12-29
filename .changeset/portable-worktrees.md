---
"katana-sdlc-skills": minor
---

Finding repositories and managing worktrees no longer needs Bash. The commands are plain `git` and Node.js 20, the same in PowerShell 7, Bash and Zsh.

- `bare-clone-workflow` starts a clone with `node <skill-dir>/scripts/bare-clone-init.mjs`, which replaces `bare-clone-init.sh` and takes the same arguments. Running it again finishes an interrupted clone. The first worktree now tracks its remote branch.
- `bare-clone-workflow` converts a clone in place with a script that keeps the original files in `.bare-conversion/` until you confirm the new worktree works. A new session can continue or roll back an interrupted conversion, and it stops at files somebody changed in the meantime.
- `branch-shutdown` deletes a branch only on evidence that its work is on the default branch. A check that fails gives no verdict. A merged PR counts only if it merged the branch's current tip into the default branch.
- Removing a worktree first lists every uncommitted and ignored file it would delete, and needs your yes for that exact list.
- `setup-katana-skills`, `setup-factory-repo`, `clone-code-repos` and `resolve-workspace` now read worktree paths with spaces correctly, treat `C:\` and `\\server` remotes as local paths, and report a repository git cannot read instead of calling it missing.
