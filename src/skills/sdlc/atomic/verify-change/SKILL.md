---
name: verify-change
description: "Verify a committed change: run the repo's checks and any recorded mutation testing, collect e2e evidence when asked, and write a stamped report. Use when a branch needs proof it passes its checks."
---

# Verify Change

Run the repo's own checks against one commit and write down what happened: the **commit**, each
**check result**, the **surviving mutants** and, when the caller passes an evidence directory, each
criterion's **evidence or gap**.
The report is a record, not a verdict: a failing check, a surviving mutant and a missing piece of
evidence are all recorded, and the run still ends `done`. Whoever reads the report decides what they mean.

The skill reads the repo and writes one report. A failing check is recorded, for whoever fixes it.

## Inputs

- **`criteria`** (optional; required when `evidence` is passed): inline text or path of a file holding
  the issue's acceptance criteria, one per list item, each starting with its id (`AC1`, `AC2`, ...). It
  decides which criteria need evidence; the checks and the mutation run do not read it.
- **`base`** (optional): the ref the change is measured from, to find the changed code for mutation
  testing. The repo's default branch when absent.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): the path the report is written to, chosen by the caller.
- **`evidence`** (optional): a directory for the e2e evidence. Passing it turns evidence on; without it,
  no evidence is collected.

Writes its ports only on `done`, overwriting any file there, and no other file. Into `evidence` it writes
one file per criterion, creating the directory when it is missing, overwriting a file of the same name
and leaving the others, whatever the directory already holds; the report names each file this run wrote.

## The repo's commands

They come from the katana block in `AGENTS.md` / `CLAUDE.md`, under `### Implementation`:

- `Checks:` the commands that must pass: typecheck, lint, tests, build. Required.
- `Mutation:` the mutation-testing command. Optional.
- `E2E:` the command that exercises the running app. Optional.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`. The report holds the [report](#report), whatever the checks, the mutants
  and the evidence turned out to be.
- `decision needed`: none. Every choice the skill meets is settled by an input or by a line of the
  katana block, and what it cannot settle ends the run as `blocked`.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: no `output` was passed, or `evidence` was passed without readable `criteria`.
  - `output overwrites <input>`: `output` or `evidence` is the path of an input file (`criteria`, when
    passed as a path).
  - `missing Checks line`: the katana block has no `Checks:` line.
  - `uncommitted changes`: the working tree is not clean.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails:

1. A required input is missing: `blocked: missing output` with no `output`, or `blocked: missing criteria`
   when `evidence` is passed without readable `criteria`.
2. `output` or `evidence` is the path of an input file (`criteria`, when passed as a path):
   `blocked: output overwrites <input>`.
3. The katana block has no `Checks:` line, or the line is empty: `blocked: missing Checks line`. The
   checks come from that line alone, whatever the manifests hold.
4. `git status --porcelain` lists anything, tracked or untracked, apart from the paths passed to the
   skill and anything inside a passed directory: `blocked: uncommitted changes`. A report stamped with
   a commit says nothing about files the commit does not hold. A caller may keep its files in the
   worktree.

Then read the commit with `git rev-parse HEAD`. It is the commit every result in the report refers to.

Done when the commit is known and the four preconditions passed.

### 2. Checks

Run each command on the `Checks:` line, in the order written, from the repo root. A command runs to
the end even when an earlier one failed, so the report shows every failure at once. For each, record
the command, its exit code and the last lines of its output (enough to see why it failed).

A command that fails, times out or does not exist is a recorded result, and the run goes on to end
`done`.

After the last command, run `git status --porcelain` again. When a check changed files, apart from the
paths passed to the skill and anything inside a passed directory, record them in the report as
`Checks left changes`, and leave them alone: the report is still about `HEAD`.

Done when every command has a result.

### 3. Mutation

Skip this step when the katana block has no `Mutation:` line; the report says `Mutation: not recorded`. Otherwise follow
[mutation.md](mutation.md).

### 4. Evidence

Skip this step when no `evidence` directory was passed; the report says `Evidence: off`. Otherwise follow
[evidence.md](evidence.md).

### 5. Report

Write the [report](#report) to `output` and end with `done: <output>`.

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
Evidence: off | <evidence>
| Criterion | Result | Where |
|---|---|---|
| AC1 | evidence | `<evidence>/AC1.png` |
| AC2 | gap | <the reason> |
| AC3 | not user-visible | |
```

The commit line is the stamp: it is the first line of the report, so a reader comparing it with the
branch head sees at once whether the report is stale.
