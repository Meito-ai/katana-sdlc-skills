# Plain clones

Read this when Step 1 finds a plain clone: a single-line `git worktree list` with a `<repo>/.git` common
dir. The gate is unchanged and carries the value; this replaces the teardown phase.

A plain clone has one working tree and no container. Steps 3a to 3d do not apply, and neither does
the default-branch-worktree precondition.

`git branch -d` refuses to delete the branch that is checked out, so switch first. **This is the one
place switching branches is correct** — a plain clone has no sibling worktrees for another session to
hold. Require a clean working tree before switching, since a switch with local changes carries them
onto the default branch:

```bash
git status --porcelain              # must be empty
git switch <default-branch>
```

Then run 3e, remove the branch's run state as below, then 3f, 3g and Step 4.

**Run state.** Every branch of a plain clone shares one `.git`, so what katana flows keep for a branch
outlives it. Once 3e has deleted the branch, remove `<git-dir>/katana/<branch>/`, where katana flows
keep a branch's run state, and each parent folder, up to and including `katana/`, left empty by that.
`<git-dir>` is what `git rev-parse --path-format=absolute --git-dir` prints, and a `/` in the branch
name nests:

```bash
GIT_DIR_ABS="$(git rev-parse --path-format=absolute --git-dir)"
RUN="$GIT_DIR_ABS/katana/<branch>"
rm -rf "$RUN"                      # absent is fine
D="$(dirname "$RUN")"
while [ "$D" != "$GIT_DIR_ABS" ] && rmdir "$D" 2>/dev/null; do D="$(dirname "$D")"; done
```

In a bare clone there is nothing to do: `git worktree remove` removes the worktree's own git directory,
and the run state with it.
