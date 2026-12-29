---
name: build-up-spec
description: "Shape an idea, a backlog item or nothing into an epic with a PRD or a single issue: survey, grill, draft EARS requirements, frame the outcome, optionally score WSJF, publish. Design can be deferred."
disable-model-invocation: true
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-from: "https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage; https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-license: "MIT, Matt Pocock, see LICENSE-mattpocock-skills; MIT, Matt Pocock, see LICENSE-mattpocock-skills"
---

# Build up spec

One session publishes one item — either an **epic** (card + PRD per
[templates](../draft-spec/templates.md), ready to slice or build whole) or an **issue**
([issue-template](../draft-spec/issue-template.md)) — for one **feature** (product, tech, or
compliance); any additional item requires its own explicit grilling approval per
[branches.md](branches.md). Bugs belong to `/bug-intake <report>`. Ground every statement in a
source; mark gaps as placeholders.

Ask the user only in grilling (step 4), at the preview before publication and about a duplicate
(steps 2 and 8), and once after publishing a ready epic that is to be sliced: now or later.

## Requirements

- Upstream from `mattpocock/skills` >= v1.3.2 (declared in `apm.yml`): **`grilling`**.
- Katana skills: **`survey-area`, `draft-spec`, `tech-design`, `outcome-framing`,
  `slice-spec`**, and **`issue-tracker`** ([contract](../issue-tracker/SKILL.md), operations in
  bold).
- **In a factory repo** (`<!-- factory-repo:start -->` in `AGENTS.md`): **`resolve-workspace`**.
- **When installed:** `ux-design` (in-session UX critique and handoff), `wsjf` (optional priority
  scoring), `bug-intake` (if [restate.md](restate.md) detects a bug report).

## 1. Read input

Resolve the tracker adapter per `issue-tracker`.

- **Free text**: idea to shape.
- **Nothing**: after `intake` in this conversation, take the request or tracker item it routed; otherwise skip
  `survey-area` and step 3; open grilling on the problem.
- **Tracker item** (id/URL): refine in place per [refining.md](refining.md).
- **URL or file**: fetch a URL page or read the local file as a cited `## Sources` reference.

A user-named level (`issue` or `epic`) is step 4's starting assumption.

## 2. Survey area

When `intake` or `bug-intake` handed over findings, use them:

- **A finished search from this conversation**, with the request and target unchanged: run no tracker **Search**
  in this step, not even with better terms or to double-check. Step 8 searches again.
- **Area notes**: run no `survey-area`.

Then refresh only what [restate.md](restate.md#findings-handed-over) lists as out of date. Gather whatever was
not handed over:

- Locate the knowledge base (`Knowledge base:` -> `AGENTS.md`/`CLAUDE.md` -> `docs/` -> none).
- In a factory repo, run `resolve-workspace` (queueing any open target role question for grilling round 1).
- Run `survey-area` with the input and workspace.
- **Search** open items for duplicates and candidate parent epics.

Either way, handle matches per [duplicates.md](duplicates.md), note a missing knowledge base in the preview, and
queue any `open:` repository scope notes and provisional assumptions for round 1. If `Backlog:` is absent, queue
target selection (**List targets**) for round 1.

## 3. Restate

Restate as an idea per [restate.md](restate.md) (routes bugs per its rules) and present it at the
start of grilling round 1.

## 4. Grill

Run `grilling` starting with step 3's restatement plus queued questions, formatted per
[interview.md](interview.md) (one `Q` sequence from round 1 through design).

Settle scope, requirements, expected behaviour, and the recovery walk in [branches.md](branches.md)
first. Resolve UX timing independently per [ux-design.md](ux-design.md) — even when engineering
work is routine — and use `tech-design` per [deferred.md](deferred.md) to check whether any open
technical decision is significant before asking about technical design timing or choices. Cover the
remaining [branches](branches.md), then settle the **level** (an issue failing the value test in
[issue-template.md](../draft-spec/issue-template.md) is a **task** and needs a parent epic) and,
for an epic, its **slicing** in a last round of its own ([epic.md](epic.md)). If the user decides
not to do the work, follow [wontfix.md](wontfix.md).
Done when grilling's frontier is empty, the user has confirmed the level, UX timing is settled per
[ux-design.md](ux-design.md), any immediate significant technical design has explicit approval per
[deferred.md](deferred.md), and for an epic the user has chosen how to slice it or to decide later.

## 5. Draft item

Fetch target **Labels** and run `draft-spec` at the settled level ([epic.md](epic.md) for epics; for
issues pass parent `links` and **Epic PRD** if chosen), passing settled decisions, restatement, area
notes, sources, ADRs, UX state (none, already approved link and revision, PD-approved handoff, or
deferred open UX questions, draft reference, and `needs-ui-design`), and technical design state
(routine agent-drafted seams, approved `tech-design` output, or deferred placeholders).

## 6. Frame outcome

- **Epic**: run `outcome-framing` per [epic.md](epic.md).
- **Issue**: confirm parent epic (chosen in grilling, or none; required for tasks).

## 7. Priority and WSJF

Tasks skip scoring and record `Inherits <epic>'s priority.` per
[issue-template.md](../draft-spec/issue-template.md). For an eligible (non-task) item, when `wsjf`
is installed: **Search** open items at the draft's level in `WSJF scope:` (else target) and run
`wsjf` (if no reference items exist, report and leave unscored). When `wsjf` is absent, skip
reference search, scoring, and new score writes, preserving any existing `## WSJF` block on
updates.

## 8. Preview and publish

1. **Duplicate re-check**: run a fresh **Search** for every item to be written and handle any match per
   [duplicates.md](duplicates.md).
2. **Preview** per [preview.md](preview.md) and ask `Approve publication?` (_edit_ routes per
   [edits.md](edits.md)). Defer all tracker writes (creating or updating items, creating missing
   labels, comments, and state moves) until explicit product approval.
3. **Last duplicate check**: once approved, right before the first write, run another fresh **Search**. Handle
   any match per [duplicates.md](duplicates.md) before writing anything else. If the search fails, treat the
   tracker as unreachable.
4. **Write** only after product approval (and design approval when settling significant design now):
   create approved missing labels (**Labels**), **Create an item** or **Update an item**
   incrementally ([refining.md](refining.md); epic PRD per [epic.md](epic.md); amend parent PRD via
   **Epic PRD**; plus any separate item explicitly approved in grilling and listed in the preview),
   move per [moves.md](moves.md), and when `wsjf` ran, embed the WSJF block and write any approved
   cold-start anchor blocks via `wsjf` `upsert` + **Update an item**. If the tracker is unreachable, return
   pasteable text.
5. **Hand off**: report the link or unsaved text. If UX is deferred or awaiting PD approval, name
   the ticket and, when `ux-design` is installed, suggest `/ux-design <id>` without launching it
   automatically. If technical design is deferred, suggest `/tech-design <id>` (or settling during
   `/implement-issue <id>` for an issue); when both are deferred, name both (resolving either
   preserves the other gate) and stop. Hand a ready epic on per [epic.md](epic.md).
