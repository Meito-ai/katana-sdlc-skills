---
name: build-up-spec
description: "Shape an idea, a raw backlog item or nothing at all into an epic with a PRD or an agent-sized issue: survey the area, grill, draft EARS requirements, frame the outcome, score WSJF, and publish it to the tracker, each drafting step an atomic katana skill. A product owner can defer the design to the engineer who refines it later."
disable-model-invocation: true
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
---

# Build up spec

Turn an idea into a backlog item that agents can build from. The item has one of two **levels**:

- An **epic** is more work than one agent session can hold. It is published as a **card** and a
  **PRD**, in `draft-prd`'s [templates](../draft-prd/templates.md), then sliced into issues by
  `slice-spec`.
- An **issue** is work one fresh agent session can finish end to end and verify. It is published in
  `draft-issue`'s [issue template](../draft-issue/issue-template.md).

Every statement in the item is **sourced**: it comes from the codebase, the knowledge base, a source
the user provided, or the user's own answer. A gap becomes a **placeholder** (`[add baseline]`,
`[add bound]`, …) for the team to fill in.

This skill is the flow: it reads and writes the tracker, grills the user, holds the preview and routes
on each step's result. The work between is done by atomic katana skills, which never ask anyone
anything: `survey-area`, `restate-input`, `draft-prd` or `draft-issue`, `outcome-framing` and `wsjf`.
Files carry everything between them, in the [run folder](#run-folder).

The user is asked in two places: grilling's rounds (step 4), where every decision is a numbered
question with a recommended answer, and the preview (step 8), where the finished item is checked once.
Every other step works through to its end and hands what needs deciding to one of those two. Only a
stop (a missing skill, a bug) and the hand-off after publishing speak to the user elsewhere.

One run shapes one feature: product, tech or compliance work. A bug (something broken) is out of
scope. Say so, and point the user to `bug-intake` (`/bug-intake <report>`), which turns a bug report
into an issue; when it is not installed, `/setup-katana-skills` adds it.

## Requirements

- **`grilling`** from `mattpocock/skills` >= v1.3.2. This skill's `apm.yml` declares it, but a repo
  that already pins `mattpocock/skills` keeps its own pin and subset, silently.
- **`survey-area`, `restate-input`, `draft-prd`, `draft-issue`, `draft-design`, `formal-model`,
  `outcome-framing` and `wsjf`**, the atomic katana skills the steps run, and **`slice-spec` and
  `issue-tracker`**, the katana skills this one hands off to and reads and writes the tracker through.
  `setup-katana-skills` installs them along with this one. Every tracker read and write is an operation
  of `issue-tracker`'s [contract](../issue-tracker/SKILL.md), named below in bold (**Fetch an item**,
  **Search**, …). While no tracker tool is reachable, step 8 hands the item back as text to paste.

## 1. Read the input

