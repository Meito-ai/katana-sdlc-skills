# Resolving conflicts with the base

Read this when the §1 check or the host says the branch conflicts with its base. Exit 1 from the check is a
conflict. If it could not run, as with Git older than 2.38, the merge in step 1 is the check: abort it when it is
clean, and push the branch as it was.

1. **Merge the base forward.** Start from a clean, committed branch. After `git fetch origin`, run
   `git merge --no-commit origin/<base>`. Never rebase or force-push. If the host reports a conflict but the §1
   check is clean, its answer is stale: change nothing and read it again on the next poll.
2. **Keep what both sides meant.** For each conflicting file, read the commits behind both sides
   (`git log --merge -p -- <file>`) and keep both changes. Rebuild lockfiles and other generated files with the
   project's own command instead of editing them. Fix code that merged cleanly but no longer works with the
   other side. Add nothing else.
3. **Check before committing.** Run the project's required checks on the merged tree, and `security-review` if
   the resolution touches security-sensitive code. Then commit the merge.
4. **Stop when it is not safe.** This is so when both sides changed the same behaviour and the approved scope does
   not say which wins, when the resolution needs work outside that scope, or when the checks still fail. Run
   `git merge --abort`, push nothing, do not open a new PR, and report under §5 each conflicting file, what each
   side wants, and the decision needed.
5. **Publish and go on.** Repeat the §1 check, since the base may have moved again, then push as §2 says. On an
   existing PR the guard's expected head is still the PR's head from before the merge. Refresh the description
   and keep watching the new head within the original window.
