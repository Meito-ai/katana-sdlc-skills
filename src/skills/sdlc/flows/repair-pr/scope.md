# Reconstruct the scope

Applies on an explicit request: an automatic handoff from `implement-issue` carries the issue context.
Build the change's context from what exists, citing each source:

- **Linked item**: an item key in the branch name, the title or the closing reference of the
  description. **Fetch an item** for it (title, body, acceptance criteria, labels) and **Epic PRD** when it
  has a parent epic.
- **Description**: the author text, its `## Evidence` and `## Work item` sections and any visual block.
- **Git**: the snapshot's `commits`, and, when the head branch has a local worktree, `git log` of
  `<base>..<head>`.
- **Reports**: any verification report or review ledger in the run folder of that worktree, with the
  commit each is stamped with.

The scope is **trusted** when a fetched item states the criteria, or the description states the change's
purpose and the commits agree with it. Otherwise it is **uncertain**: write `Scope: uncertain: <why>`
at the top of the context and name, in the report, what would settle it (the item id, or a description
of the intended change) with the retry command.

Check the **checkout**: find a worktree on the head branch with `git worktree list --porcelain`, then
`git fetch origin` (it moves remote-tracking refs only) and compare. It is **safe** when it has no
uncommitted change (`git status --porcelain`) and its HEAD is the observed head or an ancestor of it.
Report any other state (none, uncommitted changes, unpushed commits, diverged) with its path. After a
head moved, `recover.mjs align` ([recover.md](recover.md)) can make a checkout safe without losing
anything; it refuses, and leaves the checkout as it is, in every other case.
Reconstruction itself leaves the branch and the worktree untouched; only a repair cycle writes, and only
with a trusted scope and a safe checkout.
