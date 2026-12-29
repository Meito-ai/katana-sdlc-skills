---
name: draft-spec
description: "Draft an epic's card and PRD, or one issue, with EARS criteria, design sections and a label plan, every statement grounded against its source. Use when an item needs its spec written."
---

# Draft spec

Write one backlog item at the requested level:

- **`issue`**: one independently valuable outcome of any size, a task, or an approved slice of an epic
  ([issue-template.md](issue-template.md)), drafted from settled decisions or a bug reproduction.
- **`epic`**: more than one such outcome, as card + PRD ([templates.md](templates.md)); read
  [epic.md](epic.md).

Write criteria and requirements in [EARS](ears.md) (including its recovery walk). Ground every
statement in a source; mark gaps with placeholders (`[add bound]`, `[add baseline]`, …). Caller
publishes.

## Steps

### 1. Read context

Gather the settled scope, decisions, restatement, area notes, sources, ADRs, parent PRD (for a
slice), or bug reproduction ([bug.md](bug.md) and [severity.md](severity.md) when drafting a bug).
If updating an existing item, preserve existing `R` numbers and untouched sections.

### 2. Draft the body

- **Epic**: follow [epic.md](epic.md) and [templates.md](templates.md).
- **Issue**: fill [issue-template.md](issue-template.md) in glossary vocabulary from area notes:
  - Put the plain-language problem, who is affected, and intended outcome first under `## What to
    build` so the issue stands on its own without opening a parent spec.
  - For slices, append `· Covers: <Rs>` to the top link line, cite every covered `R` (`AC2 (R5)`),
    assign the next free `R` for newly uncovered behaviour (noting the PRD amendment), list excluded
    sibling slices under `## Out of scope`, and give the steps of a staged codebase-wide change `(guard)`
    criteria plus the observable unblocking change.
  - Carry `## Repository scope` per [scope.md](scope.md) whenever the inputs include one.

### 3. Record design sections

Apply the technical and UX design states supplied by the caller:

- **Technical — deferred**: write placeholders (`[add key interfaces]` or `[add implementation
  decisions]`, and `[add testing seams]`).
- **Technical — approved design** (from `tech-design`): include the approved
  interfaces/implementation decisions, testing seams, rollout notes, and proposed ADRs verbatim
  alongside the criteria.
- **Technical — routine** (no significant open decision): draft the routine interfaces and testing
  seams from existing prior art in the codebase, marking each added interface and seam
  `(agent-chosen; prior art: <what it follows>)`. Cover every issue AC except `Repo DoD` with a seam.
- **UX — approved handoff** (from `ux-design`): place the approved `### UX handoff` subsection in
  place under `## Sources` on a standalone issue or shared epic PRD (or cite the verified epic UX
  handoff link and revision under `## Sources` on an affected `UI: yes` slice without duplicating
  the handoff body).
- **UX — already approved external design**: cite the approved design link and exact revision under
  `## Sources`.
- **UX — deferred or awaiting PD approval**: record open UX design questions and any draft
  reference under `## Sources` (standalone issue) or `## Further notes` (epic PRD), and apply
  `needs-ui-design` in step 4.

### 4. Plan labels

Determine the incremental label change (`add`, `remove`, `missing` from target labels, respecting
any custom `label-map`, preserving existing label spelling case-insensitively, and keeping all
unrelated labels and type labels intact):

- **Epics**: add `Epic` (unless the tracker uses native epic types), `needs-tech-design` if deferred,
  `needs-ui-design` if UX design is needed, and the type label (`product`, `tech`, `compliance`).
  Add `ready-for-agent` only to an epic whose card records `Slicing: none`, with no unstarted ticket open
  under it, none of the waiting labels listed for issues and no `[add ...]` placeholder under
  `## Requirements`; otherwise remove it if present.
- **Issues**: add `needs-tech-design` if deferred, `needs-ui-design` if UX design is needed,
  `needs-info` if any `[add ...]` placeholder (escaped or unescaped) appears under
  `## Acceptance criteria` or a bug's reproduction is unconfirmed without a named-person go-ahead,
  `needs-spec` if scope or criteria remain incomplete, and the type label (`bug` for bugs; optional
  on standalone issues; omitted on epic slices). Apply `ready-for-agent` **only** to an eligible
  issue carrying none of `needs-tech-design`, `needs-ui-design`, `needs-info`, `needs-spec`, or
  `wontfix` (neither already present nor being added).
- **Remove contradictions**: `ready-for-agent` never sits beside `needs-tech-design`,
  `needs-ui-design`, `needs-info`, `needs-spec`, or `wontfix` — remove `ready-for-agent` when any
  of those labels applies, and remove `needs-tech-design`, `needs-info`, or `needs-spec` only when
  that gate is resolved (resolving one gate preserves any other open gate). **Only a designer
  removes `needs-ui-design`** — never remove it automatically.
- **Missing labels**: list any wanted label absent from the target's available labels so the caller
  can ask before creating them.

### 5. Ground and return

Re-read every statement against its source (especially current behaviour, constraints, and release
rules). Verify standalone issues make sense on their own with no invented requirements. Fix
misquotes and report any grounding corrections, open placeholders, PRD amendments, and the label
plan alongside the drafted spec.
