# Integrated run (`handoff`)

Verify one work item across repos: the combined product at exactly the revisions a build handoff names,
on a worker that may hold its checkouts at other paths. It runs with `criteria` and no `checks-report`. `checkout` is the home
repo detached at the handoff's map candidate, or any home checkout when the handoff has no `## Map`.
`participants` holds one line per repo at its handed-off revision, as
`node <skill-dir>/scripts/handoff.mjs resolve --handoff <handoff> --workspace <bindings>` prints them
on this worker. That `resolve` rejects a handoff whose target or revision this worker lacks, or whose
recorded commands differ from the ones this worker finds for a repo; the caller reruns those checks
first. Steps 1, 3 and 4 of [evidence.md](../evidence.md) apply with the changes below.

## 1. Plan and pin

Run evidence.md's planner with `--handoff <handoff> --participants <participants>` and no `--base`. A
nonzero exit ends with its line, such as `blocked: handoff mismatch: <why>` (the checkout is not at
the map candidate, or a changed repo is not pinned at its head or an unchanged one at its revision).

The plan reads the map at its own base and candidate (`baseSha`, `head`), whatever the code history.
`changedFiles` holds the home's map changes and each changed repo's diff as `<repo>:<path>`, and
`affected` selects journeys from both map versions by them. `participants.pinned` holds every repo
this run can start; `participants.unpinned` the ones it cannot, with why. Then run
`node <skill-dir>/scripts/feature-plan.mjs pin --participants <participants>` and run each runbook
command in its repo's pinned worktree, never in a developer's checkout.

## 2. Drive the combined product

- **With a map**, follow pack-backed evidence and [independent expectations](../evidence.md#3-independent-expectations):
  a case the candidate removes or weakens keeps its base expectation unless `criteria` or
  `approvals` authorize the change, and a violation is `fail`.
- **Without a map**, exercise every user-visible criterion by fallback driving against the product
  started from the pinned worktrees.
- **An unpinned repo** leaves each case or criterion that needs it a `gap`: name the repository, its
  reason, the affected journey and the attempted route.
- **A failure stands** when every repo's own checks passed: the handoff's checks prove each repo
  alone, never the combination.
- **Recheck.** With `previous-evidence`, `plan.recheck` also compares each participant's revision
  with the previous report's `## Participants`: a moved code or dependency revision reruns the
  journeys its diff touches, and a repo it cannot compare reruns every journey naming it.

Before the report, run `confirm` with `--pins <dir>`, then `release --pins <dir>`, as in
[modes/features.md](features.md#3-teardown-and-checkout-integrity).

## 3. Report

Stamp `Commit:` with the map candidate (the checkout's HEAD), then add `Handoff: <handoff>` and
`Map: <path> at <candidate>, base <base>`, or `Map: none`. Under `## Checks`, copy the handoff's
`Repo | Command | Exit | Result` rows with `Handoff checks: pass` or the rejected repos; under
`## Mutation`, each repo's mutation column. Add `## Participants` before `## Evidence`, so a failure
reads against the tested code, dependency and map revisions:

```
## Participants
| Repository | Role | Base | Revision | Checkout |
|---|---|---|---|---|
| shop-web | changed | <full sha> | <full sha> | pinned |
| payments | unchanged | | <full sha> | pinned |
| ledger | unchanged | | unavailable | not on disk |
| home | map | <full sha> | <full sha> | checkout |
```

Each `## Evidence` row ends `commit <candidate>`.
