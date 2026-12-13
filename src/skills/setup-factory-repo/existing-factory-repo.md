# An existing factory repo

Read when the scanned folder already holds a likely factory repo, or this run is a rerun on one.

## Recognizing one

The marker decides: a repo whose `AGENTS.md` has the `<!-- factory-repo:start -->` block
(`factoryRepo: true` in the inventory) is the factory repo, whatever its directory or remote is
called, in a plain clone or a bare-clone container alike. Treat it as already adopted.

Without a marked repo, a repo is a candidate to adopt when its name matches `<org>-factory`, or
otherwise contains `factory` or `sdlc`, or its `apm.yml` `keywords:` lists `factory-repo`. Flag every
candidate in step 1's repo list instead of listing it as an ordinary chosen repo, and offer to adopt
it as the factory repo rather than creating a new one. A candidate becomes the factory repo only once
the user adopts it and its marker is written.

## Adopting

Adopting means: this run's step 4 writes into the candidate's own directory (its `apm.yml`,
`AGENTS.md`, skill folder) instead of a fresh `git init`. Everything else in step 1 through step 4
runs the same. The candidate's existing `<!-- factory-repo:start -->` block, if any, is replaced in
place by the new one; content outside the markers stays.

## Rerunning

A rerun starts from inside the factory repo itself, which is now one of the "chosen repos" at
inventory time -- the script sees it like any other sibling. Treat it as already adopted (skip the
new-or-adopted question). Pre-select every repo the inventory's `home.pointers` lists: the direct
pointer lines and those in the area files the block links, alike. Match each pointer to a scanned repo
by `remote`, not by path: a bare-clone container is one repo however many worktrees it holds, and a
repo cloned under another directory name is still the same repo (`foundAt`). Then let the user add or
drop repos from there. Step 2 re-scans every chosen repo including the factory repo itself, so a skill
or doc moved in by hand since the last run is still picked up as a duplicate or a repo-specific item
like any other.
