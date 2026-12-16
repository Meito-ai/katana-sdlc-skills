---
name: check-change
description: "Check a committed build: run the required commands, configured mutation testing and changed eval scenarios, reusing current results, and write a commit-stamped report. Use when an implementer hands off a build."
---

# Check Change

The implementer's verification step. Run the scripted work a build owes before an independent verifier
takes it: required checks, configured mutation testing and the build-time evals of the `E2E:` command.
Write one [report](verification-report.md) for the caller to route. Observing the running product belongs to
`verify-behavior`.

## Inputs

- **`base`** (optional): ref for the mutation diff, defaulting to the repo's default branch.
- **`checks`**, **`mutation`** (optional): inline text or file path of commands that win over the
  `Checks:` and `Mutation:` lines under `### Implementation` in the katana block of `AGENTS.md` /
  `CLAUDE.md`. An optional setting set to `none` is absent.
- **`checks-report`** (optional): path of an earlier report of this build. Reuse its current results,
  failures included, and run only missing or stale work.
- **`criteria`** (optional; required with `evidence`): inline text or file path, one criterion per list
  item, each starting with its ID (`AC1` or `AC1 (R10)`), that the build-time evals cover.
- **`checkout`** (optional): the worktree where every git command, check and katana-block read runs
  (default: this repository's root).
- **`repo`** (optional): the name stamped as `Repo:`.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): caller-chosen report path.
- **`evidence`** (optional): caller-chosen directory for the build-time eval artifacts, one per
  criterion or scenario. Without it the report says `Evidence: off`.

Writes its ports only on `done`, overwriting any file there, and no other file. Keep caller files out
of tracked code.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>` with the report, including any failures or gaps.
- `decision needed`: none. The commands and the report decide the run.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: required binding absent or unreadable, or `evidence` without `criteria`.
  - `output overwrites <input>`: a port matches an input path, or an artifact would replace an input
    or the report.
  - `missing Checks line`: no `checks` and no nonempty `Checks:`.
  - `invalid base <ref>`: the supplied `base` does not resolve to a merge-base with HEAD.
  - `uncommitted changes`: the working tree is dirty outside caller ports at entry, or HEAD changed
    during the run.

## Steps

### 1. Pin the build

Check required bindings and port collisions. Read the katana `### Implementation` block in
`AGENTS.md` / `CLAUDE.md` from `checkout`: `Checks:` lists the required lint, typecheck, build and test
commands, `Mutation:` configures mutation testing and `E2E:` the scripted scenario run. Require a
clean `git status --porcelain` apart from passed ports, and record `git rev-parse HEAD`. Refuse to stamp
a different HEAD if it changes during the run.

### 2. Scripted checks

Run the required commands in order from the root of `checkout`. With `checks-report`, pass the exact
commands as a JSON array on stdin to
`node <skill-dir>/scripts/check-plan.mjs --previous <checks-report> [--repo <repo>]` from `checkout`,
where `<skill-dir>` is this skill's directory. Keep each row that has `exit`, including failures, and
copy a reused failure's details; run each command whose row has only `command`. A report stamped at
another commit, or whose run changed the checkout, is reused for nothing. Ignore it if it cannot be read.

Record exit and output for each failure, timeout or missing executable, and keep going through the
required checks unless the checkout changes. If tooling left changes, list the files in `Checks left
changes`, leave them alone and treat this run's results as invalid for reuse.

### 3. Mutation

For configured mutation testing follow [mutation.md](mutation.md). Without it write
`Surviving mutants: not recorded`.

### 4. Build-time evals

Only with `criteria`, `evidence` and an `E2E:` command; otherwise write `Evidence: off`. If step 2 left
changes, record a `gap` row for each criterion: the committed build could not be exercised.

Run the `E2E:` command from `checkout` exactly as configured, with its own scenario selection; it
decides which scenarios are changed. Save its output in `evidence`. Reuse an eval row of
`checks-report` only when that report is reusable for step 2, the command is unchanged and its cited
artifact is readable; otherwise run it. For each criterion the run covers, record `evidence` with the
scenario and artifact, `fail` when the output shows an assertion mismatch, or `gap` naming the obstacle
(a budget block naming the plan's estimate, a harness error, a missing credential). A nonzero exit is a
`fail` only when its output demonstrates the mismatch. Name each scenario the run executed and its
result in `Where`.

Leave map journeys, browser or computer-use driving and approvals to `verify-behavior`.

### 5. Report

Confirm HEAD and a clean tree apart from ports, write the [report](verification-report.md) and finish with
`done: <output>`.
