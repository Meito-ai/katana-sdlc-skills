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

Every statement is **sourced** (the report, the reproduction, the code, the knowledge base, or the
user's answer); a gap becomes a **placeholder** (`[add version]`, …).

This skill is the flow: it holds the tracker and the gates; atomic katana skills do the work between,
and leave every question to it.

## Requirements

- **`restate-input`, `survey-area`, `reproduce-bug`, `draft-issue`, `draft-design`, `formal-model` and
  `wsjf`**, the atomic skills the steps run. Before step 1, check that each is deployed
  (`.claude/skills/<name>/` or `.agents/skills/<name>/`); if any is missing, stop and name it, with the
  line that installs it.
- **`issue-tracker`**: every tracker read and write is an operation of its
  [contract](../issue-tracker/SKILL.md), named below in bold, with the adapter resolved as it says
  before the first.

## Bindings and routing

Every port lies in the [run folder](#run-folder), `<run>`. Unless a step names another path, every input and port binds by name: a file to `<run>/<name>.md`, a directory to `<run>/<name>/`, and `output` to `<run>/<skill>.md`, ending `.json` for a JSON file. A skill run once per round or per ticket adds `-<n>` to each of its ports, as in `<run>/review-change-<n>.md`. An optional input is passed when its file exists, an optional port only when the step names it, and every path is still passed explicitly.

Wherever passed, `restatement` is `<run>/restate-input.md`, `area-notes` `<run>/survey-area.md`,
`reproduction` `<run>/reproduce-bug.md`, `sources` step 1's sources, `knowledge-base` step 3's, and `label-map` the names
`AGENTS.md` / `CLAUDE.md` or the knowledge base give these labels.

A step lists only the results it routes itself: otherwise `done` goes on to the next step, and any `blocked: <reason>` stops the run and reports it.

The **decisions file**, `<run>/decisions.md`, holds every answer a gate settles, one line each:
`<question> -> <answer> (<who answered>)`: the user's strikes and picks, a severity, the reporter's
replies on a resumed run. Every statement drafted from it cites it as its source.

## 1. Read the input

Create the [run folder](#run-folder), and write what the user gave to `<run>/input.md`:

- **Free text**: the report.
- **A tracker item** (an identifier or a URL): the report, which this run **updates in place**. Fetch
  its title, description, comments, labels, reporter and attachments (**Fetch an item**), and write its
  current text to `<run>/current.md`. If it carries `## Triage notes` comments, read
  [resuming.md](resuming.md).
- **A URL or a file**: a source (a log, a screenshot, a stack trace, a support thread). Save a URL's
  page under `<run>/sources/`; a file stays where it is. Its facts count as sourced and are cited under
  `## Sources`.

## 2. Restate

Run `restate-input` with `kind` set to `bug`. Route on its result:

- `done`: show the restatement (**steps**, **expected**, **actual** and **environment**, each sourced or
  a placeholder) to the user to strike anything wrong. Append each strike to the decisions file.
- `blocked: not a bug`: the report asks for a feature. Stop and point the user to `build-up-spec`, as
  above.

## 3. Survey the area

Locate the **knowledge base**: the `Knowledge base:` line in the `## Katana skills` block, else where
`AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on
without one and say so in the preview.

Write the restatement's expected behaviour to `<run>/expected.md`, and run `survey-area` with `item` set
to `<run>/restate-input.md`. Then search the tracker's open issues for **duplicates** by the report's key terms
(**Search**, in the `Backlog:` line's target, or across every target), leaving out the item this run
updates. A duplicate, or code `survey-area`'s `## Already works` names, goes to the user as
[matches.md](matches.md) says.

Done when `survey-area` ended `done`, and the user has decided on every match.

## 4. Reproduce

Run `reproduce-bug` with `reporter` set to the reporter's handle, and the port `triage-notes`. Route on
the report's first line:

- `Reproduction: confirmed`: go to step 5.
- `Reproduction: insufficient detail`: go to step 6.
- `Reproduction: failed`: the user picks step 6 or stopping, as [unconfirmed.md](unconfirmed.md) says.

When the user supplies the missing detail now, append it to the decisions file and run `reproduce-bug`
again.

## 5. Specify the fix

List the target's labels (**Labels**), then run `draft-issue` with `type` set to `bug`, `formal-model`
to `no`, `current-labels` to the item's labels, `available-labels` to the target's, the ports
`design`, `labels` and `report`, and no `triage-notes`. It rates the severity from its
[severity table](../draft-issue/severity.md) and grounds every statement. Route on its result:

- `decision needed`: the observed behaviour fits two severity levels. Let the user pick between the two
  it names, append the answer to the decisions file, and run `draft-issue` again.
- `done`: score it.

**WSJF.** First **fetch the reference items** through `issue-tracker`: the open issues in the `WSJF
scope:` line's scope (read where [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives;
with no line, the `Backlog:` target), with their descriptions (**Search**). Write them to
`<run>/reference-items.json` and the draft to `<run>/targets.json`, and run `wsjf`, which scores it from
its `Severity:` line and reach, with the level `issue` and today's date.
`blocked: missing reference items` means the scope holds no open issue: say so, and leave the section
without a score. For a **Critical** bug, also tell the user it should be fixed now rather than wait for
its rank.

Confirm the draft with the user in a single round, showing the corrections from `<run>/report.md`, the
open choices of `<run>/design/design.md` with their options and recommendations, and the WSJF score from
`<run>/wsjf.json`, in the form `wsjf`'s "Showing a result" section (`callers.md`) gives, with the
problems it listed.
An edit is appended to the decisions file and goes back to `draft-issue`; an edit to a WSJF input goes
back to `wsjf` through its `overrides` input.

Done when the user has accepted the draft, the severity has a level, every criterion sits under a
seam, and the WSJF section is filled.

## 6. Ask the reporter

Run `draft-issue` in its unconfirmed form, as [unconfirmed.md](unconfirmed.md) says. Show the user the
issue and the triage notes `reproduce-bug` wrote.

Done when every missing fact (after a failed reproduction, every condition that may differ from the
reporter's) has a question, and the user has seen the issue and the notes.

## 7. Preview and publish

1. **Target**: the `Backlog:` line's target (read where
   [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives), which the user may change.
   With no line, ask, listing the targets (**List targets**). Record a new or changed default as that
   section says. Append the target to the decisions
   file; a changed target runs `draft-issue` again with that target's labels.
2. **Labels.** From the plan in `<run>/labels.json`, added to whatever the item already carries:
   - `ready-for-agent` after step 5, or `needs-info` after step 6. Moving to `ready-for-agent`
     removes `needs-info`.
   - The target's `bug` type label: its label named `bug` (any case). When the plan lists it as
     `missing`, offer once to create it (**Labels**), on the user's yes only.

   Leave the tracker's priority field alone: the WSJF block ranks. Write the WSJF block `wsjf` returned into the issue's description, and each cold-start anchor's block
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

## Run folder

Every port of the atomic skills this run calls is bound inside the **run folder**, `<run>`: a fresh
temporary directory outside the working tree, created in step 1 with
`mktemp -d "${TMPDIR:-/tmp}/katana-bug-intake.XXXXXX"`. Nothing in it needs to outlive the run: the
triage notes live in the tracker once posted, and resuming reads the tracker.

Remove it (`rm -rf <run>`) at every end of the run: after publishing, after handing the issue back as
text, after closing the report as a duplicate or as working, and at any stop. A run abandoned
mid-conversation leaves its folder to the operating system.
