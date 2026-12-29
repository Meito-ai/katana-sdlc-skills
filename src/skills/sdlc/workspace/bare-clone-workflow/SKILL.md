---
name: bare-clone-workflow
description: "Git bare-clone worktree layout: a container holding .bare, one sibling worktree per branch. Use when cloning into it, converting a clone to it, or adding a worktree for a new branch."
---

# Bare-Clone Worktree Workflow

A bare-clone layout separates the git database from the working trees, so every branch is an
equal-status worktree. There is no primary checkout: `main`, `feat-foo` and `fix-bar` are peers
inside a **container** directory.

```
<container>/
├── .bare/                        git object database (what .git/ normally holds)
├── .git                          file containing "gitdir: ./.bare"
├── <container>.code-workspace    VS Code multi-root file, one folder per worktree
├── main/                         worktree
└── feat-my-feature/              worktree
```

**The container root is not a working tree.** It holds no project files. Build tools, tests, editors
and agent sessions target a worktree directory, never the container.

## Running the commands

The commands here are plain `git` and `node`, the same in PowerShell 7, Bash and Zsh. The scripts need
Node.js 20 or later and Git 2.31 or later, and never administrator rights. `<skill-dir>` is where this
skill is deployed: `.claude/skills/bare-clone-workflow` for Claude Code, or
`.agents/skills/bare-clone-workflow`, as an absolute path. Quote every path: it may contain spaces.

**When a command stops**, its message says what is done, what is left and what to do next. Relay it, and
settle what it asks before running the command again. Every script checks what is already there, so
running it again finishes the work and never repeats it. Never force past a refusal.

## Locating the container

`<container>` below is the folder that holds `.bare`. From inside any worktree this prints
`<container>/.bare`:

```bash
git rev-parse --path-format=absolute --git-common-dir
```

A path ending in `/.git` means a plain clone: not this layout, and the worktree steps below do not
apply to it. `git worktree list --porcelain` lists the worktrees, the bare entry first.

## Fresh clone

```bash
node "<skill-dir>/scripts/bare-clone-init.mjs" [--no-workspace] <repo-url> <container-dir> [initial-branch]
```

The script clones into `<container>/.bare`, writes the `.git` pointer, sets the fetch refspec, records
`refs/remotes/origin/HEAD`, creates the first worktree on the requested or the remote's default branch,
tracking its remote branch, and creates `<container-basename>.code-workspace` unless one exists. Pass
`--no-workspace` when the user does not want that file.

Then bootstrap the worktree: see [Per-worktree bootstrap](#per-worktree-bootstrap).

## Adding a worktree

Pass the directory and the branch as separate arguments, so the branch name never constrains the
directory name.

```bash
git -C "<container>" fetch origin
git -C "<container>" worktree add "<dir>" -b <branch> <start-point>   # new branch
git -C "<container>" worktree add "<dir>" <branch>                    # existing local or remote branch
```

If the directory exists already, `git worktree list` says whether it is that worktree. Then register it in
the workspace file and bootstrap it. Both steps below are part of adding a worktree, not optional
follow-ups.

### Workspace registration

From `<container>`:

```bash
node "<skill-dir>/scripts/worktree.mjs" register "<dir>"
```

It adds `{ "name": "<dir>", "path": "<dir>" }` to the container's one `*.code-workspace` file, and does
nothing when the entry is there or the repo has no such file. With several files it stops: ask which one
to edit and pass `--workspace <file>`. A file with comments is left for you to edit by hand, since a
rewrite would lose them.

### Per-worktree bootstrap

A new worktree has only tracked files. Whatever the repo keeps untracked is absent: `.env` files,
generated clients, `node_modules/`, local caches. The install command and the untracked files a
worktree needs are properties of the host repo, documented in its own `AGENTS.md` or `README.md`
(`setup-katana-skills` writes them into its `## Katana skills` block).
Read that, then run it — for example `pnpm install --frozen-lockfile` plus copying `.env` from a
sibling worktree. Finish by running the repo's build or test command once, so the worktree is known
good before work starts.

## Removing a worktree

This is the mechanic, not a branch retirement: the branch survives in the git database and can be
checked out again.

From `<container>`:

```bash
node "<skill-dir>/scripts/worktree.mjs" remove "<dir>"
```

It removes the worktree and its workspace entry. If uncommitted, untracked or ignored files would be lost,
it removes nothing and lists them with a code. Show the user the whole list, and only after they agree
run it again with `--confirm <code>`; a list that changed in the meantime needs a new yes.

**Retiring a branch for good is a different job.** Use the `branch-shutdown` skill from this package,
which gates on whether the work survived somewhere else before anything is deleted. Without that
skill installed, the irreducible minimum is: `git fetch origin`, confirm the branch tip is reachable
from the default branch, and only then delete the worktree, the local branch and the remote branch.

```yaml
# apm.yml -- the two skills are designed as a pair
dependencies:
  apm:
    - git: Meito-ai/katana-sdlc-skills/src/skills/sdlc/workspace/bare-clone-workflow
      ref: "^0.24.0"
    - git: Meito-ai/katana-sdlc-skills/src/skills/sdlc/workspace/branch-shutdown
      ref: "^0.24.0"
```

## Converting an existing clone

Converting a plain clone in place is opt-in and moves every file. [`reference.md`](reference.md) has the
procedure, the rollback, and how to pick up a conversion another session left unfinished (a
`.bare-conversion` folder in the container). Read it before starting; a fresh clone plus copying the
untracked files across is simpler when the repo is easy to re-clone.

## Where this goes wrong

For a layout somebody built by hand. The scripts already do the first three.

1. **The fetch refspec is missing.** `git clone --bare` sets none, so `git fetch` appears to do nothing:
   `git config --add remote.origin.fetch "+refs/heads/*:refs/remotes/origin/*"`.
2. **`refs/remotes/origin/HEAD` is unset**, so the default branch cannot be found:
   `git remote set-head origin --auto`.
3. **`core.bare` is false after a conversion by hand.** Git then refuses a worktree for the branch it
   believes is checked out: `git config --bool core.bare true`.
4. **Commands run from the container root.** It has no project files. Go into a worktree first.
5. **A new worktree is used before bootstrap.** It has no `.env` and no generated code, and fails in ways
   that look like code bugs.
6. **"Filename too long" on Windows.** Use a shorter container path, or
   `git config core.longpaths true`, then add the worktree again.
