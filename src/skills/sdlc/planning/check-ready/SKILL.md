---
name: check-ready
description: "Check whether a backlog item is ready to build, needs slicing, needs specification or reproduction, or has an open blocker or missing UX design."
---

# Check ready

Judge whether a work item can be built now — as a ready **issue**, an **epic built whole** without
child tickets, a **whole spec** whose child tickets are ready to deliver, or a **trivial** free-text
change — or name what is blocking it. Resolve Katana label names through any repo `label-map`
(case-insensitively).

## Checks

### 1. Kind, status, and trivial text

Sort the input into an **issue**, an **epic** (with or without children), or **free text**.

- A closed item or one carrying `wontfix` is **not ready: closed / wontfix**.
- Free text describing a typo, formatting, comment, dependency bump, or docs-only edit touching no
  behaviour, contract, state, or architecture is **ready: trivial**.
- Free text describing a small, clear change can go straight to `implement-issue`; free text that is
  ambiguous or broad needs `/build-up-spec`; free text reporting broken behaviour needs `/bug-intake`.

### 2. Slicing (epics only)

Size decides nothing here: `implement-issue` divides the work. The `Slicing:` line on an epic's card says how
that epic is delivered. A repo's saved default is not a choice for it.

- An epic carrying `needs-tech-design` needs `/tech-design` before it is sliced or built whole.
- An epic recorded as `Slicing: none` with no unstarted ticket open under it is built whole: **ready:
  epic-as-issue** once checks 3 and 4 pass. If it has tickets, name the requirements left to build, which no
  started or finished ticket covers (by its `Covers:` line, else its criteria), or say that none is left. A
  ticket is started when it is in progress or later, or a branch or PR carries its id; where the tracker has no
  such state, an assignee counts too. One closed without being built covers nothing.
- Any other epic without children is **not ready: slice first**. Say whether its strategy or only its tickets
  are missing, and name `/slice-spec <id>`, which settles both, or recording `Slicing: none` to have it built
  whole.
- Any other epic with children is delivered through them and is checked per child ticket: independent open
  children that pass checks 3 and 4 are ready for `implement-issue` (which reports blocked or not-ready
  children without moving or coding them and continues independent ready tickets); when every child is
  closed, nothing is left to build.

### 3. Blockers and UX design

- Any open blocker (not explicitly approved to stack on) blocks implementation: name the open
  blocker ID.
- An issue (or an epic built whole) carrying `needs-ui-design` blocks implementation until a Product
  Designer attaches the approved design (or publishes the handoff with `/ux-design`) and removes
  the label. (`needs-ui-design` does not block slicing an epic, where only `UI: yes` slices inherit
  the gate.) After `needs-ui-design` is removed, recheck every remaining gate (open blockers,
  `needs-tech-design`, `needs-info`, `needs-spec`, and slicing) before reporting ready.

### 4. Criteria and bug readiness

- Criteria are incomplete if any placeholder (`[add ...]`, escaped or unescaped) remains under
  `## Acceptance criteria` (or an epic's `## Requirements`), if the item carries `needs-info` or
  `needs-spec`, or if a bug's `## Current behaviour` is headed plain `Unconfirmed:`.
- `Unconfirmed (go-ahead: <who>, <date>):` from a named person (never an agent or provisional
  default) is buildable as long as expected behaviour is settled with no placeholders.
- Design placeholders (`[add key interfaces]`, `[add testing seams]`) and `needs-tech-design` on an
  issue do **not** block pickup when no other gate above fails: `implement-issue` resolves
  significant open design via `tech-design` before coding.

### 5. Bug spec review (bugs only)

For a bug (`Severity:` or `bug` label), report whether a person must review the spec before
publishing:

- **Required** when any provisional assumption remains unconfirmed by a person, or when expected
  behaviour is backed by neither the reporter's words/sources nor existing docs/tests in area notes.
- **Not required** when reproduction is confirmed (or has a named-person go-ahead), criteria have no
  placeholders, and expected behaviour is grounded.

## Report

Return a concise readiness summary stating:
- Verdict (`ready: issue`, `ready: epic-as-issue`, `ready: spec-graph`, `ready: trivial`, or
  `not ready: <reason>`),
- Whether it is a bug (`Bug: yes | no`) and, for bugs, `Spec review: required (<reasons>) | not required`,
- One-line explanation naming any blocker, missing gate, or slicing reason.
