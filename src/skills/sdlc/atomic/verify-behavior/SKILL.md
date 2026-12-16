---
name: verify-behavior
description: "Verify a committed change's behavior in the running product: exercise criteria and affected map journeys, or selected map features, reusing current scripted results, and write a commit-stamped report. Use for independent runtime verification."
---

# Verify Behavior

The independent verifier's step. Observe the running product at pinned revisions and write one
[report](verification-report.md) for the caller to route. Scripted checks and mutation testing belong to
`check-change`: this skill copies their current results and never runs the suite.

Work only from the inputs below: pinned revisions, criteria, approved sources and reports. Ignore
commit-message claims and any implementer reasoning.

## Inputs

- **`criteria`** (required unless `features`; forbidden with `features`): inline text or file path with
  one criterion per list item, each starting with its ID (`AC1` or `AC1 (R10)`).
- **`checks-report`** (required with `criteria` unless `handoff`; forbidden with `features`): path of
  `check-change`'s report at this commit, or `none` when the caller has no scripted results.
- **`features`** (optional): comma-separated feature IDs from the pack index, or `all`, for a feature
  run per [modes/features.md](modes/features.md): no criteria, no scripted results.
- **`verification-map`** (optional): path to a verification pack directory following
  [pack-contract.md](pack-contract.md). Wins over the `Verification:` line under `### Implementation` in
  the katana block of `AGENTS.md` / `CLAUDE.md`. Absent or `none` means no pack. With `criteria`, a
  resolved pack drives user-visible criteria and affected existing journeys, and the map is also read
  at `base` so a change cannot weaken its own expectations.
- **`approvals`** (optional; forbidden with `features`): inline text or file paths with approved
  requirements and recorded design decisions (the issue, its PRD, ADRs). With `criteria`, these are the
  only sources that can authorize a removed or changed map expectation.
- **`base`** (optional; not with `handoff`): ref for the map regression diff and the base map,
  defaulting to the repo's default branch.
- **`previous-evidence`** (optional; forbidden with `features`): path of a prior report with evidence,
  for selecting what to recheck. Resolve its commit in this checkout.
- **`handoff`** (optional; with `criteria`, without `base`): a build handoff's path, run per
  [modes/integrated.md](modes/integrated.md). Its checks stand in for `checks-report`.
- **`participants`** (optional; with `features` or `handoff`): inline text or file path, one
  `<name>@<revision>: <path>` line per code repo a product map spans
  ([pack-contract.md](pack-contract.md#product-maps)). Each runs at exactly that revision from a worktree
  of its own; a repository the map lists with no line is unavailable, and its cases are gaps.
- **`checkout`**, **`repo`** (optional): the worktree where every git command, launch and katana-block
  read runs (default: this repository's root); the name stamped as `Repo:`.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): caller-chosen report path.
- **`evidence`** (required): caller-chosen directory for one artifact per exercised criterion or
  feature case, created if needed.

Writes its ports only on `done`, overwriting any file there and no other file. The report names the
artifacts it uses. Keep caller files out of tracked code.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>` with the report, including any failures or gaps.
- `decision needed`: none. The criteria or feature selection, the map and the approvals decide the run.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: required binding absent or unreadable.
  - `output overwrites <input>`: a port matches an input path, or an evidence artifact would replace
    an input or the report.
  - `invalid mode`: both or neither of `criteria` and `features`; `features` with `checks-report`,
    `approvals` or `previous-evidence`, or without a readable, valid pack or a nonempty selection;
    `participants` without `features` or `handoff`; or `handoff` with `base` or `features`.
  - `checks report is stale`: `checks-report` was stamped at another commit, or its scripted run
    changed the working tree. The caller repairs it with `check-change` in this checkout.
  - `handoff mismatch: <why>`: `checkout` is not at the map candidate, or a repo is not pinned at its
    handed-off revision.
  - `participants is malformed`: a line is not `<name>@<revision>: <path>`, or a name repeats.
  - `unknown participant <name>`: a `participants` name is absent from the pack's `## Repositories`, or
    from the `handoff`.
  - `unknown feature <id>`: a requested ID in `features` is absent from the pack index.
  - `invalid base <ref>`: `base` does not resolve to a merge-base with HEAD.
  - `uncommitted changes`: the working tree is dirty outside caller ports at entry, or HEAD, the
    working tree or a pinned participant changed during verification.

## Steps

### 1. Pin the change

Check required bindings, port collisions and the run's kind. Read the katana `### Implementation`
block in `AGENTS.md` / `CLAUDE.md` from `checkout`: `Verification:` names the default pack directory
and `E2E:` a scripted scenario run for fallback driving. An optional setting set to `none` is absent.
Require a clean `git status --porcelain` apart from passed ports, and record `git rev-parse HEAD`.
Refuse to stamp a different HEAD if it changes during the run.

With `features`, follow [modes/features.md](modes/features.md) and skip step 2. With `handoff`, steps
2-4 follow [modes/integrated.md](modes/integrated.md).

### 2. Scripted results

Never run the checks or mutation testing. Stamp-check `checks-report` against HEAD: when its `Commit:`
names HEAD and it records `Checks left changes: none`, copy its `Checks` and `Mutation` sections
verbatim; otherwise end `blocked: checks report is stale`. With `checks-report=none`, write
`Checks: skipped` and `Mutation: skipped`. Its failures stand in the report: the caller routes them.

### 3. Evidence

Follow [evidence.md](evidence.md) for every criterion. With `previous-evidence`, its recheck retries
every prior `fail`, `gap` and uncertain case and carries forward only confirmed unaffected passes
whose artifacts are still readable.

### 4. Report

Write the [report](verification-report.md), with the map lines and rows [evidence.md](evidence.md) names when a map
was driven, and finish with `done: <output>`.
