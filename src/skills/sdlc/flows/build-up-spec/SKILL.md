---
name: build-up-spec
description: "Shape an idea, a backlog item or nothing into an epic with a PRD or an agent-sized issue: survey, grill, draft EARS requirements, frame the outcome, score WSJF, publish. The design can be deferred."
disable-model-invocation: true
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-from: "https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Build up spec

Shape one **feature** (product, tech, or compliance) into either an **epic** (card + PRD per
[templates](../draft-spec/templates.md), then sliced by `slice-spec`) or an agent-sized **issue**
([issue-template](../draft-spec/issue-template.md)). Bugs belong to `/bug-intake <report>`. Ground every
statement in a source; mark gaps as placeholders.

Atomic skills run each step; this flow asks the user only in grilling (step 4) and the preview (step 8).

## Requirements

- **`grilling`** from `mattpocock/skills` >= v1.3.2 (declared in `apm.yml`; an existing repo pin overrides
  silently).
- **`survey-area`, `draft-spec`, `draft-design`, `outcome-framing`, `wsjf`, `slice-spec`**, and
  **`issue-tracker`** ([contract](../issue-tracker/SKILL.md), operations in bold).
- **When installed:** `tech-design` for independent design after publication.
- **When installed:** `bug-intake` (checked only if a wrong-kind handoff triggers per
  [restate.md](restate.md)).

## Passing results

Keep short results inline in context (input, sources, restatement, area notes, `decisions`, label plans,
grounding reports) and pass every held input inline. Use a scratch dir `<tmp>`
(`mktemp -d "${TMPDIR:-/tmp}/katana-build-up-spec.XXXXXX"`, created lazily, always deleted on exit) only for
file ports (`draft-spec` `output`/`prd`/`design`, `outcome-framing` `output`, `wsjf` files). Hand-offs pass
context in conversation.

Shared values when held: `area-notes`, `restatement`, `sources`, `knowledge-base`, `label-map` (from
`AGENTS.md`/`CLAUDE.md` or KB). Default routing: `done` advances; `blocked: <reason>` stops and reports.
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

Locate KB (`Knowledge base:` -> `AGENTS.md`/`CLAUDE.md` -> `docs/` -> none, noting absence in preview). Skip
`survey-area` if caller passed `area-notes`; otherwise run `survey-area` (`item`=input). **Search** open
items (`Backlog:` target or all targets) for duplicates and candidate parent epics; handle per
[duplicates.md](duplicates.md). If `Backlog:` is absent, queue target selection (**List targets**) for
grilling round 1.

## 3. Restate

Restate as an idea per [restate.md](restate.md) (routes bugs per its rules) and present it at the start of
grilling round 1 (any `open` type becomes a round-1 question).

## 4. Grill

Run `grilling` starting with step 3's restatement + all questions queued by steps 1–3 (numbered, with
recommendations). Append every settled answer to `decisions` (`<question> -> <answer> (<who answered>)`).
Clarify scope and expected behaviour first. Run `draft-design` in `triage` mode per
[deferred.md](deferred.md) before asking about design timing or technical choices.
Cover the applicable [branches](branches.md), settling level last (an issue failing `wsjf`'s value test
is a **task** and needs a parent epic). If the user decides not to do the work, follow
[wontfix.md](wontfix.md). Done when grilling's frontier is empty and the user has confirmed the level.

## 5. Draft item

Fetch target **Labels** and run `draft-spec` at the settled level ([epic.md](epic.md) for epics; for issues,
pass parent `links` + **Epic PRD** as `parent-prd` if chosen), passing `decisions`, `restatement`,
`area-notes`, `sources`, `adrs`, `label-map`, `deferred` (`yes` only if deferred), `type`, `current-labels`,
`available-labels`, `output=<tmp>/draft.md`, and `design=<tmp>/design/` (unless deferred).
If a previously settled change now needs design (including a model question), return to step 4
with the new gap and updated criteria before proposing an answer. For other
`decision needed` results, hold the question for step 8's preview, append `<question> -> <option> (provisional)` to
`decisions`, rerun, and mark the draft provisional.

## 6. Frame outcome

- **Epic**: run `outcome-framing` per [epic.md](epic.md).
- **Issue**: confirm parent epic (chosen in grilling, or none; required for tasks).

## 7. Score WSJF

Tasks skip scoring (`Inherits <epic>'s priority.`). Otherwise **Search** open items at the draft's level in
`WSJF scope:` ([Tracker lines](../issue-tracker/SKILL.md#tracker-lines), else target), write
`<tmp>/reference-items.json` and `<tmp>/targets.json`, and run `wsjf` (`level`, today's date,
`output=<tmp>/wsjf.json`). On `blocked: missing reference items`, report and leave unscored.

## 8. Preview & publish

1. **Preview** per [preview.md](preview.md) and ask once: _publish / edit_ (edits route per
   [edits.md](edits.md)).
2. **Write** only after _publish_: **Create an item** or **Update an item** ([refining.md](refining.md);
   epic PRD per [epic.md](epic.md); amend parent PRD via **Epic PRD**), move per [moves.md](moves.md),
   embed WSJF block and write cold-start anchor blocks via `wsjf` `upsert` + **Update an item**. If tracker
   is unreachable, return pasteable text.
3. **Hand off**: report the link or unsaved text. For a published deferred item, suggest the
   next commands per [deferred.md](deferred.md) and stop. For an epic with settled design, proceed
   to `slice-spec` per [epic.md](epic.md).
