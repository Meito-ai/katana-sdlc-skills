# Plain clones

Applies when Step 1 finds a plain clone (`<repo>/.git` common dir). The Gate is unchanged; this replaces
the default-branch-worktree precondition and Steps 3a and 3b. If the gate reports a `worktree` other than
this clone, the branch is checked out in a linked worktree: run 3a and 3b for it as they are, and skip the
switch below.

Require a clean tree, then switch to `<default-branch>`:

```bash
git status --porcelain --untracked-files=all
git switch '<default-branch>'
```

The first command must print nothing. Otherwise show the user what it lists and stop. Ignored files stay
in place.

Run Step 3c, then clear the branch's katana run state, which bare clones drop with the worktree:

```bash
node '<skill-dir>/scripts/gate.mjs' clear-state '<branch>'
```

Then run 3d, 3e and Step 4.
