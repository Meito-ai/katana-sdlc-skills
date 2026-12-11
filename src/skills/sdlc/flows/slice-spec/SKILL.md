---
name: slice-spec
description: "Slice an epic into tracer-bullet issues, each sized for one agent session, published as the epic's sub-issues. Use when asked to break an epic, spec or plan into issues."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/to-tickets"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Slice spec

Break an epic into **tickets**: tracer-bullet vertical slices. Each ticket declares the tickets that
**block** it, and lists the epic's requirements it **covers**. The epic's card and PRD stay as they
are.

This skill is the flow: it holds the tracker and the quiz; atomic katana skills do the work, and leave
every question to it.

## Requirements

- **`survey-area`, `draft-slices`, `draft-issue`, `draft-design`, `formal-model` and `wsjf`**, the
  atomic skills the steps run, and **`issue-tracker`**, whose [contract](../issue-tracker/SKILL.md)
  operations are named below in bold. Before step 1, check that each is deployed
  (`.claude/skills/<name>/` or `.agents/skills/<name>/`) and load helpers by reading their `SKILL.md`
  directly (not via the `Skill` tool); when one is missing, stop and name it, with
  `/setup-katana-skills` to install it.

## Bindings and routing

Every port lies in the [run folder](#run-folder), `<run>`. Unless a step names another path, every input and port binds by name: a file to `<run>/<name>.md`, a directory to `<run>/<name>/`, and `output` to `<run>/<skill>.md`, ending `.json` for a JSON file. A skill run once per round or per ticket adds `-<n>` to each of its ports, as in `<run>/review-change-<n>.md`. An optional input is passed when its file exists, an optional port only when the step names it, and every path is still passed explicitly.

Wherever passed, `area-notes` is `<run>/survey-area.md`, `knowledge-base` the one step 2 found, and
`label-map` the names `AGENTS.md` /
`CLAUDE.md` or the knowledge base give the katana labels.

A step lists only the results it routes itself: otherwise `done` goes on to the next step, and any `blocked: <reason>` stops the run and reports it.

The **decisions file**, `<run>/decisions.md`, holds every answer a gate settles, one line each:
`<question> -> <answer> (<who answered>)`: a caller's answers when it handed the folder on, then the
quiz's edits.

## 1. Gather the epic

Work from the epic reference the user gave, the epic `intake` handed on, or the epic published earlier in
this conversation, already in context. Fetch nothing twice. Resolve the tracker's adapter as `issue-tracker`
says, unless this conversation already has.

Read the epic's labels first. An epic labelled `needs-tech-design` (under the name `label-map` gives it) has a design that no engineer has agreed yet. Stop before drafting any
slice, say so, and name the next step: `/build-up-spec <epic id>`, run by the engineer who fills in the
design.

Take over the run folder `intake` or `build-up-spec` handed on, keeping its area notes and decisions file
and removing every other file, or create the [run folder](#run-folder). Then write:

- **The card**: the epic's description, with its comments, to `<run>/card.md` (**Fetch an item**).
- **The PRD**: wherever the adapter keeps it (**Epic PRD**), to `<run>/prd.md`: the `# Spec` section of
  the epic's body, below the card. An epic without one follows
  [no-prd.md](no-prd.md).
- **Existing children**: each with its title and description, to `<run>/children.md`. They count towards
  coverage, and the breakdown proposes only new tickets beside them.

Done when the epic needs no design, and its card, PRD and children are in the run folder.

## 2. Survey the area

When a caller's folder holds `<run>/survey-area.md`, run no `survey-area`: its notes cover the area.
Otherwise, find the knowledge base: the `Knowledge base:` line in the `## Katana skills` block, else where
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
- **UI**: `yes` or `no`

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
explicitly left uncovered. From here the run asks nothing.

## 5. Write the tickets

Append `Generate a formal model of this design? -> no (the epic's design is agreed)` to the decisions
file. While the epic is labelled `needs-ui-design`, read [ui-design.md](ui-design.md). For each approved ticket, write its entry of the breakdown to `<run>/slice-<n>.md`, and run
`draft-issue` with `slice` set to it, `links` to `Epic: <epic link> · Spec: <PRD link>` (only `Epic:`
without a PRD link), `current-labels` empty, `available-labels` to the
epic's target's labels (**Labels**), and the ports `design`, `labels` and `report`. Each acceptance criterion cites a requirement the
ticket covers (`AC2 (R5)`), is false at the commit the implementer starts from, and sits under an
approved seam.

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

## 7. Publish

Nothing is previewed or asked. Publish in dependency order, blockers first. Each ticket takes the labels
its plan in `<run>/labels-<n>.json` adds, except that a ticket whose criteria keep a placeholder, or
whose `<run>/design-<n>/design.md` lists an open choice (a provisional design choice: recommended, not settled), is published
`needs-info` instead of `ready-for-agent`. A `missing` label follows [labels.md](labels.md).

- **Create an item** for each ticket, in the epic's target, with the epic as its parent, the
  blockers' ids as blocked by, and the labels, then move it as [moves.md](moves.md) says. Each
  ticket's description carries the WSJF block `wsjf` returned for it.
- **The epic**, once every ticket is published: move it to `ready`, as [moves.md](moves.md) says.
- **Cold-start anchors**: write each anchor's WSJF block into the anchor's current description
  (**Update an item**), with `wsjf`'s `upsert` script.
- **While no tracker tool is reachable**: hand back every ticket as text, with its `Blocked by:` line.

Then report each ticket's link, the **frontier** (**Frontier**): the tickets with no open
blocker. Then list:

- the `needs-info` tickets, each with the placeholders or open choices that made it so;
- each item a move left in place, with its katana state;
- the corrections each `<run>/report-<n>.md` lists;
- the scored tickets ranked, from `<run>/wsjf.json`, in the form `wsjf`'s "Showing a result" section
  (`callers.md`) gives, with the problems it listed;
- every requirement left uncovered, with its reason.

Done when every ticket has been published or handed back, the report has been shown, and the run
folder is removed.

## Run folder

Every port of the atomic skills this run calls is bound inside the **run folder**, `<run>`: the folder
`intake` or `build-up-spec` handed on when it invoked this skill in the same conversation, or else a fresh temporary
directory outside the working tree, created in step 1 with
`mktemp -d "${TMPDIR:-/tmp}/katana-slice-spec.XXXXXX"`.

Remove it (`rm -rf <run>`) at every end of the run, a handed-on folder included: after publishing,
after handing the tickets back as text, and at any stop once the folder exists, the `needs-tech-design`
stop included. A run abandoned mid-conversation leaves its folder to the operating
system.
