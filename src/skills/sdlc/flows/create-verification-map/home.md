# From a home repo

Read in step 1 when this flow runs from a home repo: its `AGENTS.md` has a
`<!-- factory-repo:start -->` block. One product map covers the product across the code repos under
`## Other Repos`. It is recorded in the home repo with its `Verification:` line, so the home repo's own
history holds the map's revisions. The code repos get no commit, no branch and no katana block, and
none of their checkouts changes: they are read and run at pinned revisions only.

## Step 1: the participants

Run `resolve-workspace` with `home` set to this repo and no `item`. Its bindings give every linked
repo's `Path`, `Default branch` and `Available` line.

- **Participants** are the available linked repos the product runs from or relies on at run time: a
  UI, a service, a CLI, a worker, a dependency a journey crosses even when no change touches it. The
  list is a settled fact step 3 states and the user may override.
- **An unavailable repo** stays out of the pins. When a surface needs it, its features keep their
  cases and name it under `## Known obstacles`; their cases end `gap`.
- **Pins.** For each participant, `git -C <Path> fetch`, then write one
  `<name>@<Default branch>: <Path>` line to `<run>/participants.txt`, `<run>` taken from the home repo.

`<repo>` is the home repo, and `<pack>` comes from its own pointer and location (step 2).

## Step 2: read the product

Read each participant at its default branch without a checkout: `git -C <Path> show <ref>:<file>`,
`git -C <Path> ls-tree -r <ref>` and `git -C <Path> grep -n <pattern> <ref>`. Beyond each surface's
fields, find how the surfaces connect: which service a UI calls, which setting points it at another,
which ports they use. The runbook can then start them together, in dependency order, each from
isolated data.

Write the map as a product map ([pack contract](../verify-behavior/pack-contract.md#product-maps)): a
`## Repositories` row per participant and per unavailable repo a feature needs, repository-qualified
references, and a repository named for every runbook command.

## Step 4: pin the participants

Add `--participants <run>/participants.txt` to `begin`. It resolves each line to the full revision of
its default branch and records both in `<run>/candidate.json`: `participants`, and `pins`, the same
lines at those revisions. On `blocked: participant <name>: <reason>`, drop it as unavailable or fix
the path, and begin again.

## Step 5: prove at the pins

Pass `participants=<pins>` to both `verify-behavior` calls. `check` also requires each report to pin
every participant at its recorded revision.

## Step 6: approve at unchanged pins

Show each participant with its revision, and each unavailable repo. Before `apply`, run
`git -C <Path> fetch` for each participant. On `blocked: nothing installed: participant <name> <ref>
moved`, a default branch moved after the proof: discard, begin again, apply
`<run>/closed-<n>/draft.patch` in the new candidate, then seal and prove it.

## Step 8: report

Name the participants with their revisions. The map commit is local, on the home repo's current
branch: push it and open the PR in the home repo.
