---
name: build-up-spec
description: "Shape an idea, a backlog item or nothing into an epic with a PRD or an agent-sized issue: survey, grill, draft EARS requirements, frame the outcome, score WSJF, publish. The design can be deferred."
disable-model-invocation: true
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-from: "https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Build up spec

Turn an idea into a backlog item agents can build from: an **epic**, more work than one agent session
can hold, published as a **card** and a **PRD** in `draft-spec`'s [templates](../draft-spec/templates.md)
and sliced by `slice-spec`; or an **issue**, which one fresh session can finish and verify, in
`draft-spec`'s [issue template](../draft-spec/issue-template.md). Every statement is **sourced**: the
code, the knowledge base, a source the user gave, or their answer. A gap becomes a **placeholder**.

This skill is the flow; atomic katana skills do the work between its gates. The user is asked in grilling's rounds (step 4) and the
preview (step 8); elsewhere only a stop and the hand-off speak.

One run shapes one feature: product, tech or compliance work. A bug (something broken) is out of
scope. Say so, and point the user to `bug-intake` (`/bug-intake <report>`).

## Requirements

- **`grilling`** from `mattpocock/skills` >= v1.3.2. This skill's `apm.yml` declares it, but a repo
  that already pins `mattpocock/skills` keeps its own pin and subset, silently.
- **`survey-area`, `draft-spec`, `draft-design`, `outcome-framing` and `wsjf`**, the atomic skills the
  steps run, and **`slice-spec` and `issue-tracker`**, which this one hands off to and reads and writes
  the tracker through: each tracker operation of its [contract](../issue-tracker/SKILL.md) is named
  below in bold.
- **When installed:** `bug-intake`, which takes a handed-on request the restatement finds to be a bug
  ([restate.md](restate.md)); checked only if that hand-off triggers.

## Passing results

Short results stay in this conversation, and each skill takes them inline: the input, its sources, the
restatement, the area notes, the decisions, and the label plan and report `draft-spec` returns. Only a
port a skill writes as a file goes in the **scratch directory**, `<tmp>`: `draft-spec`'s `output`,
`prd` and `design`, `outcome-framing`'s `output`, and `wsjf`'s files. Make it the first time one is
needed, with `mktemp -d "${TMPDIR:-/tmp}/katana-build-up-spec.XXXXXX"`, outside the working tree, and
remove it as the run ends, however it ends. No other flow reads it: a hand-off passes what the next flow
needs in the conversation.

Wherever passed, `area-notes` is what `survey-area` returned, `restatement` step 3's, `sources` step 1's
sources, `knowledge-base` the one step 2 located, and `label-map` the names `AGENTS.md` / `CLAUDE.md` or
the knowledge base give the katana labels.

Pass each skill every result this run holds that the skill takes as an input, inline; leave an
optional input out only while the run holds none.

A step lists only the results it routes itself: otherwise `done` goes on to the next step, and any `blocked: <reason>` stops the run and reports it.

The **decisions** hold every answer, one line each: `<question> -> <answer> (<who answered>)`. A
request `intake` or `bug-intake` hands on arrives with its decisions, area notes and sources.

## 1. Read the input

Check that every required skill above is deployed (`.claude/skills/<name>/` or `.agents/skills/<name>/`), and
name any missing one with the line that installs it, so a partly upgraded install stops before its first
step. Resolve the tracker's adapter as `issue-tracker` says.

Sort what the user gave:

- **Free text**: the idea to enrich.
- **Nothing**: skip `survey-area` and step 3; grilling opens on the problem itself.
- **A tracker item** (an identifier or a URL): the run refines it in place: read
  [refining.md](refining.md).
- **A URL or a file**: a source. Fetch a URL's page; a file stays where it is. Its facts are cited
  under `## Sources`.

A level the user names ("an epic") is step 4's starting assumption. When the user leaves the design to
the engineer, or says they are the product owner, it may be a **design-deferred run**: read
[deferred.md](deferred.md), which may queue a question for grilling's first round.

## 2. Survey the area

