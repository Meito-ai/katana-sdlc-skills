# An existing factory repo

Read when the scanned folder already holds a likely factory repo, or this run is a rerun on one.

## Recognizing one

A repo is a candidate factory repo when any of these hold: its name matches `<org>-factory`, or
otherwise contains `factory` or `sdlc`; its `apm.yml` `keywords:` lists `factory-repo`; or its
`AGENTS.md` already has a `<!-- factory-repo:start -->` block. Flag every candidate in step 1's
repo list instead of listing it as an ordinary chosen repo, and offer to adopt it as the factory
repo rather than creating a new one.

## Adopting

Adopting means: this run's step 4 writes into the candidate's own directory (its `apm.yml`,
`AGENTS.md`, skill folder) instead of a fresh `git init`. Everything else in step 1 through step 4
runs the same. The candidate's existing `<!-- factory-repo:start -->` block, if any, is replaced in
place by the new one; content outside the markers stays.

## Rerunning

A rerun starts from inside the factory repo itself, which is now one of the "chosen repos" at
inventory time -- the script sees it like any other sibling. Treat it as already adopted (skip the
new-or-adopted question), pre-select the repos its current pointer block already lists, and let the
user add or drop repos from there. Step 2 re-scans every chosen repo including the factory repo
itself, so a skill or doc moved in by hand since the last run is still picked up as a duplicate or a
repo-specific item like any other.
