# Resolving conflicts with the base

Read this when the §1 check fails or the host says the PR conflicts with its base.

First rule out two cases that are not a conflict to resolve:

- **The check printed an error instead of conflicting files.** Fetch a missing `origin/<base>` with
  `git fetch origin '+refs/heads/<base>:refs/remotes/origin/<base>'`, and a shallow clone's history with
  `git fetch --unshallow origin`. Git older than 2.38 has no such check: there the merge in step 1 is the check, so
  abort it when it is clean and push the branch as it was. If nothing works, report the error and don't push.
- **The host reports a conflict but the check is clean.** If your `HEAD` is ahead of the PR's head, a finished merge
  was never pushed: run the checks and reviews of step 3, then go to step 5. If they are the same, the host may be out of
  date: read it again on the next poll, and merge forward anyway if it still says so.

1. **Merge the base forward.** Start from a clean, committed branch, note its `HEAD`, and run
   `git merge --no-ff --no-commit 'origin/<base>'`. Never rebase or force-push.
2. **Keep what both sides meant.** For each conflicting file, read the commits behind both sides
   (`git log --merge -p -- '<file>'`) and keep both changes. Rebuild lockfiles and other generated files with the
   project's own command instead of editing them. Fix code that merged cleanly but no longer works with the
   other side.
3. **Check, commit, review.** Run the project's required checks on the merged tree. When they pass, stage the
   resolution and run `git commit --no-edit`. Then review the new `HEAD` before
   any push: read `git diff 'origin/<base>' HEAD` in full, and repeat the reviews §1 names. What you read before the
   commit doesn't count.
4. **Stop when it is not safe.** This is so when both sides changed the same behaviour and the approved scope does
   not say which wins, when the resolution needs work outside that scope, or when a check or review still fails.
   Before the commit, run `git add -u`, since unstaged edits block the abort, then `git merge --abort`. After it,
   go back to the commit from before the merge with `git reset --keep <sha>`. Push nothing, do not open a new PR,
   and report under §4 each conflicting file, what each side wants, and the decision needed. That ends the watch of
   this PR; keep watching its siblings.
5. **Publish and go on.** Repeat the §1 check, since the base may have moved again, then push as §2 says. On an
   existing PR the guard's expected head is still the PR's head from before the merge. Then return to the running
   watch and its original deadline, or go on with §3 if none is running.
