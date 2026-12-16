---
name: bug-intake
description: "Turn a bug report into an agent-sized issue: find duplicates, reproduce it, rate its severity, publish EARS criteria with their test seam. Asks for missing facts in one inquiry, or posts it as needs-info."
disable-model-invocation: true
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage; https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-license: "MIT, Matt Pocock, see LICENSE-mattpocock-skills; MIT, Matt Pocock, see LICENSE-mattpocock-skills"
---

# Bug intake

Turn a **bug report** (broken behaviour) into an agent-sized issue in `draft-spec`'s
[issue template](../draft-spec/issue-template.md) with [EARS](../draft-spec/ears.md) criteria. Intake stops
at **reproduction** (root cause and fix belong to the implementer). Feature requests belong to
`build-up-spec`.

Ground every statement in a source (report, reproduction, code, KB, or user answer); mark gaps with
placeholders (`[add version]`, …). Atomic skills run each step; this flow owns tracker I/O and the single
[inquiry](inquiry.md) (asked live per [interview.md](interview.md) when interactive, else posted as triage notes with `needs-info`). Answer
non-inquiry skill questions with their recommendation as `(provisional)` in `decisions` so the inquiry
confirms them.

## Requirements

- **`survey-area`, `reproduce-bug`, `draft-spec`, `draft-design`, `wsjf`, `check-ready`**, and
  **`issue-tracker`** ([contract](../issue-tracker/SKILL.md), operations in bold; resolve adapter before
  first call). Verify each is deployed (`.claude/skills/<name>/` or `.agents/skills/<name>/`) before step
  1; if missing, stop and name it with its install command.
- **In a factory repo** (its `AGENTS.md` carries the `<!-- factory-repo:start -->` marker): `resolve-workspace`,
  checked the same way. Without the marker the run needs no resolver and runs as before.
- **When installed:** `build-up-spec` (checked only if a wrong-kind handoff triggers per
  [restate.md](restate.md)).

## Passing results

Keep short results inline in context (report, sources, restatement, area notes, reproduction, triage notes,
`decisions`, label plans, grounding reports) and pass every held input inline. Use a scratch dir `<tmp>`
(`mktemp -d "${TMPDIR:-/tmp}/katana-bug-intake.XXXXXX"`, created lazily, always deleted on exit) only for
file ports (`draft-spec` `output`/`design`, `wsjf` files). Triage notes persist in the tracker for resume.

Shared values when held: `restatement`, `area-notes`, `reproduction`, `sources`, `knowledge-base`,
`label-map` (from `AGENTS.md`/`CLAUDE.md` or KB), `verification-map` (the `Verification:` line under `### Implementation` in the katana block of
`AGENTS.md`, else `CLAUDE.md`; unset or `none` leaves it out and the steps run as without it),
`workspace` (step 3). Default routing: `done` advances; `blocked: <reason>`
stops and reports. `decisions` holds `<question> -> <answer> (<who answered>)` lines (including any handed
on from `intake` or `build-up-spec`).

**Go-ahead rule**: only a named person — never `(provisional)`, `(implementer)` or another agent — can record
`Proceed without a confirmed reproduction? -> yes (<who answered>)` in `decisions`. With a valid go-ahead,
step 5 drafts `## Current behaviour` headed `Unconfirmed (go-ahead: <who>, <date>):` and publishes
`ready-for-agent` — still keeping `needs-info` whenever expected behaviour is a placeholder or another
spec-review gate stays open. Without a valid go-ahead, unconfirmed issues stay plain `Unconfirmed:` with
`needs-info`.

## 1. Read input

- **Free text**: the report.
- **Tracker item** (id/URL): update in place — **Fetch an item** (title, description, comments, labels,
  attachments). If it has `## Triage notes` comments, follow [resuming.md](resuming.md).
- **URL or file**: fetch URL page (leave file in place) as a cited source under `## Sources`.

## 2. Restate

Restate as a bug per [restate.md](restate.md) (routes features per its rules).

## 3. Survey area

