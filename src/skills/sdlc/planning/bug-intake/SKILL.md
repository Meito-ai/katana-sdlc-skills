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
[issue template](../draft-spec/issue-template.md) with [EARS](../draft-spec/ears.md) criteria. Intake
stops at **reproduction** (root cause analysis and fixing belong to `implement-issue`). Feature
requests belong to `build-up-spec`.

Ground every statement in a source (report, reproduction, code, knowledge base, or user answer);
mark gaps with placeholders (`[add version]`, …). Ask for missing facts in one consolidated
[inquiry](inquiry.md) (interactive per [interview.md](interview.md), or posted as triage notes with
`needs-info` when unattended).

## Requirements

- **`survey-area`, `draft-spec`, `check-ready`**, and **`issue-tracker`**
  ([contract](../issue-tracker/SKILL.md), operations in bold).
- **In a factory repo** (`<!-- factory-repo:start -->` in `AGENTS.md`): **`resolve-workspace`**.
- **When installed:** `wsjf` (optional priority scoring), `build-up-spec` (if
  [restate.md](restate.md) detects a feature request).

## Go-ahead rule

Only a named person — never an agent or provisional default — can authorize proceeding without a
confirmed reproduction. With a named person's go-ahead, step 5 drafts `## Current behaviour` headed
`Unconfirmed (go-ahead: <who>, <date>):` and can publish `ready-for-agent` only when eligible (no
remaining `needs-info`, `needs-spec`, `needs-ui-design`, or `needs-tech-design` gate; still keeping
`needs-info` whenever expected behaviour is a placeholder or another spec-review gate stays open).
Without a valid go-ahead, unconfirmed issues stay plain `Unconfirmed:` with `needs-info`.

## 1. Read input

- **Free text**: the bug report.
- **Tracker item** (id/URL): **Fetch an item** (title, description, comments, labels, attachments).
  If it already has `## Triage notes` comments, follow [resuming.md](resuming.md).
- **URL or file**: fetch a URL page or read the local file as a cited source under `## Sources`.

## 2. Restate

Restate the report as a bug per [restate.md](restate.md) (routes feature requests per its rules).

## 3. Survey area

Locate the knowledge base (`Knowledge base:` -> `AGENTS.md`/`CLAUDE.md` -> `docs/` -> none). In a
factory repo, run `resolve-workspace` unless already supplied (confirming any open target role in
the inquiry). Skip `survey-area` if already supplied by `intake`; otherwise run `survey-area` with
the restatement and expected behaviour. **Search** open issues (`Backlog:` target or all targets,
excluding current item) for duplicates and handle matches per [matches.md](matches.md).

## 4. Reproduce

Follow [reproduce.md](reproduce.md) to exercise the reported path the cheapest reliable way (using
the project's tests, CLI, API, or runbooks) while leaving the repository clean on exit:

- **Confirmed**: proceed to step 5.
- **Not run**, **insufficient detail**, or **failed**: if a named person already granted a valid
  go-ahead, proceed to step 5; otherwise go to step 6 (`failed` always asks without a go-ahead).

## 5. Specify fix

Fetch target **Labels** and draft the bug issue with `draft-spec` (rating
[severity](../draft-spec/severity.md), writing EARS criteria and testing seams, and planning labels).

- **Priority & WSJF**: highlight a **Critical** bug first with `"fix now"`. Tasks (failing the value
  test — _"if shipped alone, would someone gain measurable value?"_) skip scoring and record
  `Inherits <epic>'s priority.`. If `wsjf` is not installed, skip scoring without searching for
  score references, invoking `wsjf`, or writing scores (preserve any existing `## WSJF` block when
  updating in place). When `wsjf` is installed, **Search** open issues in `WSJF scope:` (else
  `Backlog:` target) and run `wsjf` at issue level (if no reference items exist, note and leave
  unscored).
- **Check readiness**: run `check-ready` on the drafted issue with the reproduction evidence and
  area notes:
  - Ready with no spec-review blockers -> step 7.
  - Spec review required (provisional assumptions or unsourced expected behaviour), placeholder in
    criteria, or unconfirmed current behaviour -> step 6.

## 6. Ask what is missing

After `not run`, `insufficient detail`, or `failed`, prepare the unconfirmed draft per
[unconfirmed.md](unconfirmed.md) (drafts from step 5 stand). Run [inquiry.md](inquiry.md): if a
person confirms the behaviour is intended, close as `wontfix` and stop; if a named person gives a
go-ahead, record it per the [Go-ahead rule](#go-ahead-rule) and go to step 5.

## 7. Publish

1. **Target**: read `Backlog:`. If absent, ask via **List targets** when interactive (and record the
   default), or stop and report no `Backlog:` line when unattended.
2. **Labels & WSJF**: apply the planned labels incrementally per `draft-spec`'s label plan
   (`ready-for-agent` after step 5 only when eligible with no placeholders or waiting gates such as
   `needs-ui-design`, `needs-spec`, or `needs-tech-design`, removing `needs-info`; `needs-info` after
   step 6 or whenever gaps remain; plus the target's `bug` label; preserving unrelated labels and
   `needs-ui-design`; omit and report missing labels until a person approves creating via **Labels**).
   When `wsjf` scored the bug, embed the WSJF block and write any cold-start anchor blocks via
   `wsjf` `upsert` + **Update an item** (when `wsjf` is absent, omit new scores and preserve any
   existing `## WSJF` block on updates).
3. **Write & move**: follow [publish.md](publish.md) and [moves.md](moves.md).

Return the [report](publish.md#the-report), ending with `/bug-intake <issue id>` when published as
`needs-info`, or `/implement-issue <id>` for a `ready-for-agent` bug.