Check that `grilling` and every katana skill above is deployed (under `.claude/skills/<name>/` or
`.agents/skills/<name>/`). If any are missing, stop and name them, with the line that installs each one,
so a partly upgraded install stops before its first step. Then resolve the tracker's adapter, as
`issue-tracker` says, and create the [run folder](#run-folder).

Sort what the user gave, writing it to `<run>/input.md`:

- **Free text**: the idea to enrich.
- **Nothing**: skip step 3; grilling opens on the problem itself.
- **A tracker item** (an identifier or a URL): this run **refines it in place** (see
  [Refining in place](#refining-in-place)). Fetch it (**Fetch an item**): its title, description,
  comments, labels, parent, children and PRD. Write its card to `<run>/current-card.md` and its PRD to
  `<run>/current-prd.md`.
- **A URL or a file**: a source. Save a URL's page under `<run>/sources/`; a file stays where it is. Its
  facts count as sourced and are cited under `## Sources`.

If the user indicated a level ("an epic", "a small issue"), keep it as a starting assumption for step 4.

Decide whether this is a **design-deferred run**, where a product owner leaves the design (modules,
interfaces, contracts and testing seams) to the engineer who will refine the item later:

- **Deferred** when the user says so in their own words ("design is for the engineer").
- **Asked in grilling's first round** when the user says they are the product owner but not who
  designs: _shape the design now, or defer it to the engineer?_ Until it is answered, step 4 holds
  the Interfaces branch back.
- **Not deferred** otherwise. Every step then runs exactly as written, and the deferral notes in steps
  4, 5 and 8 do not apply.

A tracker item labelled `needs-design` is the engineer's turn, so its run is not deferred unless the
user defers again (see [Refining in place](#refining-in-place)).

Done when every part of the input is in the run folder, and the run is known to be design-deferred, not
deferred, or waiting on that question in grilling's first round.

## 2. Survey the area

Locate the **knowledge base**: the `Knowledge base:` line in the `## Katana skills` block, else where
`AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on
without one and say so in the preview.

Run `survey-area` with `item` set to `<run>/input.md`, `knowledge-base` to its path, and `output` at
`<run>/area-notes.md`. It runs in this session rather than in a sub-agent: `slice-spec` runs next in the
same window and builds on the same notes. Skip it when there is no input; grilling opens on nothing.

Then search the tracker for **duplicates** using the item's key terms (**Search**, in the `Backlog:`
line's target, or across every target), and list the open epics that could be its parent (**Search**,
for epics). Each overlapping item becomes a question for grilling's first round, with a recommended pick
among: refine it instead (it becomes the item refined in place), link it as related, mark the new item
as its duplicate (which ends the run), or carry on. With no `Backlog:` line, where to file the item is a
question for that round too, listing the targets (**List targets**).

Done when `survey-area` ended `done` (or was skipped), and every duplicate match has its question queued.

## 3. Restate

Skip this step when there is no input.

Run `restate-input` with `input` set to `<run>/input.md`, `kind` to `idea`, `sources` to the sources
from step 1, `area-notes` to `<run>/area-notes.md`, and `output` at `<run>/restatement.md`. Route on its
result:

- `done`: grilling's first round opens with this list: the problem, its type with its rationale, and
  each fact with its source and each gap as a placeholder, so the user can strike anything wrong. A type
  written as `open` is a question for that round.
- `blocked: not a feature`: the input reports a bug. Stop and point the user to `bug-intake`, as above.
- `blocked: <reason>`: stop and report the reason.

Done when the restatement is ready for grilling's first round.

## 4. Grill

Invoke `grilling` on the restated problem, or on nothing when there was no input.

Its **first round** opens with step 3's list of facts and placeholders, and asks, beside grilling's
own frontier, every question steps 1 to 3 queued: striking a wrong fact, each duplicate match, where
to file the item, and whether design is deferred. Each is numbered and carries a recommended answer,
like the rest of the round.

Append every answer the user settles, in every round, to the run's **decisions file**,
`<run>/decisions.md`: one line each, `<question> -> <answer> (<who answered>)`. It is what the drafting
skills draft from, and every statement drafted from it cites it as its source.

Besides whatever the problem itself raises, its design tree must reach these branches:

- **Beneficiary and measure**: who gains, which KPI, DORA metric, fitness function or obligation
  moves, and from what baseline. This gives step 6 facts to frame instead of placeholders to leave.
- **Scope boundary**: what is in scope, and what the user turns down. Everything turned down goes
  into `Out of scope`.
- **Rollout**: what existing users or consumers must change, install, migrate or rerun once this
  ships, and what breaks for them until they do. Settle the release impact here, against the release
  or compatibility rules the knowledge base states (a versioning policy, a bump table). An epic
  records it in `Implementation decisions`, an issue in `## What to build`.
- **Interfaces**: the modules, types and contracts the change touches. When design is deferred, skip
  this branch: the engineer grills it when refining the item.
- **Formal model**, when the change involves concurrency, distributed state, a protocol or a state
  machine whose invariants tests can't cover well and design is not deferred: ask once, as a numbered
  question with a recommendation, _generate a formal model?_ Never ask which tool.
- **Level**, asked last: propose epic or issue, with the reason. The test is: _can one fresh agent
  session finish it end to end and verify it?_
  - It's an epic if it has more than one slice that can be demoed on its own, needs decisions across
    several seams, or is more work than one session can hold.
  - An issue that delivers no value on its own (it fails `wsjf`'s value test) is a **task**, and
    needs a parent epic.

Every answer the user gives counts as sourced, through the decisions file.

Done when grilling's frontier is empty and the user has confirmed the level.

## 5. Draft the item

List the labels of the target the item will be filed in (**Labels**): the `Backlog:` line's target, or
the one answered in grilling's first round. Then run the drafting skill for the level:

- **Epic**: run `draft-prd`, with `output` at `<run>/epic.md` and `prd` at `<run>/prd.md`, `current-card`
  and `current-prd` for an item refined in place, and `epic-label` set to the adapter's `Epic label:`
  (on GitLab, the value for the `Tracker:` line's tier).
- **Issue**: run `draft-issue`, with `output` at `<run>/issue.md`, `prd` set to the parent epic's PRD
  (**Epic PRD**) and `links` to its first line when grilling chose a parent, and `current` for an item
  refined in place.

Pass both `decisions` set to `<run>/decisions.md`, `area-notes`, `restatement` and `sources` from the run
folder, `deferred` set to `yes` in a design-deferred run, which drafts no formal model, `formal-model`
set to grilling's answer to _generate a formal model?_ when it was asked, `type` from the restatement,
`current-labels` to the item's labels, `available-labels` to the target's, `label-map` from the names
`AGENTS.md` / `CLAUDE.md` or the knowledge base map these labels to, and the ports `design` at
`<run>/design/` (unless deferred), `labels` at `<run>/labels.json` and `report` at `<run>/report.md`.

The skill drafts the requirements under `draft-issue`'s [EARS rules](../draft-issue/ears.md), the design
sections through `draft-design` (or the design placeholders when deferred), the labels plan, and grounds
every statement before it ends. Route on its result:

- `done`: the draft is ready for the preview.
- `decision needed`: do not ask the user here. Keep the question, its options and its recommendation
  for step 8's preview. So the preview has a draft to show, append the recommended option to the
  decisions file as `<question> -> <option> (provisional)`, run the skill again, and mark the draft provisional.
- `blocked: <reason>`: stop and report the reason.

An issue under an epic that cites a requirement the PRD lacks gets the PRD's next free `R` number, listed
in `<run>/report.md` as an amendment for step 8.

Done when the drafting skill ended `done`.

## 6. Frame the outcome

- **Epic**: run `outcome-framing` with `<run>/epic.md` as `epic` and `<run>/framed.md` as `output`.
  It never asks anyone, so it returns one of three results:
  - `done: <path>`: take the title and description from the output block in that file.
  - `decision needed`: do not ask the user here. Keep the question, its options and its
    recommendation for step 8's preview. So the preview has a framing to show, run `outcome-framing`
    again with the same `epic` and `output` and `<run>/answers` holding the recommended option, take
    that output block, and mark it provisional.
  - `blocked: <reason>`: stop and report the reason.

  The card is assembled as `draft-prd`'s [templates](../draft-prd/templates.md) say: the `Spec:` line,
  then the description `outcome-framing` returned, then the `## WSJF` block. Step 8's preview is where
  the framing is checked. If the user rejects the rewrite there, keep the draft, placeholders included.
- **Issue**: `outcome-framing` only frames epics, so settle the parent instead: the epic chosen while
  grilling, or none. A task always has a parent.

Done when the epic has a framed title and card, or the issue's parent is settled.

## 7. Score WSJF

- **An epic, or an issue that passes `wsjf`'s value test**: score the draft with `wsjf`, which never
  reads or writes the tracker. First **fetch the reference items** through `issue-tracker`: the
  `WSJF scope:` line (read where [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it
  lives), and the open items at the draft's level in that scope, with their descriptions (**Search**).
  With no line, use the item's target. Write them to `<run>/references.json` and the draft (id or a key,
  title, description) to `<run>/targets.json`, and run `wsjf` with those files as `reference-items` and
  `targets`, the level, today's date, and `<run>/result.json` as `output`. Its `done` names
  `result.json`; step 8's preview is where the score is checked. This also applies to an item refined
  in place, because step 8 rewrites its description. `blocked: missing reference items` means the scope
  holds no open item: report it and leave the item without a score.
- **A task**: no score. Its `## WSJF` section reads `Inherits <epic>'s priority.`

Done when the item has a WSJF block, with each input's rationale and the rank, or the inherits line.

## 8. Preview and publish

1. **Ground.** `draft-prd` and `draft-issue` grounded every statement against its source before they
   ended, the knowledge base's release and compatibility rules included. Read the corrections they made
   from `<run>/report.md`. A correction that changes a decision the user accepted goes to them in the
   preview, as a question.
2. **Target.** Read the `Backlog:` line, where [Tracker lines](../issue-tracker/SKILL.md#tracker-lines)
   says it lives: a target in the tracker. Propose it, and let the user change it for this item.
   - When there is no such line, take the target answered in grilling's first round, and record it as
     the `Backlog:` line.
   - When the user changes the default, update the line.
   - Record it as `issue-tracker`'s [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says.
3. **Labels.** Read the plan the drafting skill wrote to `<run>/labels.json`: the labels to `add`, the
   labels to `remove`, and the added labels the target is `missing`. A design-deferred item gets
   `needs-design` and never `ready-for-agent`; an epic never gets `ready-for-agent`.
   - Each `missing` label (only ever `Epic`, `needs-design` or a type label) is offered in the preview,
     which says that publishing creates it (**Labels**). Publishing creates the offered labels the user
     did not strike; a struck label is left off the item.
   - When the user files the item in another target, append it to the decisions file, list that
     target's labels and run the drafting skill again with them.
   - Leave the tracker's own priority field unchanged: the WSJF block is the ranking.
4. **Preview.** This is the one check of the finished item. Open with what needs the user's judgement:
   the corrections grounding made, the open choices of `<run>/design/design.md`, the formal model with
   its check's result and scope (bounds, assumptions, what it leaves out) or its counterexample, a
   `decision needed` the drafting skill returned with its options and recommendation, `outcome-framing`'s
   `Changed` list (and, when it returned `decision needed`, that
   question with its options and recommendation, the framing shown as provisional), the open placeholders, and the labels offered for creation. Then show exactly what will be written: the title; the card and PRD,
   or the issue body; the labels, parent, related and duplicate links, and every text fallback the
   adapter applies to them; the target; any PRD amendment; and, for an item refined in place, what
   changes and what stays. Where the adapter declares a body limit, warn when a body exceeds it. Last,
   the WSJF score from `<run>/result.json`, in the form `wsjf`'s "Showing a result" section gives, with the problems it listed. Ask
   once: _publish / edit_. An edit goes back to the step that owns it, without a round of its own: append
   it to the decisions file, and run that step's skill again. The framing goes to `outcome-framing` (an
   answer to its question goes into `<run>/answers`, and `outcome-framing` runs again; a second
   `decision needed` is put in the next preview), a requirement, a seam or an answer to the drafting
   skill's question to step 5, a WSJF input to `wsjf` through its `overrides` input.
   Then show what changed, and ask again.
5. **Write.** Only after the answer to the preview is _publish_: the framed card, like everything else,
   reaches the tracker here and nowhere earlier.
   - For an item refined in place, first post its original title and description as a comment
     (**Comment**: `Original before build-up-spec, <date>`).
   - **Create an item** or **Update an item**: title, body, target, labels (`add` added, `remove`
     removed), parent and related items, leaving the state at the tracker's default.
   - For an epic, attach the PRD (**Epic PRD**), and point the card's `Spec:` line at it.
   - For an amendment, patch the parent PRD's `## Requirements` (**Epic PRD**).
   - Write the WSJF block `wsjf` returned into the item's description, and for each cold-start anchor
     write its block into the anchor's current description (**Update an item**), with `wsjf`'s `upsert`
     script.
   - While no tracker tool is reachable: hand back the card and PRD, or the issue, as text.
6. **Hand off.** An item labelled `needs-design` is not ready to slice or build: end the run with the
   command the engineer runs next, `/build-up-spec <item id>`. Otherwise, for an epic, ask
   _"slice it now?"_. A yes invokes `slice-spec` on it in this conversation, handing it the run folder:
   `slice-spec` reuses its area notes and decisions file, and removes the folder when it ends. A no ends
   the run with the command to run later: `/slice-spec <epic id>`.

Done when every write has succeeded and its link has been reported, or the text has been handed back,
and the run folder is removed or handed to `slice-spec`.

## Run folder

Every port of the atomic skills this run calls is bound inside the **run folder**, `<run>`: a fresh
temporary directory outside the working tree, created in step 1 with
`mktemp -d "${TMPDIR:-/tmp}/katana-build-up-spec.XXXXXX"`. Nothing in it needs to outlive the run:
grilling lives in the conversation, and the item lives in the tracker once published.

Remove it (`rm -rf <run>`) at every end of the run: after publishing, after handing the item back as
text, after marking it a duplicate, and at any stop. The one exception is the hand-off: when the user
says yes to _"slice it now?"_, `slice-spec` takes the folder over, and removes it when it ends. A run
abandoned mid-conversation leaves its folder to the operating system.

What it holds: `input.md`, `sources/`, `current-card.md` and `current-prd.md` (step 1); `area-notes.md`
(step 2); `restatement.md` (step 3); `decisions.md`, the **decisions file** (step 4 onwards: every
answer a gate settles, as `<question> -> <answer> (<who answered>)`); `epic.md`, `prd.md` or `issue.md`,
`design/`, `labels.json` and `report.md` (step 5); `framed.md` and `answers` (step 6); and
`references.json`, `targets.json` and `result.json` (step 7).

## Refining in place

An existing tracker item given as input keeps its identity: the run rewrites it rather than creating a
copy.

- Comments, assignee, state, cycle and existing relations stay as they are. Labels are only ever
  added, except that `needs-design` and `ready-for-agent` replace each other (step 8).
- **A `needs-design` item** is the engineer filling in the design. Step 4 grills the Interfaces branch,
  and step 5's drafting skill drafts the seams, the implementation decisions (epic) and the key
  interfaces (issue) in place of their design placeholders. The accepted requirements stay unless grilling changes them, and
  an epic's PRD is updated in place. When the user has accepted every design section, step 8 removes
  `needs-design` and gives an issue `ready-for-agent` (or `needs-info`, while its criteria still hold
  a placeholder).
- The original title and description are posted as a comment before the rewrite (step 8).
- **Issue → epic**, when grilling finds more work than one session can hold: mark it an epic the way
  the adapter's `## Epics` says, attach a PRD, and rewrite the description as a card. Existing
  children stay, and `slice-spec` counts them towards coverage before it proposes new slices.
- **Epic → issue**, only when it has no children: its PRD stays attached, with its first line
  changed to `Superseded: folded into <issue link> on <date>`. Nothing is deleted.
- An existing epic without a PRD gets one. An existing `## WSJF` block is re-scored in step 7.
