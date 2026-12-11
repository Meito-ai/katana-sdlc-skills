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
agent session can fix and verify, in `draft-issue`'s [issue template](../draft-issue/issue-template.md)
with criteria under its [EARS rules](../draft-issue/ears.md). Intake ends at the **reproduction**: the
root cause and the fix belong to the implementer (`diagnosing-bugs`, when installed). A feature
request or an improvement is `build-up-spec`'s work: say so, and point the user to it.

Every statement is **sourced** (the report, the reproduction, the code, the knowledge base, or the
user's answer); a gap becomes a **placeholder** (`[add version]`, …).

This skill is the flow: it holds the tracker and the inquiry; atomic katana skills do the work between,
and leave every question to it. Every missing fact goes into one **inquiry** ([inquiry.md](inquiry.md)):
asked in the conversation when a person runs the flow, otherwise posted as triage notes with
`needs-info`. Every other question a skill returns is answered with its recommendation, written to the
decisions file as `<question> -> <option> (provisional)`, and the inquiry asks it again.

## Requirements

- **`restate-input`, `survey-area`, `reproduce-bug`, `draft-issue`, `draft-design`, `formal-model`,
  `wsjf` and `check-ready`**, the steps' atomic skills. Before step 1, check each is deployed
  (`.claude/skills/<name>/` or `.agents/skills/<name>/`) and load helpers and peer flows by reading their
  `SKILL.md` directly (not via the `Skill` tool); stop and name any missing one with its install line.
- **`issue-tracker`**: tracker operations follow its [contract](../issue-tracker/SKILL.md), named below
  in bold; resolve the adapter before the first.
- **When installed:** `build-up-spec`, which takes a request `restate-input` finds to be a feature on a
  caller's run-folder hand-off ([run-folder.md](run-folder.md)); checked only if that hand-off triggers.

## Bindings and routing

Every port lies in the [run folder](#run-folder), `<run>`. Unless a step names another path, every input and port binds by name: a file to `<run>/<name>.md`, a directory to `<run>/<name>/`, and `output` to `<run>/<skill>.md`, ending `.json` for a JSON file. A skill run once per round or per ticket adds `-<n>` to each of its ports, as in `<run>/review-change-<n>.md`. An optional input is passed when its file exists, an optional port only when the step names it, and every path is still passed explicitly.

Wherever passed, `restatement` is `<run>/restate-input.md`, `area-notes` `<run>/survey-area.md`,
`reproduction` `<run>/reproduce-bug.md`, `sources` step 1's sources, `knowledge-base` step 3's, and `label-map` the names
`AGENTS.md` / `CLAUDE.md` or the knowledge base give these labels.

A step lists only the results it routes itself: otherwise `done` goes on to the next step, and any `blocked: <reason>` stops the run and reports it.

The **decisions file**, `<run>/decisions.md`, holds every answer, one line each:
`<question> -> <answer> (<who answered>)`: a provisional recommendation, the answers to the inquiry,
whether live or in a reply on a resumed run. Every statement drafted from it cites it as its source.

## 1. Read the input

Create the [run folder](#run-folder), or take the one a caller passes, as [run-folder.md](run-folder.md) says, and
write what the user gave to `<run>/input.md`:

- **Free text**: the report.
- **A tracker item** (an identifier or a URL): the report, which this run **updates in place**. Fetch
  its title, description, comments, labels and attachments (**Fetch an item**), and write its
  current text to `<run>/current.md`. If it carries `## Triage notes` comments, read
  [resuming.md](resuming.md).
- **A URL or a file**: a source (a log, a screenshot, a stack trace, a support thread). Save a URL's
  page under `<run>/sources/`; a file stays where it is. Its facts count as sourced and are cited under
  `## Sources`.

## 2. Restate

Run `restate-input` with `kind` set to `bug`, or the kind a caller's folder gives ([run-folder.md](run-folder.md)). Route on its result:

- `done`: go on.
- `blocked: not a bug`: the report asks for a feature. Stop and point the user to `build-up-spec`, as
  above, unless a caller's folder says otherwise.

## 3. Survey the area

Locate the **knowledge base**: the `Knowledge base:` line in the `## Katana skills` block, else where
`AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on
without one and say so in the report.

When a caller's folder holds `<run>/survey-area.md`, run no `survey-area`: its notes cover the area. Otherwise write the restatement's expected behaviour to `<run>/expected.md` and run `survey-area` with `item` set
to `<run>/restate-input.md`. Then search the tracker's open issues for **duplicates** by the report's key terms
(**Search**, in the `Backlog:` line's target, or across every target), leaving out the item this run
updates. A duplicate, or code `survey-area`'s `## Already works` names, is handled as
[matches.md](matches.md) says.

Done when `survey-area` ended `done`, and every match is handled.

## 4. Reproduce

Run `reproduce-bug` with the port `triage-notes`. Route on
the report's first line:

- `Reproduction: confirmed`: the reproduction settles intake's guesses. In the decisions file, change
  `(provisional)` to `(reproduce-bug)` on the lines for `Does the requester want an answer or a change?`
  and `Does this report something broken or ask for something new?`, whatever their answers. Go to step 5.
- `Reproduction: insufficient detail`: go to step 6.
- `Reproduction: failed`: go to step 6, which always asks.

## 5. Specify the fix

List the target's labels (**Labels**), append `Generate a formal model of this design? -> no (a fix keeps
the design)` to the decisions file, once, then run `draft-issue` with `type` set to `bug`, `current-labels` to
the item's labels, `available-labels` to the target's, the ports `design`, `labels` and `report`, and no
`triage-notes`. It rates the severity from its
[severity table](../draft-issue/severity.md) and grounds every statement. Route on its result:

- `decision needed`: take the recommended option, append `<question> -> <option> (provisional)` to the
  decisions file, and run `draft-issue` again.
- `done`: score it.

**WSJF.** First **fetch the reference items** through `issue-tracker`: the open issues in the `WSJF
scope:` line's scope (read where [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives;
with no line, the `Backlog:` target), with their descriptions (**Search**). Write them to
`<run>/reference-items.json` and the draft to `<run>/targets.json`, and run `wsjf`, which scores it from
its `Severity:` line and reach, with the level `issue` and today's date.
`blocked: missing reference items` means the scope holds no open issue: say so, and leave the section
without a score. A **Critical** bug is reported first in the reply, with "fix now": it should not wait
for its rank.

**Check.** Run `check-ready` with `item` set to `<run>/draft-issue.md`, and `decisions`, `area-notes` and
`reproduction`. Route on its result:

- `done` with `Spec review: not required`: step 7.
- `done` with `Spec review: required (<reasons>)`, `blocked: placeholder in criteria` or
  `blocked: unconfirmed current behaviour`: step 6.

Done when the severity has a level, every criterion sits under a seam, the WSJF section is filled, and
`check-ready` has routed the draft.

## 6. Ask what is missing

After `insufficient detail` or `failed`, run `draft-issue` in its unconfirmed form, as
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
   the decisions file; a changed target runs `draft-issue` again with that target's labels.
2. **Labels.** From the plan in `<run>/labels.json`, added to whatever the item already carries:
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

## Run folder

Every port of the atomic skills this run calls is bound inside the **run folder**, `<run>`: a fresh
temporary directory outside the working tree, created in step 1 with
`mktemp -d "${TMPDIR:-/tmp}/katana-bug-intake.XXXXXX"`. Nothing in it needs to outlive the run: the
triage notes live in the tracker once posted, and resuming reads the tracker.

Remove it (`rm -rf <run>`) at every end of the run: after publishing, after handing the issue back as
text, after closing the report as a duplicate, and at any stop. A run abandoned
mid-conversation leaves its folder to the operating system.
