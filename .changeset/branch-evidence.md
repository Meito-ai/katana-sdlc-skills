---
"katana-sdlc-skills": minor
---

`branch-shutdown` deletes a branch only on evidence that its work is on the default branch, and runs in PowerShell 7 as well as Bash. A check that fails gives no verdict. A merged PR counts only if it merged the branch's current tip into the default branch, and the remote branch is deleted only while it is still at the commit that was checked.
