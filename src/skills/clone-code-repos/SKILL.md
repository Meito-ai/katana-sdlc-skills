---
name: clone-code-repos
description: "Run from a freshly cloned factory repo: read its repo pointers and place every repo beside it, cloning missing ones and offering to move or re-clone any found elsewhere. Never pulls, pushes or deletes."
disable-model-invocation: true
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Clone Code Repos

Gets a new teammate's machine in shape to use a factory repo: every repo it points at ends up beside
it, in the team folder, at the relative path its pointers expect. Run this from inside the cloned
factory repo: a plain clone, or any worktree of a bare-clone one.

Implements the "Home Repo" pattern from
[aihero.dev/the-home-repo-pattern](https://www.aihero.dev/the-home-repo-pattern), under this repo's
own name for it: a factory repo.

## Requirements

- **apm >= 0.32.0.**
- **git**, required.

## Pointer format

The factory repo's `AGENTS.md` carries one managed block, between `<!-- factory-repo:start -->` and
`<!-- factory-repo:end -->`: a `## Other Repos` heading, then one pointer line per chosen repo -- or,
past about 20 repos, one `## Other Repos` heading per area file under `docs/repos/`, linked from the
block instead -- then a `## Working in another repo` section.

Each pointer line is:

    <name> (<what it is>): ../<dir>. Clone from <remote> if missing.

`../<dir>` is relative to the factory repo itself, which is its container in the bare-clone layout,
never one of its worktrees: every repo sits beside it, in the team folder. The managed block states
that sentence too, under `## Other Repos`.

`<dir>` is the repo's directory name, or `<owner>-<name>` when two chosen repos share a name.
`<remote>` is the inventory's `remote`, which names the real host: the user's `insteadOf` rewrites
undone, never an SSH alias only one machine resolves.

Every bare-clone repo's pointer carries the sentence `Bare-clone layout.` after the pointer line's
own text. A pointer without it means a plain clone. A repo with no commit in the last 90 days also
carries `Likely stale.`, in either order.

## 1. Read the pointers and the disk

Read `AGENTS.md`'s managed block. A link in `## Other Repos` instead of pointer lines means the
block was split into area files (`docs/repos/<area>.md`): read every linked file too, and treat its
pointer lines the same way. For each pointer line, note the name, `<dir>`, the remote and any hint
sentence.

```bash
node '<skill-dir>/scripts/inventory.mjs' .
```

run from the root of the factory repo's clone or worktree, prints the team folder, the folder that holds the factory repo (its container in the bare-clone
layout), as `teamFolder`, and every git repo in it as `repos`, the same way `setup-factory-repo` does.
A pointer's path is `<teamFolder>/<dir>`, whichever worktree this runs from. Match each pointer to a
scan entry by its `remote`, which the script writes back to the real host, not by path, so a repo
already cloned under a different directory name, or through an SSH alias, is still found.

For each pointer, settle which of these holds:

- **the pointer's path exists, remote matches** -- OK, nothing to do;
- **the pointer's path exists, remote differs, or the pointer or its scan entry has an `error`** -- report it
  and skip; never overwrite a path that holds someone else's repo, or one git cannot read;
- **missing everywhere in the scan** -- to be cloned;
- **found elsewhere in the scan** (same remote, different path) -- a move, fresh clone or skip
  decision, below.

Done when every pointer has one of these four answers.

## 2. Agree the plan

In rounds, as [interview.md](interview.md) describes, for every "to be cloned" pointer: show the path it will be cloned to, in the team
folder (the bare-clone layout when the pointer carries `Bare-clone layout.`, else a plain `git clone`),
and the remote.

For every "found elsewhere" pointer: recommend **move** when that clone has unpushed commits or
uncommitted changes (one is enough), else recommend **fresh clone**. Offer **skip** always. Show the
found path so the user can tell the three apart.

Done when every "to be cloned" and "found elsewhere" pointer has an approved action. Nothing runs
before this.

## 3. Apply it

- **Clone**: `git clone -- '<remote>' '<path>'`, keeping the single quotes, since the pointer's text could
  hold shell code; when the pointer carries `Bare-clone layout.`, instead run
  `bare-clone-workflow`'s fresh clone with `--no-workspace` when that skill is installed, else create
  `<path>` holding a `.bare/` bare clone, a `.git` file reading `gitdir: ./.bare`, the fetch refspec
  `+refs/heads/*:refs/remotes/origin/*`, and one worktree for the remote's default branch.
- **Move**: move the directory to the pointer's path in the team folder; in a bare-clone container,
  then run `git worktree repair '<worktree>'...` with every worktree folder named, since git looks for
  unnamed ones at their old paths and still exits 0. Done when `git status` works in each. A move the system refuses changes nothing: name the program or permission to settle, and
  offer to try again.
- **Fresh clone**: clone as above; the old path is left exactly as it was, for the user to deal with.
- **Skip**, and a remote mismatch: touch nothing.
- **Never**: `git pull`, `git push`, or delete anything, anywhere, at any step.

Done when every approved pointer has run its action.

## 4. Report

- Every pointer's outcome: already OK, cloned, moved (with `worktree repair`'s result), freshly
  cloned beside an old copy, skipped (with the reason), or a remote mismatch.
- Paths now in the team folder, beside the factory repo, and ready to use.
