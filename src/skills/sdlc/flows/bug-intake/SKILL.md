---
name: bug-intake
description: "Turn a bug report into an agent-sized issue: check for duplicates, reproduce it, rate its severity, ask the reporter for what is missing, and publish EARS criteria with the seam the failing test attaches at."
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

Every statement in the issue is **sourced**: from the report, the reproduction, the codebase, the
knowledge base, or the user's own answer. A gap becomes a **placeholder** (`[add version]`, …).

This skill is the flow: it reads and writes the tracker, holds the gates where the user strikes, picks
and accepts, resumes from triage notes and routes on each step's result. The work between is done by
atomic katana skills, which leave every question to this flow: `restate-input`, `survey-area`,
`reproduce-bug`, `draft-issue` and `wsjf`. Files carry everything between them, in the [run
folder](#run-folder).

## Requirements

- **`restate-input`, `survey-area`, `reproduce-bug`, `draft-issue`, `draft-design`, `formal-model` and
  `wsjf`**, the atomic katana skills the steps run, and **`issue-tracker`**, the katana skill every
  tracker read and write goes through. `setup-katana-skills` installs them with this one. Before step 1,
  check that each is deployed (`.claude/skills/<name>/` or `.agents/skills/<name>/`); if any is
  missing, stop and name it, with the line that installs it. Every tracker read and write is an
  operation of `issue-tracker`'s [contract](../issue-tracker/SKILL.md), named below in bold, and the
  tracker's adapter is resolved as it says before the first one. While no tracker tool is reachable,
  step 7 hands the issue back as text.

## 1. Read the input

Create the [run folder](#run-folder), and write what the user gave to `<run>/input.md`:

- **Free text**: the report.
- **A tracker item** (an identifier or a URL): the report, which this run **updates in place**. Fetch
  its title, description, comments, labels, reporter and attachments (**Fetch an item**), and write its
  current text to `<run>/current.md`. If it carries triage notes, see [Resuming](#resuming).
- **A URL or a file**: a source (a log, a screenshot, a stack trace, a support thread). Save a URL's
  page under `<run>/sources/`; a file stays where it is. Its facts count as sourced and are cited under
  `## Sources`.

Done when every part of the input is in the run folder.

## 2. Restate

Run `restate-input` with `input` set to `<run>/input.md`, `kind` to `bug`, `sources` to the sources from
step 1, and `output` at `<run>/restatement.md`. Route on its result:

- `done`: show the restatement (**steps**, **expected**, **actual** and **environment**, each sourced or
  a placeholder) to the user to strike anything wrong. Append each strike to the decisions file.
- `blocked: not a bug`: the report asks for a feature. Stop and point the user to `build-up-spec`, as
  above.
- `blocked: <reason>`: stop and report the reason.

Done when the user has seen the restatement.

## 3. Survey the area

Locate the **knowledge base**: the `Knowledge base:` line in the `## Katana skills` block, else where
`AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on
without one and say so in the preview.

Write the restatement's expected behaviour to `<run>/expected.md`, and run `survey-area` with `item` set
to `<run>/restatement.md`, `knowledge-base` to its path, `expected` to `<run>/expected.md`, and `output`
at `<run>/area-notes.md`. Its `## Already works` names any code or test that already produces the
expected behaviour, and where it looked. Then search the tracker's open issues for **duplicates** using
the report's key terms (**Search**, in the `Backlog:` line's target, or across every target), leaving
out the item this run updates.

Show every match, and let the user pick; append each pick to the decisions file:

- For a **duplicate**: **refine it** (it becomes the item updated in place), **link it** as related
  (written in step 7), **mark the report as its duplicate**, or **carry on**. Marking ends the run: for
  a tracker item, preview it and, on the user's yes, close the report as a duplicate (**Close as
  duplicate**).
- For behaviour that **already works**: **close the report as working**, or **carry on**, since the
  report may describe a case the match misses. Closing ends the run: for a tracker item, preview a
  comment naming the passing test or code path, and post it on the user's yes (**Comment**).

Done when `survey-area` ended `done`, and the user has decided on every match.

## 4. Reproduce

Run `reproduce-bug` with `restatement` set to `<run>/restatement.md`, `area-notes` to
`<run>/area-notes.md`, `decisions` to `<run>/decisions.md`, `reporter` to the reporter's handle, `output`
at `<run>/reproduction.md` and `triage-notes` at `<run>/triage-notes.md`. It leaves no scratch file
behind. Route on the report's first line:

- `Reproduction: confirmed`: go to step 5.
- `Reproduction: insufficient detail`: go to step 6.
- `Reproduction: failed`: the user picks step 6 (ask for the condition that differs) or stopping (for a
  tracker item, offer to post what was tried, as a **Comment**). Append the pick to the decisions file.
- `blocked: <reason>`: stop and report the reason.

When the user supplies the missing detail now, append it to the decisions file and run `reproduce-bug`
again.

Done when the outcome has been shown with its evidence, and the next step is chosen.

## 5. Specify the fix

List the target's labels (**Labels**), then run `draft-issue` with `decisions` set to
`<run>/decisions.md`, `area-notes`, `restatement` and `reproduction` from the run folder, `sources`,
`current` for an item updated in place, `type` set to `bug`, `formal-model` set to `no`, `current-labels`
to the item's labels, `available-labels` to the target's, `label-map` from the names `AGENTS.md` /
`CLAUDE.md` or the knowledge base map these labels to, and the ports `output` at `<run>/issue.md`,
`design` at `<run>/design/`, `labels` at `<run>/labels.json` and `report` at `<run>/report.md`. It
writes the `Severity:` line from its [severity table](../draft-issue/severity.md), the reproduction, the
seam the failing test attaches at and the criteria, and grounds every statement. Route on its result:

- `decision needed`: the observed behaviour fits two severity levels. Let the user pick between the two
  it names, append the answer to the decisions file, and run `draft-issue` again.
- `blocked: <reason>`: stop and report the reason.
- `done`: score it.

**WSJF.** First **fetch the reference items** through `issue-tracker`: the open issues in the `WSJF
scope:` line's scope (read where [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives;
with no line, the `Backlog:` target), with their descriptions (**Search**). Write them to
`<run>/references.json` and the draft to `<run>/targets.json`, and run `wsjf`, which scores it from its
`Severity:` line and reach, with those files as `reference-items` and `targets`, the level `issue`,
today's date, and `<run>/result.json` as `output`. `blocked: missing reference items` means the scope
holds no open issue: say so, and leave the section without a score. `wsjf` works only on the files passed
to it. For a **Critical** bug, also tell the user it should be fixed now rather than wait for its rank.