Locate the **knowledge base**: the `Knowledge base:` line in the `## Katana skills` block, else where
`AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on
without one and say so in the preview.

When a caller handed on area notes, run no `survey-area`: they cover the area. Otherwise run
`survey-area` with `item` set to the input, in this session: `slice-spec` reuses its notes.

Search the tracker (**Search**, in the `Backlog:` line's target or every target) for **duplicates** by
the item's key terms, and for open epics that could be its parent. An item that tracks the same work
ends the run; any other match is a question for grilling's first round, as [duplicates.md](duplicates.md)
says. With no `Backlog:` line, where to file
the item is one too, listing the targets (**List targets**).

## 3. Restate

Restate the input as an idea, as [restate.md](restate.md) says; input that reports a bug goes where it
says. Grilling's first round opens with the restatement: the problem, its type with its rationale, each
fact with its source and each gap as a placeholder, for the user to strike. A type written `open` is a
question for that round.

## 4. Grill

Invoke `grilling` on the restated problem, or on nothing. Its **first round** opens with step 3's list
and asks every question steps 1 to 3 queued, each numbered with a recommended answer.

Append every answer the user settles, in every round, to the **decisions**: one line each,
`<question> -> <answer> (<who answered>)`. `draft-spec` drafts from them, and cites them as the source.

The design tree must reach each branch [branches.md](branches.md) lists, the level last. An issue that
fails `wsjf`'s value test is a **task**, and needs a parent epic.

A user who decides the work will not be done ends the interview: read [wontfix.md](wontfix.md).

Done when grilling's frontier is empty and the user has confirmed the level.

## 5. Draft the item

List the target's labels (**Labels**), and run `draft-spec` at the level grilling settled: for an
**epic** as [epic.md](epic.md) says; for an **issue** with `links` set to the parent's first line when
grilling chose one, and that parent's PRD (**Epic PRD**) as `parent-prd`. Pass `decisions`,
`restatement`, `area-notes`, `sources`, `label-map`, `deferred`
set to `yes` in a design-deferred run, `type` from the restatement, `current-labels` to the item's
labels, `available-labels` to the target's, `output` at `<tmp>/draft.md`, and `design` at `<tmp>/design/`
(unless deferred). The decisions' UI design answer reaches the label plan. Route on its result:

- `decision needed`: keep the question, its options and its recommendation for step 8's preview. So the
  preview has a draft to show, append the recommended option to the decisions as `<question> ->
  <option> (provisional)`, run the skill again, and mark the draft provisional.

## 6. Frame the outcome

- **Epic**: run `outcome-framing` as [epic.md](epic.md) says.
- **Issue**: settle the parent instead: the epic chosen while grilling, or none. A task always has one.

## 7. Score WSJF

A **task** gets no score: its `## WSJF` section reads `Inherits <epic>'s priority.` Otherwise, **fetch
the reference items** through `issue-tracker`: the open items at the draft's level in the `WSJF scope:` line's scope (read where
[Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives; else the item's target), with
their descriptions (**Search**). Write them to `<tmp>/reference-items.json`, the draft (a key, title,
description) to `<tmp>/targets.json`, and run `wsjf` with the level, today's date and `output` at
`<tmp>/wsjf.json`.
`blocked: missing reference items`: report it, and leave the item without a score.

## 8. Preview and publish

1. **Ground, target and label** the item, and **preview** it, as [preview.md](preview.md) says: the
   one check of the finished item. Ask once: _publish / edit_. An edit goes back to the step that owns
   it, as [edits.md](edits.md) says.
2. **Write.** Only after _publish_ does anything reach the tracker.
   - **Create an item**, or **Update an item** as [refining.md](refining.md) says: title, body,
     target, labels, parent and related items. An epic's PRD is written as [epic.md](epic.md) says; an
     amendment patches the parent PRD's `## Requirements` (**Epic PRD**). Then move the item by its
     labels, as [moves.md](moves.md) says (an epic, as [epic.md](epic.md) says).
   - Write the WSJF block `wsjf` returned into the item's description, and each cold-start anchor's block into the
     anchor's current description (**Update an item**), with `wsjf`'s `upsert` script.
   - While no tracker tool is reachable: hand back the card and PRD, or the issue, as text.
3. **Hand off.** An item labelled `needs-tech-design` ends the run with the command the engineer runs next,
   `/build-up-spec <item id>`. An epic not labelled `needs-tech-design` goes on to `slice-spec`, without a question, as [epic.md](epic.md) says.

Done when every write has succeeded and its link has been reported, or the text has been handed back.
