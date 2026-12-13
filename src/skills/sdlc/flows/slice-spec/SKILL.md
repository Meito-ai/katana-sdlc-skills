---
name: slice-spec
description: "Slice an epic into tracer-bullet issues, each sized for one agent session, published as the epic's sub-issues. Use when asked to break an epic, spec or plan into issues."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/to-tickets"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Slice spec

Break an epic into tracer-bullet **tickets** (each declaring blockers and covered requirements) without
editing the epic's card or PRD. Atomic skills draft and score; this flow owns tracker I/O and the quiz.

## Requirements

- **`survey-area`, `draft-slices`, `draft-spec`, `draft-design`, `wsjf`**, and **`issue-tracker`**
  ([contract](../issue-tracker/SKILL.md), operations in bold). Verify each is deployed
  (`.claude/skills/<name>/` or `.agents/skills/<name>/`) before step 1; if missing, stop and name it with
  `/setup-katana-skills`.
- **In a factory repo** (its `AGENTS.md` carries the `<!-- factory-repo:start -->` marker): `resolve-workspace`,
  checked the same way. Without the marker the run needs no resolver and runs as before.
- **When installed:** `tech-design` for an epic with deferred design.

## Passing results

Keep short results inline in context (card, PRD, children, area notes, breakdown, `decisions`, label plans,
grounding reports) and pass every held input inline to each skill. Use a scratch dir `<tmp>`
(`mktemp -d "${TMPDIR:-/tmp}/katana-slice-spec.XXXXXX"`, created lazily, always deleted on exit including
early stops) only for file ports: `<tmp>/breakdown.md`, `<tmp>/ticket-<n>.md`, `<tmp>/design-<n>/`, and
`wsjf` JSON files.

Shared values when held: `area-notes`, `knowledge-base`, `label-map` (from `AGENTS.md`/`CLAUDE.md` or KB),
`verification-map` (the `Verification:` line under `### Implementation` in the katana block of
`AGENTS.md`, else `CLAUDE.md`; unset or `none` leaves it out and the steps run as without it),
`workspace` (step 2). Default routing: `done` advances; `blocked: <reason>` stops and reports. `decisions` holds
`<question> -> <answer> (<who answered>)` lines (caller's + quiz edits).

## 1. Gather epic

Use the given epic ref, `intake`'s handoff, or the epic in context (reuse context rather than re-fetching);
resolve the tracker adapter if not yet resolved. Check labels first: if `needs-tech-design` (via
`label-map`), stop and name `/tech-design <epic id>` for an Engineer to settle the design. If unavailable,
point to `/setup-katana-skills` to add it or `/build-up-spec <epic id>` for full refinement.

Keep caller's `area-notes` and `decisions`. Read card + comments (**Fetch an item**), PRD (**Epic PRD**,
or [no-prd.md](no-prd.md) if absent), and existing children (they count toward coverage; propose only new
tickets beside them). Done when design is agreed and card, PRD, and children are read.

## 2. Survey area

Unless the caller handed on `workspace`, and only when `AGENTS.md` carries the
`<!-- factory-repo:start -->` marker, run `resolve-workspace` (`item`=card and PRD, `scope`=the PRD's
`## Repository scope`, `decisions`) and keep its bindings as `workspace`. On `decision needed`, ask the
user once with its options and recommendation, append the answer and rerun.

Skip if caller handed on `area-notes`. Otherwise locate KB (`Knowledge base:` -> `AGENTS.md`/`CLAUDE.md`
-> `docs/` -> none, noting absence in report) and run `survey-area` (`item`=card,
`verification-map` when set, `workspace` when held).

## 3. Draft breakdown

Run `draft-slices` with card, PRD, children, `area-notes`, `decisions`, and `output=<tmp>/breakdown.md`.

## 4. Quiz user

Show `<tmp>/breakdown.md` as a numbered list — **Title**, **Blocked by**, **Covers** (`none (prefactoring)`
if none), **Seams** (new ones marked `(new)`), **What it delivers**, **Repos** (when present), **UI**
(`yes`/`no`) — plus the coverage table highlighting uncovered requirements and repos.

Ask:
- Granularity right (too coarse / too fine)?
- Blocking edges minimal and accurate?
- Any tickets to merge or split?
- Every `(new)` seam necessary?
- Every requirement covered, or explicitly left uncovered with a reason?
- Each slice's **Repos** right, and every `open:` scope line in the area notes settled?
- Each `(provisional)` line in `decisions`, such as a repo role `intake` recommended, confirmed or
  overridden? Show its options and recommendation.

Append answers to `decisions`, replacing each `(provisional)` line with the user's answer, and rerun
`draft-slices` until approved. Done when the user approves and
every requirement is covered or explicitly excluded; from here, ask nothing.

## 5. Write tickets

Append `Generate a formal model of this design? -> no (the epic's design is agreed)` to `decisions`. If
epic carries `needs-ui-design`, read [ui-design.md](ui-design.md). For each ticket `<n>`, run `draft-spec`
(`level=issue`, `slice`, `parent-prd`, `decisions`, `area-notes`, `label-map`,
`links=Epic: <epic link> · Spec: <PRD link>` or `Epic:` only without PRD, `current-labels=""`,
`available-labels` via **Labels**, `output=<tmp>/ticket-<n>.md`, `design=<tmp>/design-<n>/`). Done when
every ticket is drafted with each covered `R` cited (`AC2 (R5)`), false at start commit, and under an
approved seam.

## 6. Score tickets

Apply `wsjf`'s value test per breakdown (tasks keep `Inherits <epic>'s priority.`). For passing tickets,
**Search** open issues in `WSJF scope:` ([Tracker lines](../issue-tracker/SKILL.md#tracker-lines), default
epic's target), write `<tmp>/reference-items.json` and `<tmp>/targets.json`, and run `wsjf` once
(`level=issue`, today's date, `output=<tmp>/wsjf.json`). On `blocked: missing reference items`, note no
open issues and publish unscored.

## 7. Publish

No preview. Publish blockers first. If a ticket has placeholder criteria or an open choice in
`<tmp>/design-<n>/design.md`, label `needs-info` instead of `ready-for-agent`. Handle missing labels per
[labels.md](labels.md).

- **Create an item** per ticket (parent=epic, blockers, labels, WSJF block), then move per
  [moves.md](moves.md).
- Move the epic to `ready` per [moves.md](moves.md) once all tickets are published.
- Write any cold-start anchor WSJF blocks (**Update an item** via `wsjf`'s `upsert` script).
- If tracker is unreachable, return pasteable tickets with `Blocked by:` lines.

Report: ticket links, **Frontier**, `needs-info` tickets (with placeholders/open choices), failed moves
(item + state), grounding corrections, WSJF rankings (`callers.md` format + problems), and uncovered
requirements with reasons. Done when every ticket is published or handed back with the report.
