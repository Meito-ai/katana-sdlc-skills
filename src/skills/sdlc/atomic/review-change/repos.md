# Across repos

Applies when `handoff` is passed: one work item changed one or more linked repos and was verified
together. The handoff's `## Changed repos` gives each changed repo's base and head; `participants`
gives every repo's local path on this worker. Each section below overrides the matching step in
`SKILL.md`; with `since` as well, [re-review.md](re-review.md) applies per repo.

## 1. Preconditions

`base` is not used. In place of preconditions 4, 5 and 7, for each changed repo at its participant path:

1. No `participants` line for it: `blocked: missing participants`, naming the repo in the reply.
2. `git -C <path> status --porcelain` lists anything outside the passed paths: `blocked: uncommitted changes`.
3. `git -C <path> rev-parse HEAD` is not its handoff head: `blocked: <repo> is not at <head>`.
4. `git -C <path> diff <base>...<head>` is empty: `blocked: no changes`.

Then the stamp, which fails naming the repo the report tested at another revision:

```bash
node <skill-dir>/scripts/ledger.mjs stamp --report <verification> --handoff <handoff>
```

A failure ends `blocked: verification is stale`. With `since`, `since` is the previous round's
handoff: a repo's previous head must be an ancestor of its head, else `blocked: since is not in
history`. A repo absent from `since` is reviewed in full from its base. A changed participant or
counterpart revision is fresh evidence even when all previously changed repo heads are unchanged.

## 2. Gather

Per changed repo, capture `git -C <path> log --oneline <base>..<head>` and its changed files, named
`<repo>:<path>` so identical relative paths in two repos stay apart. Each repo's standards are the
shared `standards` and `adrs` (the home's, and the item's cross-repo ADRs) plus that repo's
`Instructions`, `Standards` and `ADRs` from `workspace`, resolved within its path. Unchanged
participants are counterparts, read at their pinned revisions and never reviewed as diffs.

## 3. Review

- **Standards**: one reviewer per changed repo, given that repo's diff and its standards only, so the
  shared decisions apply everywhere and a repo's own conventions judge only its own code.
- **Spec**: one reviewer over every diff together, assessing each changed interface against the
  issue, PRD, approved design and criteria, whichever repo it sits in.
- **Correctness**: one reviewer over every diff together, checking each shared contract the diffs
  touch per [contracts.md](contracts.md), each counterpart at its participant revision: a changed
  repo at its head, an unchanged one at its pinned revision. A provider and a consumer that each pass
  their own checks but disagree with each other are a finding.
- **Security**: one reviewer over every diff together, including affected trust boundaries between repos.

Each validator gets its candidate's repo, revision and path, and checks the code there.

## 6. Ledger

Every finding names its owning `repo`, the repo whose code the fix changes, and that repo's handoff
head as `revision`; `location` stays relative to that repo. For a contract mismatch, the owner is the
repo whose change broke the contract, unless the approved design says the other side adapts. Two
findings at the same relative path in different repos are two findings.

```json
{ "id": "F1", "axis": "Correctness", "severity": "Important", "decisionNeeded": false,
  "repo": "shop-web", "revision": "<full SHA>", "location": "src/api.mjs:3", "summary": "...",
  "evidence": "...", "status": "none", "reason": "", "verdict": "open", "round": 1 }
```

Stamp the coverage report with the verification report's `Commit:` and name each counterpart as
`<repo>@<revision>`.

## 7. Report

Under each axis, identify which repos and paths were examined and which had gaps. List findings by
owning repo, keeping the shared rule and cause visible when it spans multiple repos.
