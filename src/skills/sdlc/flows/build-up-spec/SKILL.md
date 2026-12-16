---
name: build-up-spec
description: "Shape an idea, a backlog item or nothing into an epic with a PRD or an agent-sized issue: survey, grill, draft EARS requirements, frame the outcome, score WSJF, publish. The design can be deferred."
disable-model-invocation: true
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-from: "https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage; https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-license: "MIT, Matt Pocock, see LICENSE-mattpocock-skills; MIT, Matt Pocock, see LICENSE-mattpocock-skills"
---

# Build up spec

One session publishes one item — either an **epic** (card + PRD per
[templates](../draft-spec/templates.md), then sliced by `slice-spec`) or an agent-sized **issue**
([issue-template](../draft-spec/issue-template.md)) — for one **feature** (product, tech, or compliance);
any additional item requires its own explicit grilling approval per [branches.md](branches.md). Bugs belong
to `/bug-intake <report>`. Ground every statement in a source; mark gaps as placeholders.

Atomic skills run each step; this flow asks the user only in grilling (step 4), at the preview (step 8),
and once after publishing a ready epic whether to slice it now.

## Requirements

- **`grilling`** from `mattpocock/skills` >= v1.3.2 (declared in `apm.yml`; an existing repo pin overrides
  silently).
- **`survey-area`, `draft-spec`, `triage-tech-design`, `draft-design`, `outcome-framing`, `wsjf`, `slice-spec`**, and
  **`issue-tracker`** ([contract](../issue-tracker/SKILL.md), operations in bold).
- **In a factory repo** (its `AGENTS.md` carries the `<!-- factory-repo:start -->` marker): `resolve-workspace`,
  checked the same way. Without the marker the run needs no resolver and runs as before.
- **When installed:** `tech-design` for independent design after publication.
- **When installed:** `bug-intake` (checked only if a wrong-kind handoff triggers per
  [restate.md](restate.md)).

## Passing results

Keep short results inline in context (input, sources, restatement, area notes, `decisions`, label plans,
grounding reports) and pass every held input inline. Use a scratch dir `<tmp>`
(`mktemp -d "${TMPDIR:-/tmp}/katana-build-up-spec.XXXXXX"`, created lazily, always deleted on exit) only for
file ports (`draft-spec` `output`/`prd`/`design`, `draft-design` `model`, `outcome-framing` `output`, `wsjf` files). Hand-offs pass
context in conversation.

Shared values when held: `area-notes`, `restatement`, `sources`, `knowledge-base`, `label-map` (from
`AGENTS.md`/`CLAUDE.md` or KB), `verification-map` (the `Verification:` line under `### Implementation` in the katana block of
`AGENTS.md`, else `CLAUDE.md`; unset or `none` leaves it out and the steps run as without it),
`workspace` (step 2). Default routing: `done` advances; `blocked: <reason>` stops and reports.
`decisions` holds `<question> -> <answer> (<who answered>)` lines (including any handed on by `intake` or
`bug-intake`).

## 1. Read input

Verify every required skill above is deployed (`.claude/skills/<name>/` or `.agents/skills/<name>/`; if
missing, stop with its install command) and resolve the tracker adapter.

- **Free text**: idea to shape.
- **Nothing**: skip `survey-area` and step 3; open grilling on the problem.
- **Tracker item** (id/URL): refine in place per [refining.md](refining.md).
- **URL or file**: fetch URL page (leave file in place) as a cited `## Sources` reference.

A user-named level is step 4's starting assumption.

## 2. Survey area

Locate KB (`Knowledge base:` -> `AGENTS.md`/`CLAUDE.md` -> `docs/` -> none, noting absence in preview).
Unless the caller passed `workspace`, and only when `AGENTS.md` carries the `<!-- factory-repo:start -->`
marker, run `resolve-workspace` (`item`=input, `scope` from the item or its epic PRD when present,
`decisions`) and keep its bindings as `workspace`. On `decision needed`, append its recommendation as
`(provisional)`, rerun, and queue the question for grilling round 1; an answer that differs reruns
`resolve-workspace` and `survey-area`. Skip `survey-area` if caller passed `area-notes`; otherwise run
`survey-area` (`item`=input, `verification-map` when set, `workspace` when held). A reference supplied later
reruns it with that reference: reopen only the decisions it affects. Every `open:` line
under the notes' `## Repository scope` is a round-1 question too, and so is every `(provisional)` line the
caller handed on in `decisions`. **Search** open
items for duplicates and candidate parent epics per [duplicates.md](duplicates.md). If `Backlog:` is absent,
queue target selection (**List targets**) for grilling round 1.

