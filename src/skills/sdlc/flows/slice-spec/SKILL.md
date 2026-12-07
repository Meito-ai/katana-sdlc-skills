---
name: slice-spec
description: "Slice an epic into tracer-bullet issues, each sized for one agent session, published as the epic's sub-issues. Use when asked to break an epic, spec or plan into issues."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/to-tickets"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Slice spec

Break an epic into **tickets**: tracer-bullet vertical slices. Each ticket declares the tickets that
**block** it, and lists the epic's requirements it **covers**. The epic itself is left untouched: its
card and PRD stay exactly as they are.

This skill is the flow: it holds the tracker, the quiz and the preview; atomic katana skills do the work
between, and leave every question to it.

## Requirements

- **`survey-area`, `draft-slices`, `draft-issue`, `draft-design`, `formal-model` and `wsjf`**, the
  atomic skills the steps run, and **`issue-tracker`**, whose [contract](../issue-tracker/SKILL.md)
  operations are named below in bold. Before step 1, check that each is deployed
  (`.claude/skills/<name>/` or `.agents/skills/<name>/`); when one is missing, stop and name it, with
  `/setup-katana-skills` to install it.

## Bindings and routing

Every port lies in the [run folder](#run-folder), `<run>`. Unless a step names another path, every input and port binds by name: a file to `<run>/<name>.md`, a directory to `<run>/<name>/`, and `output` to `<run>/<skill>.md`, ending `.json` for a JSON file. A skill run once per round or per ticket adds `-<n>` to each of its ports, as in `<run>/review-change-<n>.md`. An optional input is passed when its file exists, an optional port only when the step names it, and every path is still passed explicitly.

Wherever passed, `area-notes` is `<run>/survey-area.md`, `knowledge-base` the one step 2 found, and
`label-map` the names `AGENTS.md` /
`CLAUDE.md` or the knowledge base give the katana labels.

A step lists only the results it routes itself: otherwise `done` goes on to the next step, and any `blocked: <reason>` stops the run and reports it.

The **decisions file**, `<run>/decisions.md`, holds every answer a gate settles, one line each:
`<question> -> <answer> (<who answered>)`: `build-up-spec`'s answers when it handed the folder on, then
the quiz's edits and the preview's.

## 1. Gather the epic

Work from the epic reference the user gave, or the epic published earlier in this conversation, already
in context. Fetch nothing twice. Resolve the tracker's adapter as `issue-tracker`
says, unless this conversation already has.

Read the epic's labels first. An epic labelled `needs-design` (or the name `AGENTS.md` / `CLAUDE.md` or
the knowledge base maps it to) has a design that no engineer has agreed yet. Stop before drafting any
slice, say so, and name the next step: `/build-up-spec <epic id>`, run by the engineer who fills in the
design.

