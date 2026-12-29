---
name: slice-spec
description: "Slice an epic into tracer-bullet vertical issues sized for one agent session, review the dependency breakdown, and publish them as sub-issues with an execution plan diagram."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/to-tickets"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Slice spec

Break an epic into tracer-bullet vertical **tickets** (each declaring blocking edges and covered
requirements), ordered for execution and summarized in the epic's `## Execution plan` diagram
without editing the epic's card (except a `Slicing:` line it replaces), WSJF, or PRD.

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
[no-prd.md](no-prd.md) if absent), and existing children (existing children count toward requirement
coverage and stay unchanged; propose only new slices beside them).

In a factory repo, run `resolve-workspace` unless already supplied. Skip `survey-area` if already
supplied by `intake` or `build-up-spec`; otherwise run `survey-area` on the epic card and PRD.

## 2. Choose sizing and draft the breakdown

Recommend a **new-ticket count** and **granularity** (`fine`: smallest verifiable units; `balanced`:
cohesive one-session slices, default; `coarse`: fewest feasible one-session tickets) based on
uncovered scope. Ask **once** for an optional positive whole-number maximum for **new** tickets
(omitted or `none` means no cap) and optional granularity (session-only; never saved).

Draft the vertical breakdown following these rules:

- **Tracer-bullet vertical slices**: each slice cuts a narrow, complete path through every needed
  layer (schema, API, UI, tests), is independently demoable or verifiable, and fits in one fresh
  agent session. Put prefactoring first as a blocking slice.
- **Wide-refactor exception**: a mechanical change with codebase-wide blast radius (e.g., renaming a
  shared symbol/column) uses **expand–contract** slices instead: expand first, migrate callers in
  green batches blocked by expand, then contract once no caller remains.
- **State lifecycles**: split independent lifecycles into separate slices; keep interacting
  operations together when ordering, retries, and recovery must be verified as a sequence.
- **Cap guard**: never drop requirements, merge unrelated areas into a multi-session ticket, or
  alter existing children to hit a cap. If a requested cap is infeasible, present the smallest
  feasible count and explain why.
- **Coverage, seams, value, repos, UI, and AC estimate**: for each slice list **Title**, **Blocked
  by**, **Covers** (`R` IDs or `none (prefactoring)`), **Seams** (new seams marked `(new)` with
  reason), **What it delivers**, **Value test** (`passes` vs `task` per
  [issue-template.md](../draft-spec/issue-template.md)), **Repos** (in a
  factory repo), **UI** (`yes`/`no`), and **Estimated ACs** (for 11+ ACs, add an advisory note
  listing behaviours, one-session verifiability, and a justified `keep together` or split proposal;
  count alone never forces a split). Include a coverage table showing every requirement and scope
  repo.

## 3. Quiz and approve breakdown

Present the numbered breakdown and coverage table and ask the user to confirm or edit:
- Sizing, granularity, any infeasible cap, and any 11+ AC advisory;
- Minimal, accurate blocking edges and any merges or splits;
- Necessity of every `(new)` seam;
- Full requirement/repo coverage (or explicit exclusions) and one-session verifiability;
- Any open repository scope questions or provisional assumptions;
- On an epic recorded as `Slicing: none`, that these tickets replace building it whole.

Revise until approved. Defer all tracker writes (creating labels, tickets, updates, and moves) until
the breakdown is approved; once approved, publish without another preview.

## 4. Draft and score tickets

If the epic carries `needs-ui-design`, follow [ui-design.md](ui-design.md). For each approved slice,
draft its ticket with `draft-spec` (citing covered `R` numbers like `AC2 (R5)`, excluding sibling
slices in `## Out of scope`, and covering each AC under an approved seam).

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
   pre-existing children untouched; on a rerun match already-created tickets per [recovery.md](recovery.md)
   so none is duplicated. If the card records `Slicing: none`, first remove that line and the epic's
   `ready-for-agent`, so nobody builds it whole beside its tickets. Handle missing labels per
   [labels.md](labels.md). For each pending ticket in
   execution order, **Create an item** (`n/N ·` title, parent=epic, real blocker IDs, labels per
   `draft-spec`'s label plan: `needs-info` if placeholders or open choices remain, `needs-ui-design`
   on `UI: yes` slices of a `needs-ui-design` epic, and `ready-for-agent` only on eligible issues
   carrying none of `needs-info`, `needs-spec`, `needs-ui-design`, or `needs-tech-design`; WSJF
   block when scored) and move per [moves.md](moves.md).
3. **Place in column**: group published batch tickets by column and place them in publication order
   via **Move an item** where supported; otherwise keep them and report the `n/N ·` fallback.
4. **Refresh `## Execution plan`**: re-fetch the epic and all live published children. Render one
   `## Execution plan` Mermaid `flowchart LR` showing every live child (real ID + short title) and
   direct child-to-child blocker edges (keeping independent children parallel), replacing an
   existing `## Execution plan` in place or inserting before `## WSJF` / `# Spec` (else appending),
   without altering the card, `## WSJF`, or `# Spec`. Write via **Update an item**, write
   cold-start anchor WSJF blocks only once approved (`wsjf` `callers.md`), and move the epic to `ready` per
   [moves.md](moves.md). If the tracker is unreachable, return pasteable tickets in execution order
   with `n/N ·` titles and `Blocked by:` lines.

Report: ticket links in execution order, column placement (or numbering fallback), `## Execution
plan` status, **Frontier** (immediately unblocked tickets), any `needs-info` tickets, failed moves,
WSJF rankings (when `wsjf` ran), and any uncovered requirements with reasons.
