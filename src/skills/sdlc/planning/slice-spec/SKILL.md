---
name: slice-spec
description: "Slice an epic into the fewest issues worth releasing, or one per architectural boundary, review the breakdown, and publish them as sub-issues with an execution plan. Also changes the strategy of a sliced epic."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/to-tickets"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Slice spec

Break an epic into **tickets** by business value or by architecture, whichever **strategy** the user chose
([strategies.md](strategies.md)), each declaring blocking edges and covered requirements. Order them for
execution and summarize them in the epic's `## Execution plan` diagram. In the epic's own text, change only
that section, the card's `Slicing:` line and the PRD's rollout plan.

## Requirements

- **`survey-area`, `draft-spec`**, and **`issue-tracker`**
  ([contract](../issue-tracker/SKILL.md), operations in bold).
- **In a factory repo** (`<!-- factory-repo:start -->` in `AGENTS.md`): **`resolve-workspace`**.
- **When installed:** `wsjf` (optional priority scoring and tie-break ordering), `tech-design` (for
  an epic with deferred design).

## 1. Gather epic and survey

Resolve the tracker adapter if not already resolved. Check labels first: if the epic carries
`needs-tech-design`, stop and point to `/tech-design <epic id>` so an Engineer settles technical
design before slicing.

Read the epic card and comments (**Fetch an item**), its PRD (**Epic PRD**, or
[no-prd.md](no-prd.md) if absent), and existing children. When the user asks for another strategy on an epic
that has tickets, or its comments hold an unfinished `## Slicing change`, follow [changing.md](changing.md)
through the steps below. Otherwise existing children stay unchanged: propose only new slices beside them. They
count toward requirement coverage, except one closed without being built.

In a factory repo, run `resolve-workspace` unless already supplied. Skip `survey-area` if already
supplied by `intake` or `build-up-spec`; otherwise run `survey-area` on the epic card and PRD.

## 2. Settle the strategy and draft the breakdown