Take over the run folder `build-up-spec` handed on, with its area notes and decisions file, first
removing what only that run used (`current.md`, `restate-input.md`, `overrides.json`, `sources/`), or
create the [run folder](#run-folder). Then write:

- **The card**: the epic's description, with its comments, to `<run>/card.md` (**Fetch an item**).
- **The PRD**: wherever the adapter keeps it (**Epic PRD**), to `<run>/prd.md`: a document attached to
  the epic, or the `# Spec` section of its body, below the card. An epic without one follows
  [no-prd.md](no-prd.md).
- **Existing children**: each with its title and description, to `<run>/children.md`. They count towards
  coverage, and the breakdown proposes only new tickets beside them.

Done when the epic is known not to need design, and its card, PRD and children are in the run folder.

## 2. Survey the area

Skip this when `build-up-spec` handed on its run folder: its area notes cover the area. Otherwise, find
the knowledge base: the `Knowledge base:` line in the `## Katana skills` block, else where
`AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on without one and say so
in the report. Run `survey-area` with `item` set to `<run>/card.md`. Ticket titles and descriptions use
the knowledge base's vocabulary and respect its recorded decisions.

## 3. Draft the breakdown

Run `draft-slices`. It writes each ticket with its blocking edges, the requirements it covers, its seams
and its value test, then the coverage table and every requirement left uncovered.

## 4. Quiz the user

Present the breakdown from `<run>/draft-slices.md` as a numbered list. For each ticket, show:

- **Title**
- **Blocked by**: which other tickets (if any) must complete first
- **Covers**: the requirements it implements, or `none (prefactoring)`
- **Seams**: where its tests attach, with each new seam marked `(new)`
- **What it delivers**: the end-to-end behaviour it makes work, to demo when done

Below the list, show the coverage table (each requirement and its tickets), marking any uncovered one.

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

Append `Generate a formal model of this design? -> no (the epic's design is agreed)` to the decisions
file. For each approved ticket, write its entry of the breakdown to `<run>/slice-<n>.md`, and run
`draft-issue` with `slice` set to it, `links` to `Epic: <epic link> · Spec: <PRD link>` (only `Epic:`
without a PRD), `current-labels` empty, `available-labels` to the
epic's target's labels (**Labels**), and the ports `design`, `labels` and `report`. Each acceptance criterion cites a requirement the
ticket covers (`AC2 (R5)`), is false at the commit the implementer starts from, and sits under a seam
approved in step 4.

Done when every approved ticket has a draft, each requirement it covers is cited by a criterion, and each
criterion sits under a seam.

## 6. Score the tickets

Apply `wsjf`'s value test to each ticket, as the breakdown records it: _if this shipped alone, would
someone gain measurable value?_ A **task** (prefactoring, expand and migrate batches, walking skeletons)
fails it, and `draft-issue` wrote `Inherits <epic>'s priority.` in its `## WSJF` section.

For the tickets that pass, first **fetch the reference items** through `issue-tracker`: the open issues
in the `WSJF scope:` line's scope (read where [Tracker lines](../issue-tracker/SKILL.md#tracker-lines)
says it lives; with no line, the epic's target), with their descriptions (**Search**). Write them to
`<run>/reference-items.json` and all the passing tickets to `<run>/targets.json`, and run `wsjf` once,
with the level `issue` and today's date. `blocked: missing reference items` means the scope holds no
open issue: say so, and publish the tickets without a score.

Blocking edges decide what can start; WSJF orders only the unblocked tickets.

## 7. Preview and publish

Show every ticket in full, from `<run>/draft-issue-<n>.md`, in dependency order (blockers first), each
with the labels its plan in `<run>/labels-<n>.json` adds: `ready-for-agent`, or `needs-info` when a
placeholder is still left in its criteria. Show the corrections each `<run>/report-<n>.md` lists, and
the open choices of each `<run>/design-<n>/design.md` with their options and recommendations. Below the
tickets, show the scored ones ranked, from `<run>/wsjf.json`, in the form `wsjf`'s "Showing a result"
section (`callers.md`) gives, with the problems it listed. Ask once: _publish all / edit N_. An edit is
appended to the decisions file and goes back to `draft-issue` for that ticket; an edit to a WSJF input goes back to
`wsjf` through its `overrides` input.

A `missing` label follows [labels.md](labels.md). Publish in dependency order, blockers first:

- **Create an item** for each ticket, in the epic's target, with the epic as its parent, the
  blockers' ids as blocked by, and the labels, leaving the state at the tracker's default. Each
  ticket's description carries the WSJF block `wsjf` returned for it. The preview shows every text
  fallback the adapter applies (`Part of`, `Blocked by:` lines), and warns where a body exceeds the
  adapter's body limit.
- **Cold-start anchors**: write each anchor's WSJF block into the anchor's current description
  (**Update an item**), with `wsjf`'s `upsert` script.
- **While no tracker tool is reachable**: hand back every ticket as text, with its `Blocked by:` line.

Then report each ticket's link in order, the **frontier** (**Frontier**): the tickets with no open
blocker, and every requirement left uncovered, with its reason.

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
the `needs-design` stop included. A run abandoned mid-conversation leaves its folder to the operating
system.
