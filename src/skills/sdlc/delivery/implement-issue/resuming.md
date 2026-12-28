# Continuing earlier work

Read this when a branch for the item already has commits of its own. An empty branch made for this run is not earlier work.

1. **Pick the branch.** In each changed repo, continue on the branch that carries the item's id, in its existing worktree if there is one. Only branches of the repo itself count: never continue a fork's PR. If several match, take the one with the newest commit and name the others. Fast-forward it when the remote is ahead; if the two diverged, stop and report. Inspect uncommitted changes there as unfinished work, and never discard them.
2. **List what is done.** Read the requirements or criteria named in the commit messages between the base and the branch. One that no commit names, or that a commit marks as partial, is not done, and one that spans repos is done only when every repo it needs has a commit naming it; when no commit names any, judge from the diff. A repo with no such branch starts from its base branch: say so.
3. **Check whether the spec changed.** When the item (or its separate PRD) was edited after the branch's latest commit, or its edit time is unknown, compare the current wording of each completed requirement with what the branch does. Changes to labels, state, comments, or requirements not built yet never raise a question.
   - **Everything still matches:** continue without asking.
   - **A completed requirement no longer matches, or was dropped:** before changing code, name each affected requirement and what differs, and ask whether to **continue** (rework those, keep the rest) or **restart** (a new branch from the base, leaving the old branch and its PRs as they are). Unattended, stop and report them without changing code or the tracker.
4. **Recheck and finish.** Verify each completed requirement again with its tests and the repo's checks, fix what fails, then build what is left. When nothing is left, go on to review and publishing.
