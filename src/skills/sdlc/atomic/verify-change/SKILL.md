---
name: verify-change
description: "Verify a committed change: record checks and mutation testing, collect end-to-end evidence, or run selected verification pack features without criteria. Use when a branch needs a commit-stamped verification report."
---

# Verify Change

Write a report for one committed change. The report records outcomes for the caller to route.

## Inputs

- **`mode`** (optional): `combined` (default) runs scripted checks and configured mutation testing,
  and collects E2E evidence when requested. `e2e-only` runs only E2E and requires `evidence` and
  `criteria`. `features-only` runs selected verification pack features against the running product
  without `criteria`, scripted checks, or mutation testing; it requires a readable pack, nonempty
  `features`, `output`, and `evidence`.
- **`criteria`** (optional; required with `evidence` in `combined` and `e2e-only`, forbidden in
  `features-only`): inline text or file path with one criterion per list item, each starting with
  its ID (e.g. `AC1` or `AC1 (R10)`).
- **`verification-map`** (optional): path to a verification pack directory following
  [pack-contract.md](pack-contract.md). Wins over the `Verification:` line under
  `### Implementation` in the katana block of `AGENTS.md` / `CLAUDE.md`. Absent or `none` means no
  pack. In `combined` and `e2e-only` with `evidence`, a resolved pack drives user-visible criteria
  and affected existing journeys, and the map is also read at `base` so a change cannot weaken its
  own expectations; absent or `none` leaves no-pack behavior unchanged.
- **`approvals`** (optional; forbidden in `features-only`): inline text or file paths with approved
  requirements and recorded design decisions (the issue, its PRD, ADRs). With `criteria`,
  these are the only sources that can authorize a removed or changed map expectation.
- **`features`** (optional; nonempty selection required in `features-only`, forbidden in other modes):
  comma-separated feature IDs from the pack index, or `all`.
- **`base`** (optional): ref for the mutation diff, the verification-map regression diff and the
  base map, defaulting to the repo's default branch.
- **`checks-report`** (optional; forbidden in `features-only`): path of a previous scripted
  verification report. In combined mode, reuse current results and run only missing or stale
  commands. In E2E-only mode, include the scripted results verbatim if the report is current and
  clean. An E2E-only call needs no scripted report.
- **`previous-evidence`** (optional; requires `evidence`, forbidden in `features-only`): path of a
  prior E2E report for selecting scenarios in a recheck. Resolve its commit in this checkout.
- **`handoff`** (optional; `e2e-only` only, without `base`): a build handoff's path, run
  per [modes/integrated.md](modes/integrated.md).
