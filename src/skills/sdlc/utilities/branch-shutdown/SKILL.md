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

## Step 1: Preconditions

- **Layout**: if `git worktree list` line 1 ends with `(bare)`, it is a bare-clone container:
  ```bash
  CONTAINER="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
  git worktree list
  ```
  A single-line list with `<repo>/.git` is a plain clone: run the same Gate, then teardown per
  [plain-clones.md](plain-clones.md).
- **Default branch** (first that answers, else ask):
  ```bash
  git symbolic-ref --short refs/remotes/origin/HEAD
  gh repo view --json defaultBranchRef --jq .defaultBranchRef.name
  ```
- **Location**: teardown must run from the default-branch worktree (never switch branches or remove cwd).
  If standing in any other worktree, run all of Step 2 (read-only), report verdicts, and hand off:
  > Verdict for `<branch>`: SQUASHED (PR #12, merged). End this session and from
  > `<container>/<default-branch>` run: shut down branch `<branch>`.

## Step 2: Gate

Run for every named branch before deleting anything.

### 2a. Fetch & tip agreement

```bash
git fetch origin --prune
git rev-parse <branch> origin/<branch>
git log --oneline <branch>..origin/<branch>   # remote only
git log --oneline origin/<branch>..<branch>   # local only
```

- **Same commit**: continue.
- **Local behind**: fast-forward (`git -C "$CONTAINER"/<dir> pull --ff-only`, or
  `git fetch origin <branch>:<branch>` if no worktree), then continue.
- **Local ahead or diverged**: verdict **DIVERGED**; show both logs and stop.

### 2b. Absent remote

When `origin/<branch>` is missing, check PR history:

```bash
gh pr list --head <branch> --state all --json number,state,mergedAt,mergeCommit,url
```

- **Merged PR**: remote was reaped; skip remote deletion in 3f.
- **No PR**: branch was never pushed; Step 2c reachability is the sole safeguard.

### 2c. Verdict (first match)

1. **`gh` reports PR merged** -> **MERGED**.
2. **Ancestor of default branch** (`git merge-base --is-ancestor <branch> origin/<default-branch>`) -> **MERGED**.
3. **Content identical on default branch** (catches squash/rebase merges where `merge-base` and `git cherry`
   miss) -> **SQUASHED**:
   ```bash
   git diff --name-only origin/<default-branch>...<branch> | while read -r f; do
     git diff --quiet origin/<default-branch> <branch> -- "$f" || echo "STILL DIFFERS: $f"
   done
   ```
   Empty output = **SQUASHED**; any `STILL DIFFERS` line -> case 5.
4. **Open PR exists** -> **OPEN**; stop and offer `gh pr close <number>` (re-run hits case 5).
5. **Otherwise** -> **ORPHANS**; stop until resolved per [orphans.md](orphans.md).

Without `gh`: skip 2b and case 1; rely on `merge-base` + per-file diff, treat an absent remote as
never-pushed, and note in the report that PR state could not be checked.

### 2d. Report

One line per branch (name, verdict, PR/merge commit). **MERGED** / **SQUASHED** proceed; **DIVERGED**,
**OPEN**, and **ORPHANS** stop.

## Step 3: Teardown

Per passing branch, in order (plain clones skip 3a–3d per [plain-clones.md](plain-clones.md)):

- **3a. Preview losses & confirm**: list untracked and ignored files (`git worktree remove` destroys them),
  remind user to copy anything needed, and confirm:
  ```bash
  git -C "$CONTAINER"/<dir> status --porcelain -uall
  git -C "$CONTAINER"/<dir> ls-files --others --ignored --exclude-standard --directory
  ```
- **3b. Remove worktree**: `git -C "$CONTAINER" worktree remove ./<dir>` (confirm before `--force`).
- **3c. Workspace entry**: glob `"$CONTAINER"/*.code-workspace` — 1 match: remove
  `{ "name": "<dir>", "path": "<dir>" }` keeping valid JSON; 0 matches: note and continue; multiple: ask.
- **3d. Lingering directory** (if it survived): `rm -rf "$CONTAINER"/<dir> && git -C "$CONTAINER" worktree prune`.
- **3e. Local branch**: `git -C "$CONTAINER" branch -d <branch>`. If `-d` refuses, re-check 2c rather than
  reaching for `-D`. Only resolution 3 of [orphans.md](orphans.md) authorizes `-D` (record
  `git rev-parse <branch>` first).
- **3f. Remote & tracking ref**: `git push origin --delete <branch>` (skip if already reaped; ignore
  `remote ref does not exist`) then `git branch -dr origin/<branch>`.
- **3g. Update default branch** (once at end): `git pull --ff-only`.

## Step 4: Verify

Run `git worktree list` and `git branch -a`, verify workspace file, report deleted items, and restate any
stopped verdicts (`DIVERGED`/`OPEN`/`ORPHANS`). Pairs with `bare-clone-workflow` (either works standalone).
