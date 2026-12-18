---
name: draft-slices
description: "Break an epic into tracer-bullet vertical slices sized for one fresh agent session, with blocking edges and requirement coverage. Use when an epic's breakdown is wanted as a draft."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/to-tickets"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Draft slices

Break an epic into **slices**: tracer-bullet vertical slices, each one a future issue. Each slice
declares the slices that **block** it and lists the epic's requirements it **covers**. The breakdown is
cheap on purpose: it names each slice and what it delivers, and leaves the tickets themselves to
`draft-spec`, so a change to the structure touches only the breakdown.

The skill reads its inputs and writes one file. Whoever calls it puts the breakdown in front of a person, and
passes their edits back in `decisions`.

## Inputs

Each input that holds text takes it inline or as the path of a file holding it.

- **`card`** (required): the epic's card.
- **`prd`** (optional): the epic's PRD. Without it, the skill drafts a numbered list of
  requirements from the card, used only to check coverage, and says so at the top of the breakdown.
- **`children`** (optional): the epic's existing children, each with its title
  and description. They count towards coverage, and the breakdown proposes only new slices beside them.
- **`area-notes`** (optional): the area notes `survey-area` returned: the code, the
  vocabulary, the recorded decisions and the prefactoring.
- **`decisions`** (optional): the settled answers, one line each:
  `<question> -> <answer> (<who answered>)`. Carries session-only sizing preferences (granularity:
  `fine`, `balanced` (default), or `coarse`; optional positive whole-number maximum for new slices, or
  `none` for no cap) and edits to an earlier breakdown (merge, split, a blocking edge, a requirement
  left uncovered with its reason), applied as given (last line for a question holds).
  Read as published Markdown: unwrap one code fence, and ignore a backslash before punctuation. Any
  other non-blank line ends `blocked: decisions is malformed`. An invalid granularity or non-positive
  / non-whole-number maximum ends `blocked: invalid sizing in decisions (<detail>)`.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): the path the [breakdown](#breakdown) is written to.

Writes its ports only on `done`, overwriting any file there, and no other file.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`, uncovered requirements included: each is listed for the caller's person to
  cover or leave uncovered.
- `decision needed`: none. A choice the inputs leave open (a seam no listed one reaches, a requirement
  no slice covers) is marked in the breakdown, where the caller's person settles it.
- `blocked`: `blocked: <reason>`: `missing <input>`, `decisions is malformed`,
  `invalid sizing in decisions (<detail>)`, or `output overwrites <input>` when `output` is the path
  of one of the inputs.

## Steps

### 1. Read

Read the card, the PRD's `## Requirements` (`R1`, `R2`, …), `## Repository scope` and `## Testing seams`
(the scope from the area notes when the PRD has none), the children and
what each already covers, the area notes and the decisions. Slice titles use the glossary's vocabulary
and respect the recorded decisions.

### 2. Slice

Apply the session-only sizing preferences from `decisions` (read nothing outside the inputs):

- **Granularity** (default `balanced` when omitted):
  - `fine` — smallest independently verifiable vertical units.
  - `balanced` — group closely related requirements into cohesive one-session slices (default).
  - `coarse` — fewest feasible one-session tickets that still stay independently verifiable.
- **Maximum new tickets** (optional): when given a positive whole number `M`, keep proposed **new**
  slices at or below `M`. Existing `children` stay unchanged and never count against `M`. Without a
  maximum (`none` or omitted), no cap applies.
- **Guard and infeasibility**: never drop requirements, merge unrelated areas into a multi-session
  ticket, break independent verifiability, or alter existing `children` to hit `coarse` or `M`. If
  `M` makes a safe initial or revised breakdown impossible, propose the **smallest feasible** count of
  new slices instead and record why `M` is infeasible in the breakdown's `Sizing:` header so the
  caller's person can correct `M` or approve the smallest feasible count while keeping existing
  children unchanged.
- **State lifecycles and AC-count advisory**: split independent behaviours with separate lifecycles
  and rules into separate slices; keep interacting operations together when ordering, retries and
  recovery must be assessed and tested as a sequence, keeping each slice independently verifiable in
  one implementation session. Estimate each slice's acceptance criteria count: emit no count warning
  at 10 or fewer, and flag 11 or more with the estimate, behaviours involved, whether one agent can
  build and verify them in one session, and a justified recommendation to keep together or a specific
  split showing which criteria move to each ticket. The count alone never forces a split.

Break the work into **tracer bullet** slices.

<vertical-slice-rules>

- Each slice cuts a narrow but COMPLETE path through every layer (schema, API, UI, tests): vertical, NOT a horizontal slice of one layer
- A completed slice is demoable or verifiable on its own
- Each slice is sized to fit in a single fresh context window
- Any prefactoring should be done first

</vertical-slice-rules>

Give each slice its **blocking edges**: the other slices that must complete before it can start. A slice
with no blockers can start immediately.

**Wide refactors are the exception to vertical slicing.** A **wide refactor** is one mechanical change
(rename a column, retype a shared symbol) whose **blast radius** fans across the whole codebase, so a
single edit breaks thousands of call sites at once and no vertical slice can land green. Sequence it as
**expand–contract** rather than as a tracer bullet. First expand: add the new form beside the old
so nothing breaks. Then migrate the call sites over in batches sized by blast radius (per package, per
directory), each batch its own slice blocked by the expand, keeping CI green batch to batch because the
old form still exists. Finally contract: delete the old form once no caller remains, in a slice blocked
by every migrate batch. When even the batches can't stay green alone, keep the sequence but let them
share an integration branch that all block a final integrate-and-verify slice; green is promised only
there.

### 3. Coverage, seams and value

- **Covers**: the requirements each slice implements. A prefactoring or expand slice covers none: it
  blocks the slices that do. Every requirement is covered by at least one slice, new or existing, unless
  `decisions` leaves it uncovered with a reason.
- **Seams**: where each slice's tests attach: the PRD's, taking the highest one that reaches the slice's
  behaviour. Propose a new seam only when no listed seam reaches it, and say why.
- **Value test**: `wsjf`'s value test, _if this shipped alone, would someone gain measurable value?_ A
  slice that fails it (prefactoring, an expand or migrate batch, a walking skeleton) is a **task**.
- **Repos**: only when a `## Repository scope` was read: the repos the slice touches, a subset of its
  rows. A `target` the slice only relies on is a `dependency` there. Every scope repo appears in at least
  one slice; one that appears in none is listed below the coverage table, like a requirement.
- **UI**: whether the slice changes what a person sees or operates (a screen, a form, a visual state):
  `yes`, otherwise `no`. A slice that touches only a service or a script is `no`.

### 4. Write

Write the [breakdown](#breakdown) to `output`. Then `done: <output>`.

## Breakdown

Open with a one-line `Sizing:` header:
`Sizing: granularity=<fine|balanced|coarse>, max-new=<N|none>, proposed=<count> new (<existing> existing unchanged)` — adding `; cap-infeasible: requested <N>, smallest feasible <count> — <reason>`
whenever a requested maximum cannot be met without breaking coverage, one-session verifiability, or
unchanged existing children.

Then a numbered list of the slices, blockers first. For each:

- **Title**: a short descriptive name.
- **Blocked by**: the slices that must complete first, or `none`.
- **Covers**: the requirements it implements, or `none (prefactoring)`.
- **Seams**: where its tests attach, each new seam marked `(new)` with why no listed seam reaches it.
- **What it delivers**: the end-to-end behaviour it makes work, the thing to demo when it is done.
- **Value test**: `passes`, or `task`.
- **Repos**: with a scope only, each repo with its role, written
  `**Repos**: shop-web (target), orders-api (target), payments (dependency)`.
- **UI**: `yes` or `no`, written `UI: yes` or `UI: no`.
- **Estimated ACs**: `<N>`. At 11 or more only, add **AC warning**: estimate, behaviours, one-session
  verifiable (`yes`/`no`), recommendation (`keep together` or specific split showing which criteria
  move to each ticket) and why; advisory only (no count warning at 10 or fewer).

Below the list, the coverage table (each requirement, and the slices and existing children that cover
it), then every requirement left uncovered, marked: an open question, or the reason `decisions` gave.
