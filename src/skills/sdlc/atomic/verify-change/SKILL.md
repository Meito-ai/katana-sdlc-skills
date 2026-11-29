---
name: verify-change
description: "Verify a committed change: run the repo's checks, mutation testing on the changed code when the repo records a command for it, and, when asked, collect e2e evidence for each acceptance criterion a user can see. Writes a verification report stamped with the commit it ran on. Use when a branch needs proof that it passes the repo's checks, or as the verification step of an unattended run."
---

# Verify Change

Run the repo's own checks against one commit and write down what happened: the **commit**, each
**check result**, the **surviving mutants** and, when evidence is on, each criterion's **evidence or gap**.
The report is a record, not a verdict: a failing check, a surviving mutant and a missing piece of
evidence are all recorded, and the run still ends `done`. Whoever reads the report decides what they mean.

The skill reads the repo and writes one report. It never edits code, never fixes a failing check and
never asks anyone anything.

## Inputs

- **`run-dir`** (required): the directory the caller passes for this skill's files. The skill writes
  `<run-dir>/verify-change/` and nothing else: the report and the evidence files.
- **`criteria`** (required): the path of a file holding the issue's acceptance criteria, one per list
  item, each starting with its id (`AC1`, `AC2`, ...). It decides which criteria need evidence; the
  checks and the mutation run do not read it.
- **`evidence`** (optional): `on` or `off`; `off` when absent. Only `on` collects e2e evidence.
- **`base`** (optional): the ref the change is measured from, to find the changed code for mutation
  testing. The repo's default branch when absent.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never
infers one.

## The repo's commands

They come from the katana block in `AGENTS.md` / `CLAUDE.md`, under `### Implementation`:

- `Checks:` the commands that must pass: typecheck, lint, tests, build. Required.
- `Mutation:` the mutation-testing command. Optional.
- `E2E:` the command that exercises the running app. Optional.

## Results

The skill ends with exactly one result, as the last line of its reply.

- `done`: `done: <run-dir>/verify-change/report.md`. The report holds the [report](#report), whatever
  the checks, the mutants and the evidence turned out to be.
- `decision needed`: never. Every choice the skill meets is settled by an input or by a line of the
  katana block, and what it cannot settle ends the run as `blocked`.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable.
  - `missing Checks line`: the katana block has no `Checks:` line.
  - `uncommitted changes`: the working tree is not clean.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails:

1. A required input is missing: `blocked: missing <input>`.
2. The katana block has no `Checks:` line, or the line is empty: `blocked: missing Checks line`. The
   skill never infers the checks from the manifests.
3. `git status --porcelain` lists anything, tracked or untracked, apart from the run directory itself:
   `blocked: uncommitted changes`. A report stamped with a commit says nothing about files the commit
   does not hold.

Then read the commit with `git rev-parse HEAD`. It is the commit every result in the report refers to.

Done when the commit is known and the three preconditions passed.

### 2. Checks

Run each command on the `Checks:` line, in the order written, from the repo root. A command runs to
the end even when an earlier one failed, so the report shows every failure at once. For each, record
the command, its exit code and the last lines of its output (enough to see why it failed).

A command that fails, times out or does not exist is a recorded result, never a reason to stop: the
run ends `done`.

After the last command, run `git status --porcelain` again. When a check changed files, record them in
the report as `Checks left changes`, and leave them alone: the report is still about `HEAD`.

Done when every command has a result.

### 3. Mutation

Skip this step when the katana block has no `Mutation:` line; the report says `Mutation: not recorded`.

Otherwise find the changed code: the files that differ between `base` and `HEAD`, with
`git diff --name-only <base>...HEAD`. Run the `Mutation:` command on them: substitute the paths for a
`{files}` placeholder in the command, or append them when it has none. Collect the **surviving mutants**
the command reports, each with its file, line and the mutation, and keep only those in the changed code.

A mutation command that fails to run is recorded the way a failing check is: its exit code and output,
and no mutants listed. Zero survivors is a result too: the report says `Surviving mutants: none`.

Done when the report can list the surviving mutants, or says why it cannot.

### 4. Evidence

Skip this step when `evidence` is not `on`; the report says `Evidence: off`.

Go through the criteria. A criterion is **user-visible** when a person using the running app can see
it hold or fail: a page, a message, a flow, an output a person reads. A criterion about internals, a
build, a log line or a data shape is not, and needs no evidence; list it as `not user-visible`.

For each user-visible criterion, collect one piece of e2e evidence: drive the running app through the
criterion and save what shows it, such as a screenshot or the output of the run, as
`<run-dir>/verify-change/evidence/<criterion id>.<ext>`.

- **With a tool:** when the harness has a browser tool or a computer-use tool, use it. It is the way to
  see the app as a person does.
- **Without one:** run the `E2E:` command and save its output as the evidence. When it covers several
  criteria, the same output is the evidence for each, and the report says which part shows which.

A criterion gets **no evidence** when the app cannot be started, the tool cannot reach what the
criterion describes, there is no tool and no `E2E:` line, or the command's output does not show the
criterion. Record it as a **gap**, with the reason. Never write evidence the run did not observe, and
never leave a user-visible criterion out of the report: it has evidence or a gap.

Missing evidence does not change the result. The run still ends `done`, gaps and all.

Done when every criterion is `evidence`, `gap` or `not user-visible`.

### 5. Report

Write the [report](#report) to `<run-dir>/verify-change/report.md` and end with
`done: <path>`.

## Report

```
# Verification report

Commit: <full sha of HEAD>
Branch: <branch name>
Base:   <base ref>

## Checks
| Command | Exit | Result |
|---|---|---|
| `<command>` | <code> | pass | fail |
Checks left changes: <files> | none

### Failures
<for each failing command: the command and the last lines of its output>   (omit when none failed)

## Mutation
Surviving mutants: none | not recorded
<file>:<line> <the mutation>    (one per surviving mutant)

## Evidence
Evidence: off | on
| Criterion | Result | Where |
|---|---|---|
| AC1 | evidence | `evidence/AC1.png` |
| AC2 | gap | <the reason> |
| AC3 | not user-visible | |
```

The commit line is the stamp: it is the first line of the report, so a reader comparing it with the
branch head sees at once whether the report is stale.
