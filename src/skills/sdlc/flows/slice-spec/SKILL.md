---
name: slice-spec
description: "Slice an epic into tracer-bullet issues, each sized for one agent session, published as the epic's sub-issues. Use when asked to break an epic, spec or plan into issues."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/to-tickets"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Slice spec

Break an epic into tracer-bullet **tickets** (each declaring blockers and covered requirements), ordered
for execution and summarized in the epic's `## Execution plan` diagram without editing the epic's card,
WSJF or PRD. Atomic skills draft and score; this flow owns sizing, ordering, tracker I/O and the quiz.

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

## 3. Choose sizing and draft breakdown

After analysing the epic card, PRD (or provisional requirements), existing children and area notes,
recommend a **new-ticket count** and **granularity** (`fine`: smallest verifiable units; `balanced`:
group related work, default; `coarse`: fewest feasible one-session tickets) based on the uncovered
scope. Ask **once** for an optional positive whole-number maximum (applying only to **new** tickets;
omitted or `none` means no cap) and an optional granularity (defaults to `balanced` if omitted, for
this session only — never save preferences).

Validate the user's answer with `<skill-dir>/scripts/execution-plan.mjs sizing --granularity <value> --max-new <value>`.
If the maximum is invalid (not a positive whole number or omitted), explain why and ask for a
correction before drafting. Record the settled session preferences in `decisions` (`Slice granularity? -> <value> (user)`, `Maximum new tickets? -> <N|none> (user)`) and pass `decisions` on **every** `draft-slices` run.

Run `draft-slices` with card, PRD, children, `area-notes`, `decisions`, and `output=<tmp>/breakdown.md`.

## 4. Quiz user

Show `<tmp>/breakdown.md` (including `Sizing:`) as a numbered list — **Title**, **Blocked by**,
**Covers** (`none (prefactoring)` if none), **Seams** (new marked `(new)`), **What it delivers**,
**Repos** (when present), **UI** (`yes`/`no`), **Estimated ACs** — plus the coverage table
highlighting uncovered requirements and repos. Validate AC advisories with `node <skill-dir>/scripts/execution-plan.mjs ac-check` (stdin JSON
array: `estimatedAcs`; for 11 or more, `behaviors`, boolean `singleSessionVerifiable`,
`recommendation` (`"keep together"` or `"split"`), `splitProposal` with `title` and `criteria`
showing which criteria move to each, and `reason`; no warning at 10 or fewer; count alone never
forces a split).

Check cap feasibility on initial or revised breakdowns with
`node <skill-dir>/scripts/execution-plan.mjs sizing --granularity <value> --max-new <value> --proposed <new-count> --existing <existing-count>`
(add `--revised` after edits). If a requested limit makes a safe initial or revised breakdown
impossible, explain why and ask for a corrected maximum (or removal) or explicit approval of the
smallest feasible count before publication, leaving existing children unchanged.

Ask in this review (accept recommendations or adjust):
- Sizing, granularity and any 11+ AC warning (keep together or split)?
- Blocking edges minimal and accurate; any tickets to merge or split?
- Every `(new)` seam necessary?
- Every requirement covered (or excluded with reason), every slice independently verifiable in one
  session, and existing children unchanged?
- Slice **Repos**, `open:` scope lines and `(provisional)` decisions confirmed or overridden (showing
  options and recommendation)?

Append answers to `decisions` (replacing each `(provisional)` line and updating any sizing change —
last line for a question holds). Whenever the user adjusts granularity or maximum, re-validate with
`<skill-dir>/scripts/execution-plan.mjs sizing --granularity <value> --max-new <value>` before
rerunning `draft-slices`; if invalid, explain why and ask for a correction rather than calling
`draft-slices`. Rerun `draft-slices` until approved. Done when the user approves, any infeasible cap is
resolved or its smallest feasible count is explicitly approved, every requirement is covered or
explicitly excluded, every slice is independently verifiable in one session, and existing children
remain unchanged; from here, ask nothing.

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

## 7. Order and publish

No preview. On dependency errors, partial stops, reruns with partial children, or diagram drift, follow
[recovery.md](recovery.md).

1. **Order batch**: write `<tmp>/batch.json` (`existingChildren` + approved `tickets` with `ref`,
   `title`, `blockedBy`, numeric `wsjf` or `null`, and target `column` via [moves.md](moves.md)) and run
   `node <skill-dir>/scripts/execution-plan.mjs order --input <tmp>/batch.json`. Dependencies come
   first; among available tickets, scored entries sort by descending WSJF while unscored positions and
   ties stay in approved order; new batch titles receive `n/N ·` (`N` = this batch only). On cycle or
   unresolvable/ambiguous blockers, pause before writing per [recovery.md](recovery.md).
2. **Reconcile and create**: re-fetch live children (**Fetch an item**), write `<tmp>/reconcile.json`
   and run `node <skill-dir>/scripts/execution-plan.mjs reconcile --input <tmp>/reconcile.json`. Handle
   missing labels per [labels.md](labels.md). Keep pre-existing children untouched; for each pending
   ticket in publication order, **Create an item** (`prefixedTitle`, parent=epic, real blocker IDs,
   `needs-info` if `<tmp>/design-<n>/design.md` has placeholder criteria or open choices else
   `ready-for-agent`, WSJF block) and move per [moves.md](moves.md).
3. **Place in column**: group published batch tickets by column (`byColumn`) and place them in
   publication order within each column via **Move an item** where supported; if unavailable or it
   fails, keep the tickets and report the `n/N ·` numbering fallback.
4. **Refresh `## Execution plan`**: re-fetch the epic and all live published children (**Fetch an item**;
   published relations override any existing diagram), check drift (`node <skill-dir>/scripts/execution-plan.mjs validate --description <tmp>/epic.md --children <tmp>/children.json`),
   generate the updated description (`node <skill-dir>/scripts/execution-plan.mjs upsert --description <tmp>/epic.md --children <tmp>/children.json` —
   one Mermaid `flowchart LR` with real IDs, short titles, direct child dependencies, parallel
   independent tickets, inserted before `## WSJF` or `# Spec` else appended, replacing only
   `## Execution plan` on reruns), write via **Update an item**, write any cold-start anchor WSJF
   blocks (`wsjf` `upsert`), and move the epic to `ready` per [moves.md](moves.md). If tracker is
   unreachable, return pasteable tickets in execution order with `n/N ·` titles and `Blocked by:` lines.

Report: ticket links (in execution order), column placement result (or numbering fallback),
`## Execution plan` status (created/refreshed/drift fixed), completed and pending work if stopped
partway, **Frontier**, `needs-info` tickets (with placeholders/open choices), failed moves (item +
state), grounding corrections, WSJF rankings (`callers.md` format + problems), and uncovered
requirements with reasons. Done when every ticket is published and the plan is refreshed, or handed back
with the report.
