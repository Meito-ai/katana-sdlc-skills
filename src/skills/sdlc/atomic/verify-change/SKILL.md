---
name: verify-change
description: "Verify a committed change: record repository checks and configured mutation testing, collect optional end-to-end evidence, or run only end-to-end verification. Use when a branch needs a commit-stamped verification report."
---

# Verify Change

Write a report for one committed change. The report records outcomes for the caller to route.

## Inputs

- **`mode`** (optional): `combined` (default) runs scripted checks and configured mutation testing,
  and collects E2E evidence when requested. `e2e-only` runs only E2E and requires `evidence` and
  `criteria`.
- **`criteria`** (optional; required with `evidence`): inline text or file path with one criterion per
  list item, each starting with its ID (e.g. `AC1`).
- **`base`** (optional): ref for the mutation diff, defaulting to the repo's default branch.
- **`checks-report`** (optional): path of a previous scripted verification report. In combined mode,
  reuse current results and run only missing or stale commands. In E2E-only mode, include the scripted
  results verbatim if the report is current and clean. An E2E-only call needs no scripted report.
- **`previous-evidence`** (optional; requires `evidence`): path of a prior E2E report for selecting
  scenarios in a recheck. Resolve its commit in this checkout.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): caller-chosen report path.
- **`evidence`** (optional): caller-chosen directory enabling E2E collection.

Writes its ports only on `done`, overwriting any file there and no other file. Writes one artifact per
exercised criterion into `evidence`, creating the directory if needed. The report names the artifacts
it uses. Keep caller files out of tracked code.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>` with the report, including any failures or gaps.
- `decision needed`: none. The mode, criteria and repo commands determine the run.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: required binding absent or unreadable.
  - `output overwrites <input>`: a port matches an input path, or an evidence artifact would replace
    an input or the report.
  - `invalid mode`: mode unknown, or `previous-evidence` without `evidence`.
  - `missing Checks line`: no nonempty `Checks:` in combined mode.
  - `uncommitted changes`: working tree is dirty outside caller ports at entry, or HEAD or the
    working tree changed during E2E.
  - `checks report is stale`: E2E-only was given a checks report whose commit differs from HEAD or
    whose scripted runs changed the working tree.

## Steps

### 1. Pin the change

Check required bindings, port collisions and mode. Read the katana `### Implementation` block in
`AGENTS.md` / `CLAUDE.md`: `Checks:` lists required lint, typecheck, build and test commands,
`Mutation:` configures mutation testing, and `E2E:` configures a scripted scenario run. An optional
command set to `none` is absent. Only combined mode requires `Checks:`.

Require clean `git status --porcelain` apart from passed file and directory ports. Record
`git rev-parse HEAD`. Refuse to stamp a different HEAD if it changes during the run.

### 2. Scripted checks and mutation

In combined mode, run the required commands in order from the repo root. With `checks-report`,
pass the exact commands as a JSON array on stdin to
`node <skill-dir>/scripts/check-plan.mjs --previous <checks-report>`, where `<skill-dir>` is this
skill's directory. Keep rows containing `exit` (including failures), and run each command whose row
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
```

Write one command per row, escape literal pipes as `\|`, and omit the failures subsection when empty.
Without configured mutation use `Surviving mutants: not recorded`. With failed mutation execution
record the exit code and diagnostic in its section. Use the full commit stamp above all results.
