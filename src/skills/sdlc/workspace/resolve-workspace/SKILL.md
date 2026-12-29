---
name: resolve-workspace
description: "Resolve the repositories a work item spans from the current repo or its factory repo: identities, roles, local checkouts, instructions, commands, standards and ADRs. Use before surveying, designing or implementing."
---

# Resolve workspace

Turn the repo a run starts in into **workspace bindings**: every repo the work item may touch, the
role each plays, where it is checked out on this machine, and the instructions, standards, ADRs,
and commands that hold there. Bindings are local facts recomputed on every machine; the portable
record of the same roles is a spec's `## Repository scope` section.

Two rules settle every role:

- A **dependency** is a fact: the registry or code shows the item relies on it.
- A **target**, a repo the item changes, is a decision: it comes from the item, settled decisions,
  or `## Repository scope`. If evidence leaves a target open, ask the caller or user to settle it
  (with a recommendation).

This skill is read-only: it never writes into a checkout, runs a repo's commands, or fetches.

## Requirements

`git`, and `node` for the bundled `scripts/inventory.mjs`. Calls no other skill.

## Steps

### 1. Inventory

```bash
node '<skill-dir>/scripts/inventory.mjs' '<home>'
```

`<home>` defaults to the current repository root (plain clone, bare-clone container, or any
worktree). The script prints JSON: `teamFolder`, `home`, and scanned `repos`. If `home` is null,
stop and report that no git repository or factory repo was found at `<home>`. A repo or pointer with an
`error` is one git cannot read: report it as unavailable for that reason, never as missing.

`home.workspace` is `factory` when the home's `AGENTS.md` holds the `<!-- factory-repo:start -->`
block, else `single`; the directory name never decides it. In a `factory` workspace, each entry of
`home.pointers` is one linked repo, read from the block's `## Other Repos` lines and the area files
it links: its `name` (the identity everywhere), `remote`, `path`, `exists`, `layout`, `worktrees`,
`defaultBranch`, `checkout`, `branch` (a plain clone's current one), `remoteMatches`, `foundRemote`
and `foundAt`. A plain clone off its default branch has no `checkout`, like a container with no
worktree there. In a `single` workspace, the home is the one repo, with `Role: target`.

Map every pointer to its `Path`, `Layout`, `Checkout`, `Worktrees`, `Default branch`, and
`Available` lines per [bindings.md](bindings.md).

### 2. Home facts

Read the home at `home.worktree`, else at its HEAD (`git -C <home.path> show HEAD:<file>`):

- **Knowledge base**: the `Knowledge base:` line in the katana block of `AGENTS.md` / `CLAUDE.md`;
  else where `AGENTS.md` / `CLAUDE.md` say docs live; else a `docs/` directory; else `none`.
- **Standards**: `AGENTS.md`, `CLAUDE.md` when it does not import `AGENTS.md`, and every coding
  standard, glossary, or definition of done they name.
- **ADRs**: accepted architecture decision records in the knowledge base (leave out superseded or
  rejected ones).

These are shared: every linked repo inherits them.

### 3. Repo facts

For the home in a `single` workspace and each available linked repo, read at its `checkout`, or with
no checkout at its default branch (`git -C <path> show <defaultBranch>:<file>`):

- **Instructions**: `AGENTS.md` and `CLAUDE.md`, whichever exist.
- **Standards**: `CONTRIBUTING*`, `CODING_STANDARDS*`, and standards named by its instructions.
- **ADRs**: its own accepted decision records.
- **Commands**: one per kind (`lint`, `typecheck`, `build`, `test`, `single-test`, `e2e`), found in
  order from its instructions (`Checks:` / `E2E:` in a katana block first), CI workflows, then
  manifests and tool configs (`package.json`, `Makefile`, `pyproject.toml`, …). Note each command's
  source.

A linked repo needs no katana block, no `apm.yml`, and no skill of its own.

### 4. Roles

Settle each linked repo's role in order, recording each fact as `Evidence:`:

1. **Settled decisions**: an explicit decision on whether `<name>` is a change target holds.
2. **Recorded `## Repository scope`**: keeps its role and evidence unless current code contradicts a
   `dependency` row. Never add a new `target` from code alone.
3. **Target from the item**: the item names the repo or describes behaviour owned solely by it.
4. **Dependency from code or registry**: a target's code calls the repo or the registry notes the
   dependency.
5. **Open**: the item points at the repo without settling whether it changes it — surface the open
   question (`target | dependency | unrelated`) with your recommendation.
6. Otherwise `unrelated`.

### 5. Availability and return

Mark each linked repo `Available: yes` when it exists with matching remote (or unknown remote), else
`Available: no (<reason>)` with `Effect:` (`blocks implementation` for a `target`, `evidence gap`
for a `dependency`, `none` for `unrelated`). List unavailable targets under `Blocking:`.

Return the bindings in the format of [bindings.md](bindings.md), home first and linked repos in
pointer order.
