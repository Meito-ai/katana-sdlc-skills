---
name: slice-spec
description: "Slice an epic into tracer-bullet issues sized for one fresh agent session, each covering requirements from the epic's PRD, with EARS acceptance criteria, blocking edges, and WSJF for the slices that deliver value on their own; published as sub-issues of the epic. Each drafting step is an atomic katana skill. Use when asked to break an epic, spec or plan into issues or tickets."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/to-tickets"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Slice spec

Break an epic into **tickets**: tracer-bullet vertical slices. Each ticket declares the tickets that
**block** it, and lists the epic's requirements it **covers**. The epic itself is left untouched: its
card and PRD stay exactly as they are.

This skill is the flow: it reads and writes the tracker, quizzes the user on the breakdown, holds the
preview and routes on each step's result. The work between is done by atomic katana skills, which never
ask anyone anything: `survey-area`, `draft-slices`, `draft-issue` and `wsjf`. Files carry everything
between them, in the [run folder](#run-folder).

The quiz comes from the `to-tickets` skill of `mattpocock/skills` v1.3.1 and is kept as it was
([licence](LICENSE-mattpocock-skills)); the slicing rules it came with now live in `draft-slices`.

## Requirements

- **`survey-area`, `draft-slices`, `draft-issue`, `draft-design`, `formal-model` and `wsjf`**, the
  atomic katana skills the steps run, and **`issue-tracker`**: every tracker read and write is an
  operation of `issue-tracker`'s [contract](../issue-tracker/SKILL.md), named below in bold. Before
  step 1, check that each is deployed (`.claude/skills/<name>/` or `.agents/skills/<name>/`); when one
  is missing, stop and say that the user should install it alongside this skill (`/setup-katana-skills`
  installs them all). While no tracker tool is reachable, step 7 hands the tickets back as text to
  paste.

## 1. Gather the epic

Work from the epic reference the user gave, or from an epic published earlier in this conversation,
which is already in context. Fetch nothing twice. Resolve the tracker's adapter as `issue-tracker`
says, unless this conversation already has.

Read the epic's labels first. An epic labelled `needs-design` (or the name `AGENTS.md` / `CLAUDE.md` or
the knowledge base maps it to) has a design that no engineer has agreed yet. Stop before drafting any
slice, say so, and name the next step: `/build-up-spec <epic id>`, run by the engineer who fills in the
design.

