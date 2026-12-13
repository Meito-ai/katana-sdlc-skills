# From a factory repo

Read in step 1 when this flow runs from a factory repo: its `AGENTS.md` has a
`<!-- factory-repo:start -->` block. The pack is for one child repo and is recorded in that child,
never in the factory repo: the child's changes and its expectations travel together in one history,
and `verify-change` reads the base version of the pack from that history.

## Step 1: choose the child

Read the pointer lines under `## Other Repos`, or in the area files it links:

    <name> (<what it is>): ../<dir>. Clone from <remote> if missing.

A child sits at `<team>/<dir>`, where `<team>` is two directories above
`git rev-parse --path-format=absolute --git-common-dir`, whichever worktree this runs from.

- List the children with what each is, and pick one that has something to run and no pack, one child
  per run. When the user named one, take it; otherwise the pick is a settled fact that step 3's message
  states and the user may override. A child missing on disk needs `/clone-code-repos` first.
- `<repo>` is `<team>/<dir>`: a plain clone, or the container of a bare-clone layout.
- `<base>` is the child's default branch on its remote: run `git -C <repo> fetch`, then take
  `origin/<default>` from `git -C <repo> symbolic-ref --short refs/remotes/origin/HEAD`. When that
  does not resolve, `<base>` is a step 3 fact.
- `<target>` is the new child branch that receives the pack: named by the child's own branch
  convention in its `AGENTS.md`, else `verification-pack`.
- `<run>` is `<common>/katana/<target>/create-verification-map/`, with `<common>` from
  `git -C <repo> rev-parse --path-format=absolute --git-common-dir`.

Leave the child's checkouts alone: they may hold someone's work. Read its instruction files at `<base>`
(`git -C <repo> show <base>:AGENTS.md`, and `CLAUDE.md`) for step 2's pointer and location, then open
the candidate (step 4's `begin`) and read the code for step 2 from the candidate, which is exactly
`<base>`.

## Step 4: open the candidate at the base

Add `--base <base> --branch <target>` to `begin`, which step 1 already ran. The child's checkouts need
not be clean. On `blocked: branch <target> already exists`, pick another name. Step 4 then goes on with
writing the pack in that candidate.

## Step 6: record on a new child branch

`apply` rechecks that `<base>` still points at the proved revision and that `<target>` is still free.
It then creates `<target>` at one commit on `<base>` that holds the pack and the `Verification:` line,
and changes no checkout. A child whose skills live in the factory repo often has no katana block: the
line then starts a new block in the child's `AGENTS.md`. On `blocked: nothing installed: base <base>
moved`, the child moved on after the proof: discard and start again from step 4.

## Step 8: report

Name the child, `<target>` and its commit. The branch is local: push it and open a PR in the child
repo. Until it merges, work on the child's default branch does not see the pack.
