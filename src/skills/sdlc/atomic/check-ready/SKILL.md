---
name: check-ready
description: "Check whether a backlog item is ready to build: an issue with no open blocker and complete criteria, an epic one session can build as an issue, or a trivial change described in text. Ends done with a readiness report, or blocked naming what routes the item elsewhere or what is missing. Use before building an item, or as the readiness gate of an unattended run."
---

# Check ready

Decide whether one item can be built now, and how: as an **issue**, as an **epic built as an issue**,
or as a **trivial** change. Anything else ends `blocked`, naming either where the item belongs instead
or what it is missing. The skill reads files and writes one report. It never asks anyone anything, and
never fills in what is missing: completing an item is intake's work.

## Inputs

- **`item`** (required): the path of a file holding the item: an issue or an epic as fetched (title,
  body, labels, comments), or free text describing a change.
- **`prd`** (optional): the path of the epic's PRD: an issue's parent PRD, or an epic's own.
- **`blockers`** (optional): the path of a file listing the item's blockers, one per line:
  `<id>: <state>`, where the state is `open` or `closed`.
- **`ignore-blockers`** (optional): the ids of blockers not to block on, comma-separated, such as a
  blocker whose branch the change stacks on.
- **`label-map`** (optional): `<katana name>=<label>,…`, when the repo names `needs-info` and
  `needs-design` otherwise.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never
infers one.

## Outputs

- **`output`** (required): the path the readiness report is written to.

The skill writes its port only when it ends `done`, and overwrites a file already at its path. After any
other result, the port's path is as the caller left it. It writes no other file.

## Results

The skill ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`. The report's first line is `ready: issue`, `ready: epic-as-issue` or
  `ready: trivial`. Then `Bug: yes` or `Bug: no` (a `Severity:` line or a `bug` label), and the reason
  in one line: for an epic, why one session can finish it; for a trivial change, why it touches no
  behaviour.
- `decision needed`: never. Each judgment is made by the rules below and stated as the report's reason
  or the blocked reason.
- `blocked`: `blocked: <reason>`, one of:
  - `blocked: slice first`: an epic one fresh session cannot finish.
  - `blocked: needs spec`: free text that is neither trivial nor a bug report, or an epic labelled
    `needs-design`.
  - `blocked: needs reproduction`: free text that reports a bug.
  - `blocked: open blocker <id>`: a blocker is still open, and not in `ignore-blockers`.
  - `blocked: placeholder in criteria`: a placeholder under `## Acceptance criteria` (an epic's
    `## Requirements`).
  - `blocked: needs-info`: the item carries the `needs-info` label.
  - `blocked: unconfirmed current behaviour`: its `## Current behaviour` is headed `Unconfirmed:`.
  - `blocked: missing <input>`, or `output overwrites <input>` when `output` is one of the inputs.

## Steps

### 1. Kind

Sort the item: an **issue** (the template's sections), an **epic with no children** (the `Epic` label
or an attached PRD), or **free text**. An issue is never trivial.

### 2. Trivial text

Free text is **trivial** when the change it describes is a typo, formatting, a comment, a dependency
bump, or a docs-only edit, and touches no behaviour, contract, state, observability or architecture:
`ready: trivial`. Free text that reports something broken is `blocked: needs reproduction`; any other
free text is `blocked: needs spec`.

### 3. An epic with no children

An epic labelled `needs-design` is `blocked: needs spec`. Otherwise judge whether one fresh session can
finish it end to end and verify it, from its PRD's requirements and seams: one demoable slice, decisions
at one seam, and work one session can hold. When it can, it is `ready: epic-as-issue`: the PRD's
requirements are its criteria, the PRD's seams its testing seams, and the card's success measures are
judged after release rather than by the build. Otherwise `blocked: slice first`.

### 4. Blockers

Read `blockers`: each blocker still `open` blocks, except those in `ignore-blockers`. The first one ends
the run `blocked: open blocker <id>`.

### 5. Criteria

The criteria are complete when there is no placeholder under `## Acceptance criteria` (an epic's
`## Requirements`), no `needs-info` label, and no `## Current behaviour` headed `Unconfirmed:`. The
first that fails ends the run with its blocked reason. Design placeholders and `needs-design` on an
issue do not block: settling the design comes after readiness.

### 6. Write

Write the report to `output`. Then `done: <output>`.