Take over the run folder `build-up-spec` handed on, with its area notes and decisions file, or create
the [run folder](#run-folder). Then write:

- **The card**: the epic's description, with its comments, to `<run>/card.md` (**Fetch an item**).
- **The PRD**: wherever the adapter keeps it (**Epic PRD**), to `<run>/prd.md`: a document attached to
  the epic, or the `# Spec` section of its body, below the card. An epic without a PRD gets a requirement
  list `draft-slices` drafts from the card, used only to check coverage in this run. Tell the user the
  list was drafted, and leave `Spec:` and `Covers:` off the tickets.
- **Existing children**: each with its title and description, to `<run>/children.md`. They count towards
  coverage and are never proposed again.

Done when the epic is known not to need design, and its card, PRD and children are in the run folder.

## 2. Survey the area

Skip this when `build-up-spec` handed on its run folder: its `<run>/area-notes.md` covers the area.
Otherwise, find the knowledge base: the `Knowledge base:` line in the `## Katana skills` block, else
where `AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on
without one and say so in the report. Run `survey-area` with `item` set to `<run>/card.md`,
`knowledge-base` to its path, and `output` at `<run>/area-notes.md`. Ticket titles and descriptions use
the knowledge base's vocabulary and respect its recorded decisions.

Done when the area notes are in the run folder.

## 3. Draft the breakdown

Run `draft-slices` with `card`, `prd`, `children`, `area-notes` and `decisions` from the run folder, and
`output` at `<run>/breakdown.md`. It writes each ticket with its blocking edges, the requirements it
covers, its seams and its value test, then the coverage table and every requirement left uncovered.
`blocked: <reason>`: stop and report the reason.

Done when `draft-slices` ended `done`.

## 4. Quiz the user

Present the breakdown from `<run>/breakdown.md` as a numbered list. For each ticket, show:

- **Title**: short descriptive name
- **Blocked by**: which other tickets (if any) must complete first
- **Covers**: the requirements it implements, or `none (prefactoring)`
- **Seams**: where its tests attach, with each new seam marked `(new)`
- **What it delivers**: the end-to-end behaviour this ticket makes work, the thing to demo when it is
  done

Below the list, show the coverage table (each requirement, and the tickets that cover it), with any
uncovered requirement marked.

Ask the user:

- Does the granularity feel right? (too coarse / too fine)
- Are the blocking edges correct: does each ticket only depend on tickets that genuinely gate it?
- Should any tickets be merged or split further?
- Is each new seam needed, or can a listed seam reach the behaviour?
- Is every requirement covered where it should be? An uncovered one needs either a ticket or the
  user's decision to leave it uncovered, with the reason.

Append each answer to the decisions file and run `draft-slices` again, so the next breakdown carries the
edit. Iterate until the user approves the breakdown.

Done when the user has approved the breakdown, and every requirement is covered or has been
explicitly left uncovered.

## 5. Write the tickets

For each approved ticket, write its entry of the breakdown to `<run>/slices/<n>.md`, and run
`draft-issue` with `slice` set to it, `decisions`, `area-notes` and `prd` from the run folder, `links`
set to `Epic: <epic link> · Spec: <PRD link>` (only `Epic:` without a PRD), `formal-model` set to `no`
(the epic's design is agreed), `current-labels` empty, `available-labels` set to the epic's target's
labels (**Labels**), `label-map` from the names `AGENTS.md` / `CLAUDE.md` or the knowledge base map these
labels to, and the ports `output` at `<run>/tickets/<n>.md`, `design` at `<run>/design/<n>/`, `labels`
at `<run>/labels/<n>.json` and `report` at `<run>/reports/<n>.md`. It fills `draft-issue`'s
[issue template](../draft-issue/issue-template.md): each acceptance criterion cites a requirement the
ticket covers (`AC2 (R5)`), is false at the commit the implementer starts from, and sits under a seam
approved in step 4. `blocked: <reason>`: stop and report the reason.

Done when every approved ticket has a draft, each requirement it covers is cited by at least one of its
criteria, and each criterion sits under a seam.

## 6. Score the tickets

Apply `wsjf`'s value test to each ticket, as the breakdown records it: _if this shipped alone, would
someone gain measurable value?_

- **Tickets that pass**: first **fetch the reference items** through `issue-tracker`: the open issues
  in the `WSJF scope:` line's scope (read where
  [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives; with no line, the epic's
  target), with their descriptions (**Search**). Write them to `<run>/references.json` and all the
  passing tickets to `<run>/targets.json`, and run `wsjf` once, with those files as `reference-items`
  and `targets`, the level `issue`, today's date, and `<run>/result.json` as `output`. The tickets are not in the tracker yet, and
  `wsjf` never reads or writes it: step 7's preview is where the scores are checked. `blocked: missing reference items`
  means the scope holds no open issue: say so, and publish the tickets without a score.
- **Tasks** (prefactoring, expand and migrate batches, walking skeletons): `draft-issue` wrote
  `Inherits <epic>'s priority.` in their `## WSJF` section.

Blocking edges still decide what can start: WSJF only orders the tickets that are not blocked.

Done when every ticket that passes has a WSJF block, with each input's rationale and the rank, and
every task has the inherits line.

## 7. Preview and publish

Show every ticket in full, from `<run>/tickets/`, in dependency order (blockers first), each with the
labels its plan in `<run>/labels/` adds: `ready-for-agent`, or `needs-info` when a placeholder is still
left in its criteria, under the names `AGENTS.md` / `CLAUDE.md` or the knowledge base map them to. Show
the corrections each `<run>/reports/` file lists, and the open choices of each
`<run>/design/<n>/design.md` with their options and recommendations. Below the tickets,
show the scored ones ranked, from `<run>/result.json`, in the form `wsjf`'s "Showing a result" section gives, with the problems it listed. Ask once: _publish all / edit N_. An edit is appended to the decisions
file and goes back to `draft-issue` for that ticket; an edit to a WSJF input goes back to `wsjf` through
its `overrides` input.

Publish in dependency order, so that every blocker already has an identifier when the tickets it
blocks are created:

- **Create an item** for each ticket, in the epic's target, with the epic as its parent, the
  blockers' ids as blocked by, and the labels, leaving the state at the tracker's default. Each
  ticket's description carries the WSJF block `wsjf` returned for it. The preview
  shows every text fallback the adapter applies (`Part of`, `Blocked by:` lines), and warns where a
  body exceeds the adapter's body limit.
- **Cold-start anchors**: write each anchor's WSJF block into the anchor's current description
  (**Update an item**), with `wsjf`'s `upsert` script.
- **While no tracker tool is reachable**: hand back every ticket as text, with its `Blocked by:` line.

Then report: each ticket's link in order; the **frontier** (**Frontier**), meaning the tickets with no
open blockers that can start now; and every requirement left uncovered, with its reason.

Done when every ticket has been published or handed back, the report has been shown, and the run
folder is removed.

## Run folder

Every port of the atomic skills this run calls is bound inside the **run folder**, `<run>`: the folder
`build-up-spec` handed on when it invoked this skill in the same conversation, or else a fresh temporary
directory outside the working tree, created in step 1 with
`mktemp -d "${TMPDIR:-/tmp}/katana-slice-spec.XXXXXX"`. Nothing in it needs to outlive the run: the
tickets live in the tracker once published.

Remove it (`rm -rf <run>`) at every end of the run, a handed-on folder included: after publishing,
after handing the tickets back as text, and at any stop once the folder exists, a handed-on folder at
the `needs-design` stop included. A run
abandoned mid-conversation leaves its folder to the operating system.

The **decisions file**, `<run>/decisions.md`, holds every answer a gate settles, one line each:
`<question> -> <answer> (<who answered>)`: `build-up-spec`'s answers when it handed the folder on, then
the quiz's edits and the preview's.
