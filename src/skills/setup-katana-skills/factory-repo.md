# Setting up a factory repo

Read when `AGENTS.md` has a `<!-- factory-repo:start -->` block: this is the team's factory repo, where
Katana runs, and its `## Other Repos` pointers name the code repos. Only the marker decides.

## Step 1: explore

Read the registry with the inventory, from the root of this clone or worktree:

```bash
node "<skill-dir>/scripts/inventory.mjs" .
```

`home.pointers` lists every linked repo, from the block's own pointer lines and from the area files it
links, in either layout. For each, note its `name`, `layout`, whether it `exists`, its `checkout` (the
worktree on its default branch in a bare-clone container) and, when it is missing or holds another
repository, `foundAt` or `foundRemote`. A pointer with an `error` is on disk but git cannot read it.

- **Checks**: `resolve-workspace` resolves each linked repo's commands on every run. Mine no `Checks:`
  line here; keep an existing one and skip step 2's checks question.
- **Linked repos**: a linked repo needs no katana install, no `apm.yml` and no block of its own.

## Step 2: present and choose

Show the linked repos beside the skills: on disk (with layout and checkout), missing, holding another
repository, or found elsewhere. Picking any planning, design, or implementation skill brings
`resolve-workspace`, which reads this registry on each run.

## Step 7: report

- One line per linked repo: `<name> · <layout> · <checkout | missing | remote differs: <found> | found at <path> | unreadable: <error>>`.
- Any missing repo: run `/clone-code-repos` to clone it beside this repo, in the layout its pointer
  names.
