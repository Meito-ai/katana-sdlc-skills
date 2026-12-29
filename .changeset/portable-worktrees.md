---
"katana-sdlc-skills": minor
---

`bare-clone-workflow` no longer needs Bash: its commands are plain `git` (2.31 or later) and Node.js 20, the same in PowerShell 7, Bash and Zsh.

- Start a clone with `node <skill-dir>/scripts/bare-clone-init.mjs`. It replaces `bare-clone-init.sh`, so update any command of yours that calls the old name; the arguments are the same. Running it again finishes an interrupted clone, and the first worktree now tracks its remote branch.
- Converting a clone in place keeps the original files in `.bare-conversion/` until you confirm the new worktree works. A new session can continue or roll back an interrupted conversion, and it stops at files somebody changed in the meantime. A clone with submodules or linked worktrees is refused: make a fresh bare clone instead.
- Removing a worktree first lists everything it would delete, and needs your yes for exactly that.
