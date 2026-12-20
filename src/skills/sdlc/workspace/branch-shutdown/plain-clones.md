# Plain clones

Applies when Step 1 finds a plain clone (single-line `git worktree list`, `<repo>/.git` common dir). Gate
is unchanged; this replaces Steps 3a–3d and the default-branch-worktree precondition.

Require a clean tree, then switch to `<default-branch>` (safe here — no sibling worktrees):

```bash
git status --porcelain   # must be empty
git switch <default-branch>
```

Run Step 3e, remove the branch's katana run state below, then run 3f, 3g, and Step 4.

**Run state** (plain clones share `.git`; bare clones drop it with `worktree remove`):

```bash
GIT_DIR_ABS="$(git rev-parse --path-format=absolute --git-dir)"
RUN="$GIT_DIR_ABS/katana/<branch>"
rm -rf "$RUN"
D="$(dirname "$RUN")"
while [ "$D" != "$GIT_DIR_ABS" ] && rmdir "$D" 2>/dev/null; do D="$(dirname "$D")"; done
```