## 3. Restate

Restate as an idea per [restate.md](restate.md) (routes bugs per its rules) and present it at the start of
grilling round 1 (any `open` type becomes a round-1 question).

## 4. Grill

Run `grilling` starting with step 3's restatement + all questions queued by steps 1–3, in the format,
numbering and reply rules of [interview.md](interview.md): one `Q` sequence from round 1 through design.
Append every settled answer to `decisions` (`<question> -> <answer> (<who answered>)`).
Settle scope, requirements, expected behaviour and the recovery walk in [branches.md](branches.md) first. Run `triage-tech-design` per
[deferred.md](deferred.md) before asking about design timing or technical choices.
Cover the applicable [branches](branches.md), settling level last (an issue failing `wsjf`'s value test
is a **task** and needs a parent epic). When design is significant and settled now, run `draft-design` first
and resolve its design round per [deferred.md](deferred.md). If the user decides not to do the work, follow
[wontfix.md](wontfix.md). Done when grilling's frontier is empty, the user has confirmed the level, and any
immediate significant design has explicit Engineer approval per [deferred.md](deferred.md).

## 5. Draft item

Use [deferred.md](deferred.md) to choose the design source. Fetch target **Labels** and
run `draft-spec` at the settled level ([epic.md](epic.md) for epics; for issues pass parent `links`
and **Epic PRD** as `parent-prd` if chosen). Pass `decisions`, `restatement`, `area-notes`, `sources`,
`adrs`, `label-map`, `type`, `current-labels`, `available-labels` and `output=<tmp>/draft.md`.
Supply exactly one design source: `design=<tmp>/design/` for a routine design (checking
`<tmp>/design/design.md` for missed significant gaps per [deferred.md](deferred.md)), the approved draft as
`design-context`, or `deferred=yes`.
On `blocked: invalid design context`, stop and identify the uncovered requirement. Return to
step 4 with corrected scope or evidence before retrying. Preserve earlier answers.

## 6. Frame outcome

- **Epic**: run `outcome-framing` per [epic.md](epic.md).
- **Issue**: confirm parent epic (chosen in grilling, or none; required for tasks).

## 7. Score WSJF

Tasks skip scoring (`Inherits <epic>'s priority.`). Otherwise **Search** open items at the draft's level in
`WSJF scope:` ([Tracker lines](../issue-tracker/SKILL.md#tracker-lines), else target), write
`<tmp>/reference-items.json` and `<tmp>/targets.json`, and run `wsjf` (`level`, today's date,
`output=<tmp>/wsjf.json`). On `blocked: missing reference items`, report and leave unscored.

## 8. Preview & publish

1. **Duplicate re-check**: run **Search** again and handle any match per [duplicates.md](duplicates.md).
2. **Preview** per [preview.md](preview.md) and ask `Approve publication?` (_edit_ routes per
   [edits.md](edits.md)).
3. **Write** only when `decisions` holds `Approve publication? -> yes` and, for a design settled now,
   `Approve design revision r<n>? -> yes` for the latest revision shown: **Create an item** or **Update an item** ([refining.md](refining.md);
   epic PRD per [epic.md](epic.md); amend parent PRD via **Epic PRD**; plus any separate item explicitly
   approved in grilling and listed in the preview), move per [moves.md](moves.md), embed WSJF block and
   write cold-start anchor blocks via `wsjf` `upsert` + **Update an item**. If tracker is unreachable,
   return pasteable text.
4. **Hand off**: report the link or unsaved text. For a published deferred item, suggest the
   next commands per [deferred.md](deferred.md) and stop. For an epic whose design is routine or approved,
   ask once whether to slice it now per [epic.md](epic.md).