Confirm the draft with the user in a single round, showing the corrections from `<run>/report.md`, the
open choices of `<run>/design/design.md` with their options and recommendations, and the WSJF score from `<run>/result.json`, in the form `wsjf`'s "Showing a result" section gives, with the
problems it listed. An edit is appended to the decisions file and goes back to `draft-issue`; an edit to
a WSJF input goes back to `wsjf` through its `overrides` input.

Done when the user has accepted the draft, the severity has a level, every criterion sits under a
seam, and the WSJF section is filled.

## 6. Ask the reporter

Run `draft-issue` as step 5 does, with `reproduction` set to the report that is not confirmed and
`triage-notes` to `<run>/triage-notes.md`, so it writes the unconfirmed form: `Current behaviour` is the
restated report headed `Unconfirmed:`, its `Severity:` line is the level the report describes or a
placeholder, and every criterion that depends on a missing fact keeps its placeholder. Its `labels` plan
then holds `needs-info`. Show the user the issue and the triage notes `reproduce-bug` wrote.

Done when every missing fact (after a failed reproduction, every condition that may differ from the
reporter's) has a question, and the user has seen the issue and the notes.

## 7. Preview and publish

1. **Target**: the `Backlog:` line (read where [Tracker lines](../issue-tracker/SKILL.md#tracker-lines)
   says it lives), a target in the tracker, which the user may change for this issue. With no line, ask,
   listing the targets (**List targets**). Record a new or changed default as `issue-tracker`'s
   [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says. Append the target to the decisions
   file; a changed target runs `draft-issue` again with that target's labels.
2. **Labels.** From the plan in `<run>/labels.json`, added to whatever the item already carries:
   - `ready-for-agent` after step 5, or `needs-info` after step 6. Moving to `ready-for-agent`
     removes `needs-info`.
   - The target's `bug` type label: its label named `bug` (any case). When the plan lists it as
     `missing`, offer once to create it (**Labels**), and create it only on the user's yes.

   Leave the tracker's priority field unchanged: the WSJF block is the ranking.
   Write the WSJF block `wsjf` returned into the issue's description, and each cold-start anchor's block
   into the anchor's current description (**Update an item**), with `wsjf`'s `upsert` script.
3. **Preview** exactly what will be written: the title, the body, the labels, the related and duplicate
   links with every text fallback the adapter applies to them, the triage notes, the target, and, for
   an item updated in place, what changes. Where the adapter declares a body limit, warn when the body
   exceeds it. Ask once: _publish / edit_.
4. **Write.**
   - For an item updated in place, first post its original title and description as a comment
     (**Comment**: `Original before bug-intake, <date>`).
   - **Create an item** or **Update an item**: title, body, target, labels and related items, leaving
     the state at the tracker's default.
   - Post the triage notes from `<run>/triage-notes.md` (**Comment**).
   - While no tracker tool is reachable: hand back the issue and the notes as text.

Done when every write has succeeded and its link has been reported, or the text has been handed back.
After step 6, also report the command that resumes once the reporter answers: `/bug-intake <issue id>`.

## Resuming

A tracker item carrying `## Triage notes` comments resumes from them. Read every set of notes and the
comments after the latest into the decisions file: an answered question moves to "established", with the
answer as its source, and only the open ones are asked again. Show the user the updated picture, then
run the steps again from step 3. Still blocked: post new notes (**Comment**). Reproduced: rewrite the
description through step 5, whose labels plan moves the issue from `needs-info` to `ready-for-agent`
(**Update an item**).

## Run folder

Every port of the atomic skills this run calls is bound inside the **run folder**, `<run>`: a fresh
temporary directory outside the working tree, created in step 1 with
`mktemp -d "${TMPDIR:-/tmp}/katana-bug-intake.XXXXXX"`. Nothing in it needs to outlive the run: the
triage notes live in the tracker once posted, and resuming reads the tracker.

Remove it (`rm -rf <run>`) at every end of the run: after publishing, after handing the issue back as
text, after closing the report as a duplicate or as working, and at any stop. A run abandoned
mid-conversation leaves its folder to the operating system.

The **decisions file**, `<run>/decisions.md`, holds every answer a gate settles, one line each:
`<question> -> <answer> (<who answered>)`: the user's strikes and picks, a severity, the reporter's
replies on a resumed run. Every statement drafted from it cites it as its source.
