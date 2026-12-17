# Auditing a product map

Read in step 1 of [SKILL.md](SKILL.md) when the pack has a `## Repositories` table: a product map in a
home repo, spanning the code repos it lists ([pack-contract.md](pack-contract.md#product-maps)). The map
and its repairs belong to the home repo; the code repos are only read and run, at exact revisions, and
none of their checkouts changes.

## Step 1: the pinned participants

`plan` returns `participants`:

- `pinned`: each code repo with its `ref`, full `revision` and `repo` path. With `participants`, those
  lines are resolved as given. Without it, each listed repository is found through the home repo's
  `## Other Repos` pointers, fetched, and pinned at its remote default branch (`fetched: false` when a
  fetch failed: the report says the audit ran on the last fetched state).
- `unpinned`: each listed repository that cannot be pinned, with its reason (`not on disk`, `not a git
  repository`, `not listed under Other Repos`, `no remote default branch`, `revision <ref> not found`,
  `no participants line`). Its cases become gaps. A repository is never pinned at a local checkout.
- `lines`: the pinned participants at their full revisions and absolute paths, ready to pass on. Pass
  these `lines` to every later step, never the `participants` input as given: its relative paths
  resolve against whichever worktree runs the step, so the candidate's recheck would miss them.

Every later step uses these pins, so the source review, the live pass and the recheck see the same code.

## Step 3: source review across repos

Give each worker the pinned `repo` and `revision` of every repository its feature references. Read
code at that revision without a checkout: `git -C <repo> show <revision>:<path>` and
`git -C <repo> grep -n <pattern> <revision> -- <path>`. Cite `<repo>:<path>:<line>`.

## Step 4: churn across repos

`churn.changed` also lists each pinned repo's files changed since its last commit at or before the
churn base's commit date (`churn.bases`), as `<repo>:<path>`; a repo with no such commit lists every
file. A proposed case qualifies its references the same way.

## Steps 5 and 7: live pass, recheck and landing

Pass `participants=<lines>` to `verify-behavior`, and `--participants <lines>` to `coverage` and `land`:
both then also require the report to pin every participant at its planned revision, and both refuse a
product map without them. The repair is
still one pack-only commit in the home repo, fast-forwarded onto its current branch.

## Step 8: report

Fill the report header's `Participants:` line ([report.md](report.md)), each unpinned repository with
its reason.
