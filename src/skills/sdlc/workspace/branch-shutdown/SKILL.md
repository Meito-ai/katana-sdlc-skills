---
name: branch-shutdown
description: "Retire a merged or abandoned git branch, worktree and remote included, once its work is proven to survive on the default branch. Use when a branch is merged or should be deleted."
---

# Branch Shutdown

Two phases in order: **Gate** (read-only: fetch and judge every named branch) then **Teardown** (delete
only what passed). Never delete while any named branch is unjudged — deleting unmerged work orphans commits
until reflog expiry.

## Input

User names one or more branches explicitly. **No discovery**: never scan for merged branches or infer the
branch from cwd; ask if missing.

The commands are plain `git`, `gh` and `node`, the same in PowerShell 7, Bash and Zsh. The scripts need
Node.js 20 or later and Git 2.31 or later. `<skill-dir>` is where this skill is deployed, as an absolute path. **A command that
fails or stops proves nothing**: relay its message, settle what it asks, and run it again. Steps already
done stay done, so a new session can start over from Step 1.

## Step 1: Preconditions

- **Layout**: `git rev-parse --path-format=absolute --git-common-dir` prints `<container>/.bare` in a
  bare-clone container. `<repo>/.git` is a plain clone: run the same Gate, then tear down per
  [plain-clones.md](plain-clones.md).
- **Location**: teardown must run from the default-branch worktree (never switch branches or remove cwd).
  If standing in any other worktree, run all of Step 2, report verdicts, and hand off:
  > Verdict for `<branch>`: SQUASHED (PR #12, merged). End this session and from
  > `<container>/<default-branch>` run: shut down branch `<branch>`.

## Step 2: Gate

Judge every named branch before deleting anything:

```bash
node '<skill-dir>/scripts/gate.mjs' check '<branch>'... [--default '<branch>']
```

Keep branch names and paths in single quotes, here and below: a shell runs a `$(…)` inside a name somebody
else chose. Inside them, write a `'` as `'\''` in Bash and Zsh. In PowerShell double it, and also `‘` and `’`.

The script fetches, then prints JSON with one verdict per branch: its `evidence`, the `tip` it judged, the
`local` and `remote` commits, `worktree` and pull requests. When it stops with an error there is no
verdict, and nothing may be deleted. Pass `--default` only when it says the default branch is unknown; take
the name from `gh repo view --json defaultBranchRef --jq .defaultBranchRef.name` or the user.

| Verdict | Meaning | Next |
| --- | --- | --- |
| **MERGED** | The tip is in the default branch's history, or a PR merged exactly this tip into it | tear down |
| **SQUASHED** | Every file the branch changed is identical on the default branch | tear down |
| **DIVERGED** | The local branch has commits its remote lacks | show both logs and stop |
| **OPEN** | An open PR exists | stop and offer `gh pr close <number>`, then gate again |
| **ORPHANS** | Nothing shows that the work survives | stop until resolved per [orphans.md](orphans.md) |
| **GONE** | No local or remote branch has this name | check the spelling; if it was deleted earlier, only finish 3b |

When `prState` says `unavailable`, note in the report that PR state could not be checked. Report one line
per branch: name, verdict, evidence.

## Step 3: Teardown

Per passing branch, in order (plain clones skip 3a and 3b per [plain-clones.md](plain-clones.md)):

- **3a. Preview losses & confirm**: from the default-branch worktree, with the `worktree` path from the gate:
  ```bash
  node '<skill-dir>/scripts/worktree.mjs' remove '<worktree>'
  ```
  When files would be lost it removes nothing and lists them with a code. Show the user the list, remind
  them to copy anything needed, and ask.
- **3b. Remove worktree**: once they agree, run it again with `--confirm <code>`. It also removes the
  workspace entry; with several workspace files, ask which and pass `--workspace <file>`.
- **3c. Local branch**: `git branch -d '<branch>'`. A squash merge whose remote is gone makes `-d` refuse.
  Then run the gate again, and use `-D` only when it still passes for the same `tip` and the user
  confirms, or under resolution 3 of [orphans.md](orphans.md). Record the tip first.
- **3d. Remote branch** (skip when the gate shows `remote: null`):
  ```bash
  git push '--force-with-lease=refs/heads/<branch>:<remote>' origin ':refs/heads/<branch>'
  ```
  `<remote>` is the commit the gate judged, so the push is refused if somebody added work since: gate
  again. `remote ref does not exist` means it is already gone.
- **3e. Update default branch** (once at end): `git fetch origin --prune`, then
  `git merge --ff-only 'origin/<default-branch>'`.

## Step 4: Verify

Run `git worktree list` and `git branch -a`, verify the workspace file, report deleted items, and restate
any stopped verdicts. Pairs with `bare-clone-workflow` (either works standalone).