Resolve the strategy, toggle setting and toggle solution by [strategies.md](strategies.md). On `none`, draft
no tickets: offer to [record the epic as unsliced](strategies.md#record-the-choice), or to slice it by a
strategy the user picks.

Draft the breakdown:

- **Boundaries** follow value (vertical) or architecture (horizontal) as [strategies.md](strategies.md)
  says. `implement-issue` divides the work between agents later, so sessions, criteria counts and a target
  number of tickets have no say here.
- **Preparatory refactoring** goes into the first slice that needs it.
- **A codebase-wide mechanical change** (e.g., renaming a shared symbol or column) is the exception, staged as
  **expand-contract** slices: expand first, migrate callers in green batches blocked by expand, then
  contract once no caller remains.
- **Interacting operations** stay together when their ordering, retries and recovery must be verified as a
  sequence.
- **More than seven slices**, under any strategy: explain in the breakdown why the extra ones are worth their
  overhead, and say whether the epic covers several business capabilities and might be several epics.
- **Toggles**: plan them and the rollout plan by [toggles.md](toggles.md).
- **Each slice** lists **Title**, **Blocked by**, **Covers** (`R` IDs, or `none (staged change)`), **Seams**
  (new seams marked `(new)` with reason), **What it delivers**, **Value test** (`passes` vs `task` per
  [issue-template.md](../draft-spec/issue-template.md)), **Repos** (in a factory repo), **UI** (`yes`/`no`),
  and **Toggle** (when one is planned).
- **Coverage table**: every requirement and scope repo, each with the slice or existing ticket that covers it.

**One slice in total**, with no ticket kept beside it, needs no ticket: create none, say why, and offer to
record the epic as unsliced.

## 3. Review and approve the breakdown

Present the numbered breakdown, coverage table and rollout plan, and ask the user to confirm or edit:
- The strategy, where it came from, and any default used (another strategy means a new draft);
- Slices to merge or split, and the reasons for more than seven or for a split boundary;
- Minimal, accurate blocking edges and the necessity of every `(new)` seam;
- Full requirement/repo coverage (or explicit exclusions);
- Toggles, what is released together, and each removal condition;
- Any open repository scope questions or provisional assumptions;
- On an epic recorded as `Slicing: none`, that these tickets replace building it whole.

Revise until approved. Defer all tracker writes (creating labels, tickets, updates, and moves) until
the breakdown is approved; once approved, publish without another preview.

## 4. Draft and score tickets

If the epic carries `needs-ui-design`, follow [ui-design.md](ui-design.md). For each approved slice,
draft its ticket with `draft-spec` (citing covered `R` numbers like `AC2 (R5)`, excluding sibling
slices in `## Out of scope`, and covering each AC under an approved seam).

A ticket behind a toggle follows [toggles.md](toggles.md#tickets-behind-a-toggle).

Tasks record `Inherits <epic>'s priority.` per
[issue-template.md](../draft-spec/issue-template.md). For passing tickets, when `wsjf` is installed,
**Search** open issues in `WSJF scope:` (default epic's target) and run `wsjf` once at issue level
(if no reference items exist, publish unscored and note it). When `wsjf` is absent, skip reference
search, scoring, and new score writes.

## 5. Order and publish

On cycles, unresolved blockers, partial failures, or reruns with partial children, follow
[recovery.md](recovery.md).

1. **Order batch**: verify the dependency graph has no cycles and every blocker resolves cleanly.
   Order blockers before dependents; when `wsjf` scored tickets, sort scored unblocked tickets by
   descending WSJF while keeping unscored positions and ties in approved order (when `wsjf` is
   absent, follow dependencies and the approved order). Prefix new batch titles `n/N · <title>`
   (`N` = this batch only).
2. **Reconcile and create**: re-fetch all live children, open and closed (**Fetch an item**). Leave
   pre-existing children untouched, unless [changing.md](changing.md) replaces them; on a rerun match
   already-created tickets per [recovery.md](recovery.md) so none is duplicated. First record the
   strategy the breakdown was approved with ([strategies.md](strategies.md#record-the-choice)). Handle
   missing labels per [labels.md](labels.md). For each pending ticket in execution order, **Create an
   item** (`n/N ·` title, parent=epic, real blocker IDs, labels per `draft-spec`'s label plan:
   `needs-info` if placeholders or open choices remain, `needs-ui-design` on `UI: yes` slices of a
   `needs-ui-design` epic, and `ready-for-agent` only on eligible issues carrying none of `needs-info`,
   `needs-spec`, `needs-ui-design`, or `needs-tech-design`; WSJF block when scored) and move per
   [moves.md](moves.md).
3. **Place in column**: group published batch tickets by column and place them in publication order
   via **Move an item** where supported; otherwise keep them and report the `n/N ·` fallback.
4. **Refresh `## Execution plan`**: re-fetch the epic and all live published children. Render one
   `## Execution plan` Mermaid `flowchart LR` showing every child, except those closed without being
   built (real ID + short title), and direct child-to-child blocker edges (keeping independent children
   parallel), replacing an existing `## Execution plan` in place or inserting before `## WSJF` / `# Spec`
   (else appending), without altering the card, `## WSJF`, or the rest of `# Spec`. Write it and the
   rollout plan, with the real ticket IDs, via **Update an item**, write cold-start anchor WSJF blocks
   only once approved (`wsjf` `callers.md`), and move the epic to `ready` per [moves.md](moves.md). If the
   tracker is unreachable, return pasteable tickets in execution order with `n/N ·` titles and
   `Blocked by:` lines.

Report: ticket links in execution order, column placement (or numbering fallback), `## Execution
plan` status, strategy and rollout plan, **Frontier** (immediately unblocked tickets), tickets kept and
replaced by a change of strategy, any `needs-info` tickets, failed moves, WSJF rankings (when `wsjf` ran),
and any uncovered requirements with reasons.
