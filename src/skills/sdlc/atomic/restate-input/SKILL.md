---
name: restate-input
description: "Restate raw input as a sourced problem: an idea as who has the problem, what happens today, why it matters and its type (product, tech or compliance); a bug report as its steps, expected and actual behaviour and environment. Every statement is sourced or a placeholder, and input of the wrong kind is refused. Use before shaping an idea or a bug report, or as the intake step of an unattended run."
---

# Restate input

Turn what someone wrote (an idea, a backlog item, a bug report) into a **restatement**: the same
content, laid out so the next step can check it line by line. Every statement is **sourced**, from the
input, a source passed in or the area notes, or is a **placeholder** (`[add baseline]`,
`[add version]`, …) for a gap. The restatement adds no fact of its own.

The skill reads files and writes one. It never asks anyone anything: whoever calls it shows the
restatement to the person who can strike a wrong line.

The restatement of a bug report as steps, expected, actual and environment is adapted from the `triage`
skill of `mattpocock/skills` at `f3fc5632` ([licence](LICENSE-mattpocock-skills)).

## Inputs

- **`input`** (required): the path of a file holding the input: free text, or an item's title,
  description and comments.
- **`kind`** (required): `idea` or `bug`: what the caller expects the input to be.
- **`sources`** (optional): the paths of the documents the input points to (a log, a stack trace, a
  support thread, a page the caller fetched). Their facts count as sourced.
- **`area-notes`** (optional): the path of the area notes `survey-area` wrote.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never
infers one.

## Outputs

- **`output`** (required): the path the restatement is written to.

The skill writes its port only when it ends `done`, and overwrites a file already at its path. After any
other result, the port's path is as the caller left it. It writes no other file.

## Results

The skill ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`.
- `decision needed`: never. A fact the input leaves open becomes a placeholder, and a type the input
  does not settle is written as open, with its question, for the caller to settle with its person.
- `blocked`: `blocked: <reason>`:
  - `blocked: not a feature`: `kind` is `idea` but the input reports something broken: something that worked, or
    should work, and doesn't.
  - `blocked: not a bug`: `kind` is `bug` but the input asks for a new feature or an improvement.
  - `missing <input>`, `kind is malformed` (neither `idea` nor `bug`), or `output overwrites <input>`
    when `output` is the path of one of the inputs.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails: a missing required input or `output`; a `kind`
other than `idea` or `bug`; a port that is one of the inputs.

### 2. Kind

Read the input and every source. A **bug** is something that worked, or should work, and doesn't. A
feature request or an improvement is not a bug. Input of the other kind ends the run: a bug given as an
idea is `blocked: not a feature`, a feature given as a bug `blocked: not a bug`.

### 3. Restate

Lay the input out as the [restatement](#restatement) of its kind. Every statement in it is sourced,
with its source named, or is a placeholder.

### 4. Write

Write the restatement to `output`. Then `done: <output>`.

## Restatement

### An idea

- **Problem**: who has it, what happens today, and why it matters.
- **Type**: product, tech or compliance, with a one-line rationale, by step 1 (Type) of
  `outcome-framing`'s decision tree. When the input does not answer a node, write the type as
  `open: <the node's question>`.
- **Facts**: each fact derived, with its source.
- **Gaps**: each gap, as a placeholder.

### A bug

**Steps**, **Expected**, **Actual** and **Environment** (version, platform, data, account), each
statement sourced or a placeholder.