- **`participants`** (optional; `features-only`, or with `handoff`): inline text or file path, one
  `<name>@<revision>: <path>` line per code repo a product map spans
  ([pack-contract.md](pack-contract.md#product-maps)). Each is run at exactly that revision from a
  worktree of its own; a repository the map lists with no line is unavailable, and its cases are gaps.
- **`checkout`**, **`repo`**, **`checks`**, **`mutation`** (optional): the worktree where every git
  command, check and katana-block read runs (default: this repository's root); the name stamped as
  `Repo:`; inline or file commands that win over `Checks:` and `Mutation:`.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): caller-chosen report path.
- **`evidence`** (optional; required in `e2e-only` and `features-only`): caller-chosen directory
  enabling E2E or feature-pack evidence collection.

Writes its ports only on `done`, overwriting any file there and no other file. Writes one artifact per
exercised criterion or feature case into `evidence`, creating the directory if needed. The report
names the artifacts it uses. Keep caller files out of tracked code.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>` with the report, including any failures or gaps.
- `decision needed`: none. The mode, criteria, feature selection, and repo commands determine the run.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: required binding absent or unreadable.
  - `output overwrites <input>`: a port matches an input path, or an evidence artifact would replace
    an input or the report.
  - `invalid mode`: mode unknown, `previous-evidence` without `evidence`, `features` passed outside
    `features-only`, or `features-only` missing `evidence`, missing a readable or valid pack, given
    an omitted or empty `features` selection, or given `criteria`, `approvals`, `checks-report`, or
    `previous-evidence`; `participants` outside `features-only` without `handoff`; or `handoff`
    outside `e2e-only` or with `base`.
  - `handoff mismatch: <why>`: `checkout` is not at the map candidate, or a repo is not pinned at
    its handed-off revision.
  - `participants is malformed`: a line is not `<name>@<revision>: <path>`, or a name repeats.
  - `unknown participant <name>`: a `participants` name is absent from the pack's `## Repositories`, or from the `handoff`.
  - `unknown feature <id>`: a requested ID in `features` is absent from the pack index.
  - `invalid base <ref>`: the supplied `base` ref does not resolve to a merge-base with HEAD.
  - `missing Checks line`: no `checks` and no nonempty `Checks:` in combined mode.
  - `uncommitted changes`: working tree is dirty outside caller ports at entry, or HEAD, the
    working tree or a pinned participant changed during verification.
  - `checks report is stale`: E2E-only was given a checks report whose commit differs from HEAD or
    whose scripted runs changed the working tree.

## Steps

### 1. Pin the change

Check required bindings, port collisions and mode. Read the katana `### Implementation` block in
`AGENTS.md` / `CLAUDE.md`: `Checks:` lists required lint, typecheck, build and test commands,
`Mutation:` configures mutation testing, `E2E:` configures a scripted scenario run, and
`Verification:` names the default verification pack directory (see [pack-contract.md](pack-contract.md)).
An optional setting set to `none` is absent. Only combined mode requires `Checks:` or `checks`.

In `features-only`, follow [modes/features.md](modes/features.md) and skip Steps 2 and 3.
`handoff`: Steps 3-4 follow [modes/integrated.md](modes/integrated.md).

Require clean `git status --porcelain` apart from passed file and directory ports. Record
`git rev-parse HEAD`. Refuse to stamp a different HEAD if it changes during the run.

### 2. Scripted checks and mutation

In combined mode, run the required commands in order from the root of `checkout`. With `checks-report`,
pass the exact commands as a JSON array on stdin to
`node <skill-dir>/scripts/check-plan.mjs --previous <checks-report> [--repo <repo>]` from `checkout`,
where `<skill-dir>` is this skill's directory. Keep rows containing `exit` (including failures), and run each command whose row
only contains `command`. Copy the failure details for reused failures. Ignore the prior results
if the input cannot be read. Record exit and output for each failure, timeout or missing executable.
Keep going through the required checks unless the checkout changes. If tooling left changes, report
the files in `Checks left changes` and leave them alone. Treat that run's results as invalid for reuse.

For configured mutation testing follow [mutation.md](mutation.md). In E2E-only mode skip this entire step.
Copy the `Checks` and `Mutation` sections from a supplied current, clean `checks-report`; otherwise
write `Checks: skipped` and `Mutation: skipped` in those sections.

### 3. Evidence

With `evidence`, follow [evidence.md](evidence.md), even if no `Checks:` line is configured in E2E-only mode.
If combined mode's tooling dirtied the checkout, record a gap for each applicable criterion explaining
that the committed version could not be exercised. Without `evidence`, report `Evidence: off`.

### 4. Report

Write the report and finish with `done: <output>`.

```
# Verification report

Commit: <full sha of HEAD>
Branch: <branch name, or detached>
Base:   <base ref>
Repo: <repo, only when passed>
Worktree: <absolute path of checkout>

## Checks
| Command | Exit | Result |
|---|---|---|
| `<command>` | <code> | pass |
| `<command>` | <code> | fail |
Checks left changes: <files> | none

### Failures
<for each failing command: its command and the last lines of its output>

## Mutation
Mutation command: <exact configured command>
Mutation base: <full merge-base sha>
Mutation run: completed | failed
Surviving mutants: none | not recorded
<file>:<line> <the mutation>

## Evidence
Evidence: off | <evidence>
| Criterion | Result | Where |
|---|---|---|
| AC1 | evidence | `<evidence>/AC1.png` |
| AC2 | gap | <why it could not be exercised> |
| AC3 | not user-visible | |
| AC4 | fail | <observed mismatch and artifact> |
| Feature: orders-export/expired-session | fail | base expectation retained: assertion-changed not authorized · HTTP 200 · `<evidence>/orders-export--expired-session.txt` |
```

With a pack and `evidence`, take the pack header and rows from [evidence.md](evidence.md); without a
pack, keep this format.

Write one command per row, escape literal pipes in cells as `\|`, and omit the failures subsection when empty.
Without configured mutation use `Surviving mutants: not recorded`. With failed mutation execution
record the exit code and diagnostic in its section. Use the full commit stamp above all results.