Locate KB (`Knowledge base:` -> `AGENTS.md`/`CLAUDE.md` -> `docs/` -> none, noting absence in report).
Unless the caller handed on `workspace`, and only when `AGENTS.md` carries the `<!-- factory-repo:start -->`
marker, run `resolve-workspace` (`item`=restatement, `scope` from the tracker item when it has one,
`decisions`) and keep its bindings as `workspace`; on `decision needed`, append its recommendation as
`(provisional)` (the inquiry confirms it) and rerun. Each `open:` line under the notes' `## Repository
scope` joins `decisions` the same way, as `Is <repo> a change target of this item? -> dependency
(provisional)`. Skip `survey-area` if caller handed on `area-notes`;
otherwise run `survey-area` (`item`=restatement, `expected`=expected behaviour, `verification-map` when
set, `workspace` when held). **Search** open issues (`Backlog:` target or all targets, excluding current
item) for duplicates; handle duplicates and `## Already works` matches per [matches.md](matches.md). Done
when `survey-area` ends `done` and every match is handled.

## 4. Reproduce

Run `reproduce-bug` (`restatement`, `area-notes`, `decisions`, `verification-map` when set, `workspace`
when held) and route on
line 1:
- `Reproduction: confirmed`: change `(provisional)` to `(reproduce-bug)` on `Does the requester want an
  answer or a change?` and `Does this report something broken or ask for something new?` in `decisions`; go
  to step 5.
- `Reproduction: not run`, `Reproduction: insufficient detail` or `Reproduction: failed`: if `decisions`
  holds a valid go-ahead (see [Go-ahead rule](#passing-results)), go to step 5; otherwise go to step 6
  (`failed` always asks without a valid go-ahead).

## 5. Specify fix

Fetch target **Labels**, append `Generate a formal model of this design? -> no (a fix keeps the design)` to
`decisions` once, and run `draft-spec` (`level=issue`, `type=bug`, `decisions`, `reproduction`,
`restatement`, `area-notes`, `sources`, `label-map`, `current` if updating, `current-labels`,
`available-labels`, `output=<tmp>/draft.md`, `design=<tmp>/design/`, no `triage-notes`; rates
[severity](../draft-spec/severity.md)). On `decision needed`, append `<question> -> <option> (provisional)`
and rerun.

- **WSJF**: **Search** open issues in `WSJF scope:` ([Tracker lines](../issue-tracker/SKILL.md#tracker-lines),
  else `Backlog:` target), write `<tmp>/reference-items.json` and `<tmp>/targets.json`, and run `wsjf`
  (`level=issue`, today's date, `output=<tmp>/wsjf.json`). On `blocked: missing reference items`, note and
  leave unscored. Report a **Critical** bug first with `"fix now"`.
- **Check**: run `check-ready` (`item=<tmp>/draft.md`, `decisions`, `area-notes`, `reproduction`):
  - `done` + `Spec review: not required` -> step 7.
  - `done` + `Spec review: required (...)`, `blocked: placeholder in criteria`, or
    `blocked: unconfirmed current behaviour` -> step 6.

Done when severity, seams, WSJF, and `check-ready` routing are complete.

## 6. Ask what is missing

After `not run`, `insufficient detail` or `failed`, run `draft-spec` in unconfirmed form per
[unconfirmed.md](unconfirmed.md) (drafts from step 5 stand). Run [inquiry.md](inquiry.md): if a person
confirms the behaviour is intended, close as `wontfix` and stop; if a named person gives a go-ahead,
record it per the [Go-ahead rule](#passing-results) and go to step 5. Done when every missing fact is
answered, a valid go-ahead advances to step 5, or gaps are carried by triage notes.

## 7. Publish

1. **Target**: read `Backlog:` ([Tracker lines](../issue-tracker/SKILL.md#tracker-lines)). If absent, ask
   via **List targets** when interactive (record new/changed default), or end `blocked: no Backlog line`
   when unattended. Append the target to `decisions` (if target changed, rerun `draft-spec` with its
   labels).
2. **Labels & WSJF**: apply `draft-spec`'s label plan (`ready-for-agent` after step 5 when `check-ready`
   passed with no placeholders, removing `needs-info`; `needs-info` after step 6 or whenever the
   [Go-ahead rule](#passing-results) keeps `needs-info`; plus target's `bug` label; omit and report
   `missing` labels until a person approves creating via **Labels**). Leave native priority alone; embed
   WSJF block in description and write cold-start anchor blocks via `wsjf`'s `upsert` + **Update an item**.
3. **Write & move**: follow [publish.md](publish.md) and [moves.md](moves.md).

Return the [report](publish.md#the-report), ending with `/bug-intake <issue id>` when published as
`needs-info`, or `/implement-issue <id>` for a `ready-for-agent` bug. Done when writes succeed (or text is
handed back) with the report.
