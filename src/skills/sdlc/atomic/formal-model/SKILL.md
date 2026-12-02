---
name: formal-model
description: "Draft and check a formal model of a design that involves concurrency, distributed state, a protocol or a state machine: in TLA+ unless the repo names another tool, each invariant as one plain sentence with the harm it prevents, the check's scope, any counterexample told as steps in the code's words, and an acceptance criterion per invariant for a property test. Use when a design needs its invariants checked, or as the modelling step of an unattended run."
---

# Formal model

Model the part of a design whose invariants tests can't cover well (concurrency, distributed state, a
protocol, a state machine), check the model, and report what it shows in words a reviewer reads without
knowing the modelling language. The model is a means: what the caller takes away is the invariants, the
check's result and scope, and the criteria the invariants add. The skill never asks anyone anything and
never asks which tool: the `tool` input names it, and TLA+ without one.

## Inputs

- **`item`** (required): the path of what is being designed: an issue, a PRD, a slice, a reproduction
  report or a decisions file.
- **`area-notes`** (optional): the path of the area notes `survey-area` wrote: where reading the code
  starts.
- **`tool`** (optional): the value of the `Formal model:` line in the repo's katana block, naming the
  modelling tool. TLA+ when absent.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never
infers one.

## Outputs

- **`output`** (required): the path the [report](#report) is written to.
- **`model`** (required): a directory for the model's files: the specification and the checker's
  configuration, written there and nowhere else, so the checker's own output stays inside it too.

The skill writes its ports only when it ends `done`, and overwrites a file already at a port's path,
leaving the directory's other files alone. After any other result, every port's path is as the caller
left it. It writes no other file.

## Results

The skill ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`, whether the check passed or found a counterexample: the report is the
  record, and the caller decides what a counterexample means for the design.
- `decision needed`: never. The tool comes from `tool` or the TLA+ default, and the bounds are chosen by
  the rules below and stated in the report's scope.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable, or no `output` or `model` was passed.
  - `output overwrites <input>`: a port is the path of one of the inputs.
  - `no checker for <tool>`: the tool's checker is not installed (for TLA+, TLC or Apalache). The reason
    names the command that installs it.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails: a missing required input, `output` or `model`; a
port that is one of the inputs; no checker for the tool on this machine.

### 2. Draft

Read `item` and the code it touches, then draft the model in `tool`, else TLA+: the state, the actions
that change it, and the invariants. Keep only the state the invariants need. Tie each part of the model
to the code a reviewer can open: each variable to the field or table it stands for, each action to the
function or handler that performs it.

### 3. Check

Run the checker on the model, with the smallest bounds that still exercise every action more than once
(two processes, three messages, …). A passing check is a pass within those bounds; a failing one gives a
trace.

Done when the checker has run to the end and its result is known.

### 4. Write

Write the [report](#report) to `output`. Then `done: <output>`.

## Report

- **Invariants**: each as one plain sentence with the harm it prevents ("No two workers hold the same
  job, so no job is charged twice"), and the part of the model and the code a reviewer can open behind
  it.
- **Result**: `pass`, or `counterexample`.
- **Counterexample**, when there is one: the trace told as a short sequence of steps in the code's words
  ("Worker A claims job 7; the lease expires; worker B claims job 7; A commits"), never as the checker's
  state dump.
- **Scope**: the bounds and assumptions, and what it leaves out. A pass covers the model, not the
  system.
- **Criteria**: an acceptance criterion for each invariant, in EARS, to be covered by a property test at
  the item's seam.
