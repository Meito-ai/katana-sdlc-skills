---
name: check-ready
description: "Check whether a backlog item is ready to build: an issue, an epic one session can build, or a trivial change described in text. Use when asked whether an item is ready."
---

# Check ready

Decide whether one item can be built now, and how: as an **issue**, as an **epic built as an issue**,
or as a **trivial** change. Anything else ends `blocked`, naming either where the item belongs instead
or what it is missing. For a bug, it also says whether a person must review the spec before it is
published, and why. The skill reads the inputs and returns one report, naming what is missing and
leaving completing the item to its caller.

## Inputs

- **`item`** (required): inline text or file path of the item: an issue or an epic as fetched (title,
  body, labels, comments), or free text describing a change.
- **`prd`** (optional): inline text or file path of the epic's PRD: an issue's parent PRD, or an epic's
  own.
- **`blockers`** (optional): inline text or file path listing the item's blockers, one per line:
  `<id>: <state>`, where the state is `open` or `closed`.
- **`ignore-blockers`** (optional): the ids of blockers not to block on, comma-separated, such as a
  blocker whose branch the change stacks on.
- **`label-map`** (optional): `<katana name>=<label>,…`, when the repo names `needs-info`,
  `needs-tech-design` and `needs-ui-design` otherwise.
- **`decisions`** (optional): inline text or file path with one `<question> -> <answer> (<who answered>)`
  line per settled answer (last line for a question holds; `(provisional)` holds until a person answers;
  normalized published Markdown: unwrap one code fence, unescape `\` before punctuation). Any other
  non-blank line ends `blocked: decisions is malformed`.
- **`area-notes`** (optional): inline text or file path of the area notes `survey-area` wrote: the
  knowledge base, code and tests in the area.
- **`reproduction`** (optional): inline text or file path of the reproduction report `reproduce-bug`
  wrote.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

Returns the readiness report inline by default.

- **`output`** (optional): path to write the readiness report instead of returning inline.

When `output` is passed, writes it only on `done`, overwriting any file there, and no other file.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: returns the readiness report inline and ends `done`, or writes it to `output` and ends
  `done: <output>`. The report's first line is `ready: issue`, `ready: epic-as-issue` or
  `ready: trivial`. Then `Bug: yes` or `Bug: no` (a `Severity:` line or a `bug` label). After
  `Bug: yes` only, `Spec review: required (<reasons>)` or `Spec review: not required`: whether a person
  reviews the spec before it is published ([step 6](#6-spec-review)). Then the reason in one line: for
  an epic, why one session can finish it; for a trivial change, why it touches no behaviour.
- `decision needed`: none. Each judgment is made by the rules below and stated as the report's reason
  or the blocked reason.
- `blocked`: `blocked: <reason>`, one of:
  - `blocked: slice first (<what makes it too big>)`: an epic or an issue one fresh session cannot finish.
  - `blocked: needs spec`: free text that is neither trivial nor a bug report, or an epic labelled
    `needs-tech-design`.
  - `blocked: needs reproduction`: free text that reports a bug.
  - `blocked: open blocker <id>`: a blocker is still open, and not in `ignore-blockers`.
  - `blocked: placeholder in criteria`: a placeholder under `## Acceptance criteria` (an epic's
    `## Requirements`).
  - `blocked: needs-info`: the item carries the `needs-info` label.
  - `blocked: needs ui design`: an issue carries the `needs-ui-design` label: a designer has not yet
    attached the design and removed it.
  - `blocked: unconfirmed current behaviour`: its `## Current behaviour` is headed plain `Unconfirmed:`
    (without a named person's go-ahead).
  - `blocked: decisions is malformed`: a line of `decisions` is not an answer line.
  - `blocked: missing <input>`, or `output overwrites <input>` when `output` matches an input file path.

## Steps

### 1. Kind

Sort the item: an **issue** (the template's sections), an **epic with no children** (the `Epic` label
or an attached PRD), or **free text**. Only free text can be trivial.

### 2. Trivial text

Free text is **trivial** when the change it describes is a typo, formatting, a comment, a dependency
bump, or a docs-only edit, and touches no behaviour, contract, state, observability or architecture:
`ready: trivial`. Free text that reports something broken is `blocked: needs reproduction`; any other
free text is `blocked: needs spec`.

### 3. One session

An epic labelled `needs-tech-design` is `blocked: needs spec`. Otherwise, for an epic with no children or an
issue, judge whether one fresh session can finish it end to end and verify it, from its requirements or
criteria and its seams: one demoable slice, decisions at one seam, and work one session can hold. When it
cannot, end `blocked: slice first (<what makes it too big>)`, naming the separate areas, seams or criteria
groups it spans, such as `(4 separate areas: export, sign-in, notifications, data migration)`.

An issue that fits stays `ready: issue`: several criteria at one seam are one slice, and length alone
is no reason to slice. An epic that fits is `ready: epic-as-issue`: the PRD's requirements are its
criteria, the PRD's seams its testing seams, and the card's success measures are judged after release
rather than by the build.

An epic labelled `needs-ui-design` does not block slicing: only an epic that would be built as one issue
takes step 4's `blocked: needs ui design`, since that is a build.

### 4. Blockers and UI design

Read `blockers`: each blocker still `open` blocks, except those in `ignore-blockers`. The first one ends
the run `blocked: open blocker <id>`.

An issue labelled `needs-ui-design` (or an epic about to be `ready: epic-as-issue`) ends the run `blocked: needs ui design`:
the build waits for the designer, who attaches the design and removes the label.

### 5. Criteria

The criteria are complete when there is no placeholder under `## Acceptance criteria` (an epic's
`## Requirements`), no `needs-info` label, and no `## Current behaviour` headed plain `Unconfirmed:`. A
heading of `Unconfirmed (go-ahead: <who>, <date>):` (with or without backslash escapes before punctuation)
from a named person — never `provisional`, `implementer` or another agent — is buildable and passes this check; plain
`Unconfirmed:` still blocks. The first gate that fails ends the run with its blocked reason. A placeholder
is `[add …]`, with or without backslash escapes: published Markdown stores `[add bound]` as
`\[add bound\]`, and both block. Design placeholders and `needs-tech-design` on an issue do not block:
settling the design comes after readiness.

### 6. Spec review

Only after `Bug: yes`. Spec review is **required** for each reason that holds, named in the parentheses
and separated by `; `:

- `provisional: <question>`, for each question in `decisions` whose last line is `(provisional)`: a
  recommendation no person has confirmed yet.
- `expected behaviour unsourced`, when the behaviour the fix is held to is backed by neither the report,
  the docs nor the tests. The report is the reporter's own words: the report the item quotes or its
  `## Sources` cites, and the expected output in `reproduction`. The item's drafted sections do not back
  themselves. The docs and the tests are what `area-notes` read: a glossary term, a recorded decision,
  a test or an already-works match that states that behaviour; without `area-notes`, only the report
  can back it. A `(provisional)` answer backs nothing.

When no reason holds, `Spec review: not required`.

### 7. Emit

Return the report inline and end `done`, or write it to `output` and end `done: <output>`. Spec review
reasons stay inside the `Spec review:` parentheses: nothing follows the report but the result line.
