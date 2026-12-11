---
name: bug-intake
description: "Turn a bug report into an agent-sized issue: find duplicates, reproduce it, rate its severity, publish EARS criteria with their test seam. Asks for missing facts in one inquiry, or posts it as needs-info."
disable-model-invocation: true
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Bug intake

Turn a **bug report** (something that worked, or should work, and doesn't) into an issue one fresh
agent session can fix and verify, in `draft-spec`'s [issue template](../draft-spec/issue-template.md)
with criteria under its [EARS rules](../draft-spec/ears.md). Intake ends at the **reproduction**: the
root cause and the fix belong to the implementer (`diagnosing-bugs`, when installed). A feature
request or an improvement is `build-up-spec`'s work: say so, and point the user to it.

Every statement is **sourced** (the report, the reproduction, the code, the knowledge base, or the
user's answer); a gap becomes a **placeholder** (`[add version]`, …).

This skill is the flow: it holds the tracker and the inquiry; atomic katana skills do the work between,
and leave every question to it. Every missing fact goes into one **inquiry** ([inquiry.md](inquiry.md)):
asked in the conversation when a person runs the flow, otherwise posted as triage notes with
`needs-info`. Every other question a skill returns is answered with its recommendation, added to the
decisions as `<question> -> <option> (provisional)`, and the inquiry asks it again.

## Requirements

- **`survey-area`, `reproduce-bug`, `draft-spec`, `draft-design`, `wsjf` and `check-ready`**, the
  atomic skills the steps run. Before step 1, check that each is deployed
  (`.claude/skills/<name>/` or `.agents/skills/<name>/`); if any is missing, stop and name it, with the
  line that installs it.
- **`issue-tracker`**: every tracker read and write is an operation of its
  [contract](../issue-tracker/SKILL.md), named below in bold, with the adapter resolved as it says
  before the first.
- **When installed:** `build-up-spec`, which takes a handed-on request the restatement finds to be a
  feature ([restate.md](restate.md)); checked only if that hand-off triggers.

## Passing results

Short results stay in this conversation, and each skill takes them inline: the report, its sources, the
restatement, the area notes, the reproduction, the triage notes, the decisions, and the label plan and
report `draft-spec` returns. Only a port a skill writes as a file goes in the **scratch directory**,
`<tmp>`: `draft-spec`'s `output` and `design`, and `wsjf`'s files. Make it the first time one is
needed, with `mktemp -d "${TMPDIR:-/tmp}/katana-bug-intake.XXXXXX"`, outside the working tree, and
remove it as the run ends, however it ends. The triage notes live in the tracker once posted, and
resuming reads the tracker.

Wherever passed, `restatement` is step 2's, `area-notes` what `survey-area` returned, `reproduction`
what `reproduce-bug` returned, `sources` step 1's sources, `knowledge-base` step 3's, and `label-map`
the names `AGENTS.md` / `CLAUDE.md` or the knowledge base give these labels.

Pass each skill every result this run holds that the skill takes as an input, inline; leave an
optional input out only while the run holds none.

A step lists only the results it routes itself: otherwise `done` goes on to the next step, and any `blocked: <reason>` stops the run and reports it.

The **decisions** hold every answer, one line each: `<question> -> <answer> (<who answered>)`: a
provisional recommendation, the answers to the inquiry, whether live or in a reply on a resumed run. A
request `intake` or `build-up-spec` hands on arrives with its decisions, area notes and sources. Every
statement drafted from them cites them as its source.

## 1. Read the input

Sort what the user gave:

- **Free text**: the report.
- **A tracker item** (an identifier or a URL): the report, which this run **updates in place**. Fetch
  its title, description, comments, labels and attachments (**Fetch an item**): its current text. If it
  carries `## Triage notes` comments, read [resuming.md](resuming.md).
- **A URL or a file**: a source (a log, a screenshot, a stack trace, a support thread). Fetch a URL's
  page; a file stays where it is. Its facts count as sourced and are cited under
  `## Sources`.

## 2. Restate

Restate the report as a bug, as [restate.md](restate.md) says; a report that asks for a feature goes
where it says.

## 3. Survey the area

Locate the **knowledge base**: the `Knowledge base:` line in the `## Katana skills` block, else where
`AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on
without one and say so in the report.

When a caller handed on area notes, run no `survey-area`: they cover the area. Otherwise run
`survey-area` with `item` set to the restatement and `expected` to its expected behaviour. Then search the tracker's open issues for **duplicates** by the report's key terms
(**Search**, in the `Backlog:` line's target, or across every target), leaving out the item this run
updates. A duplicate, or code `survey-area`'s `## Already works` names, is handled as
[matches.md](matches.md) says.

Done when `survey-area` ended `done`, and every match is handled.

## 4. Reproduce

Run `reproduce-bug` with `restatement`, `area-notes` and `decisions`. Route on the report's first
line:

- `Reproduction: confirmed`: the reproduction settles intake's guesses. In the decisions, change
  `(provisional)` to `(reproduce-bug)` on the lines for `Does the requester want an answer or a change?`
  and `Does this report something broken or ask for something new?`, whatever their answers. Go to step 5.
- `Reproduction: insufficient detail`: go to step 6.
- `Reproduction: failed`: go to step 6, which always asks.

## 5. Specify the fix

List the target's labels (**Labels**), append `Generate a formal model of this design? -> no (a fix keeps
the design)` to the decisions, once, then run `draft-spec` with `level` set to `issue`, `type` set to
`bug`, `decisions`, `reproduction`, `restatement`, `area-notes`, `sources`, `label-map`, `current` (an
item updated in place), `current-labels` to the item's labels,
`available-labels` to the target's, `output` at `<tmp>/draft.md`, `design` at `<tmp>/design/`, and no
`triage-notes`. It rates the severity from its [severity table](../draft-spec/severity.md) and grounds
every statement. Route on its result:

- `decision needed`: take the recommended option, append `<question> -> <option> (provisional)` to the
  decisions, and run `draft-spec` again.
- `done`: score it.

**WSJF.** First **fetch the reference items** through `issue-tracker`: the open issues in the `WSJF
scope:` line's scope (read where [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives;
with no line, the `Backlog:` target), with their descriptions (**Search**). Write them to
`<tmp>/reference-items.json` and the draft to `<tmp>/targets.json`, and run `wsjf`, which scores it from
its `Severity:` line and reach, with the level `issue`, today's date and `output` at `<tmp>/wsjf.json`.
`blocked: missing reference items` means the scope holds no open issue: say so, and leave the section
without a score. A **Critical** bug is reported first in the reply, with "fix now": it should not wait
for its rank.

**Check.** Run `check-ready` with `item` set to `<tmp>/draft.md`, and `decisions`, `area-notes` and
`reproduction`. Route on its result:

- `done` with `Spec review: not required`: step 7.
- `done` with `Spec review: required (<reasons>)`, `blocked: placeholder in criteria` or
  `blocked: unconfirmed current behaviour`: step 6.

Done when the severity has a level, every criterion sits under a seam, the WSJF section is filled, and
`check-ready` has routed the draft.

## 6. Ask what is missing

After `insufficient detail` or `failed`, run `draft-spec` in its unconfirmed form, as
[unconfirmed.md](unconfirmed.md) says; after a confirmed reproduction the step 5 draft stands. Then build
the inquiry and ask it, as [inquiry.md](inquiry.md) says.

An answer that confirms the behaviour is intended ends the run, as [inquiry.md](inquiry.md) says.

Done when every missing fact (after a failed reproduction, every condition that may differ from the
report's) is answered or carried by the triage notes.

## 7. Publish

1. **Target**: the `Backlog:` line's target (read where
   [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives). With no `Backlog:` line, ask
   for the target (**List targets**) when a person runs the flow; if no person runs it, end
   `blocked: no Backlog line`. Record a new or changed default as that section says. Append the target to
   the decisions; a changed target runs `draft-spec` again with that target's labels.
2. **Labels.** From the label plan `draft-spec` returned, added to whatever the item already carries:
   - `ready-for-agent` after step 5, or `needs-info` after step 6. Moving to `ready-for-agent`
     removes `needs-info`.
   - The target's `bug` type label: its label named `bug` (any case). A label the plan lists as
     `missing` is left off and reported; creating it (**Labels**) waits for a person's yes.

   Leave the tracker's priority field alone: the WSJF block ranks. Write the WSJF block `wsjf` returned into the issue's description, and each cold-start anchor's block
   into the anchor's current description (**Update an item**), with `wsjf`'s `upsert` script.
3. **Write** and move the item, as [publish.md](publish.md) and [moves.md](moves.md) say.

Done when every write has succeeded and its link has been reported, or the text has been handed back,
with the [report](publish.md#the-report). After step 6, also report the command that resumes once
someone answers: `/bug-intake <issue id>`. A confirmed bug published `ready-for-agent` ends with
`/implement-issue <id>`.
