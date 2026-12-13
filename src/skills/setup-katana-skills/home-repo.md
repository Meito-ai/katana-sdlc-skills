# Setting up a factory repo

Read when `AGENTS.md` has a `<!-- factory-repo:start -->` block: this repo is the team's factory repo,
the home the planning and implementation flows start from, and its `## Other Repos` pointers name the
code repos the work lands in. The directory name plays no part: the marker alone decides.

## Step 1: explore

Read the registry with the inventory, from the root of this clone or worktree:

```bash
node <skill-dir>/scripts/inventory.mjs .
```

`home.pointers` lists every linked repo, from the block's own pointer lines and from the area files it
links, in either layout. For each, note its `name`, `layout`, whether it `exists`, its `checkout` (the
worktree on its default branch in a bare-clone container) and, when it is missing or holds another
repository, `foundAt` or `foundRemote`.

- **Checks**: commands belong to each linked repo and are resolved on every run by `resolve-workspace`
  from that repo's instructions, CI and manifests. Mine nothing from this repo's manifests for the
  `Checks:` line; keep an existing one as it is, and skip step 2's checks question.
- **Linked repos**: a linked repo needs no katana install, no `apm.yml` and no block of its own.

## Step 2: present and choose

Show the linked repos beside the skills: on disk (with layout and checkout), missing, holding another
repository, or found elsewhere. Picking any flow brings `resolve-workspace`, which reads this registry
on each run.

## Step 7: report

- One line per linked repo: `<name> · <layout> · <checkout | missing | remote differs: <found> | found at <path>>`.
- Any missing repo: run `/clone-code-repos` to clone it beside this repo, in the layout its pointer
  names.
