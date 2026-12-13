---
name: intake
description: "Route any request, free text, an error report or a tracker item, to the right flow: answer it, shape a bug or a feature, slice an epic, or build a ready issue."
disable-model-invocation: true
metadata:
  adapted-from: "https://github.com/warpdotdev/warp-factory-examples/tree/dd169643/examples/warp-default-blueprint"
  adapted-license: "MIT, Denver Technologies, Inc. (Warp); see LICENSE-warp-factory-examples"
---

# Intake

Hand it any request: free text, an error or bug report, or a tracker item. It decides what the request
is and runs the flow that fits, so nobody has to pick one. It is the local prototype of a factory's
intake stage: the same chain, with `triage-request` writing the same `Route:`, `Goal:` and `Next:` lines.

This skill is the flow; atomic katana skills do the work, and leave every question to it. It asks a
person nothing. A question a skill returns is answered with its recommendation, added to the decisions
as `<question> -> <option> (provisional)`, and the next flow's gate shows it to a person. Its only
tracker writes are the ones for a duplicate: it never closes an item as `wontfix`, which only a person decides in
`build-up-spec` or `bug-intake`.

## Requirements

- **`survey-area`, `check-ready` and `triage-request`**, the atomic skills the steps run, and
  **`issue-tracker`**, whose [contract](../issue-tracker/SKILL.md) operations are named below in bold.
  Before step 1, check that each is deployed (`.claude/skills/<name>/` or `.agents/skills/<name>/`);
  when one is missing, stop with `blocked: <name> not installed` and `/setup-katana-skills` to install it.
- **In a factory repo** (its `AGENTS.md` carries the `<!-- factory-repo:start -->` marker): `resolve-workspace`,
  checked the same way. Without the marker the run needs no resolver and runs as before.
- **`bug-intake`, `build-up-spec`, `slice-spec` and `implement-issue`**, the flows it hands off to. The
  route decides which one is needed, so step 3 checks that one.

## Passing results

Every result stays in this conversation, and each skill takes it inline: the request, its origin, its
sources, the candidates, the area notes, the readiness report and the routing. The run writes no file.
Wherever passed, `item` is the request, `area-notes` what `survey-area` returned, `knowledge-base` the
one step 1 located, `verification-map` the pack step 1 resolved, `workspace` what `resolve-workspace`
returned in step 1, and `label-map` the names `AGENTS.md` / `CLAUDE.md` or the knowledge base give the
katana labels.

Pass each skill every result this run holds that the skill takes as an input, inline; leave an
optional input out only while the run holds none.

A step lists only the results it routes itself: otherwise `done` goes on to the next step, and any `blocked: <reason>` stops the run and reports it.

The **decisions** hold every answer, one line each: `<question> -> <answer> (<who answered>)`. A flow it
hands off to takes them, so an answer is never asked twice.

## 1. Read the input

Resolve the tracker's adapter as `issue-tracker` says. Take what the user gave as the request, and
its **origin**:

- **Free text**: `text`.
- **A tracker item** (an identifier or a URL): `tracker`. Fetch it (**Fetch an item**): its title, body,
  state, labels, children and comments are the request. For an epic or an issue under one, fetch the
  epic's PRD (**Epic PRD**); when the item has blockers, list them, one `<id>: <state>` line each.
- **An automated report** (an error from a reporting system, a stack trace, an alert): `report`.
- **A URL or a file** that is none of these: a source. Fetch a URL's page; a file stays where it is. Its
  facts are part of the request.

Locate the **knowledge base**: the `Knowledge base:` line in the `## Katana skills` block, else where
`AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on
without one and say so in the report. Resolve the **verification pack** the same way:
`verification-map` is the `Verification:` line under `### Implementation` in the katana block of
`AGENTS.md`, else `CLAUDE.md`. When it is unset or `none`, the run holds no pack and runs unchanged.

Resolve the **workspace** only when `AGENTS.md` carries the `<!-- factory-repo:start -->` marker: run
`resolve-workspace` with `item`, `scope` (the item's `## Repository scope`, else its epic PRD's) and
`decisions`. On `decision needed`, append `<question> -> <recommended option> (provisional)` and run it
again; the next flow's gate shows the line to a person. Without the marker, the run holds no
`workspace` and runs unchanged.

Then **search the tracker** (**Search**, in the `Backlog:` line's target or every target; read where
[Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives) for open and closed items that
may track the same work, by the request's key terms, leaving out the item itself. Each, with its id,
title, state and body, is a **candidate**; a search that finds nothing leaves the list empty. While no
tracker tool is reachable, there is no list: `triage-request` then says the search was not done.

Done when the request and its origin are known, and the search is done or reported unreachable.

## 2. Triage the request

Run `survey-area`, then `check-ready` with the epic's PRD as `prd`, the blockers as `blockers`, and
`label-map`, `decisions` and `area-notes`. Its result is the **readiness**: its report after `done`, or
its `blocked` line, which is a fact about the request, not a stop.

Run `triage-request` with `input` set to the request, and `origin`, the candidates, `readiness`,
`area-notes` and `decisions`. Route on its result:

- `done`: step 3, on its `Route:` line.
- `decision needed`: if `decisions` already answers that question, stop with `blocked: routing loop`
  and name the question. Otherwise append `<question> -> <recommended option> (provisional)` to the
  decisions, and run `triage-request` again.

Done when `triage-request` has ended `done`.

## 3. Hand off

Hand off by route, asking nothing:

| Route | Goes to |
|---|---|
| `bug` | `bug-intake` |
| `feature` | `build-up-spec` |
| `slice` | `slice-spec` |
| `ready` | `implement-issue` |
| `answer` | [the answer step](answer.md) |
| `duplicate` | the duplicate, below |

A route that names a flow needs it deployed: when it is not, stop with `blocked: <flow> not installed`
and the line that installs it, `apm install <flow>@katana`.

**A flow.** Run it in this conversation on the item: its identifier, or the request's text.
`bug-intake`, `build-up-spec` and `slice-spec` take the request, its sources, the decisions, the
`workspace` and the area notes from this conversation, and run no `survey-area` of their own. `slice-spec` takes the epic's
identifier with it. `implement-issue` starts from the item. The run ends when the flow does.

**The answer step.** When this run has already answered, stop with `blocked: routing loop`, naming
`Does the requester want an answer or a change?`. Otherwise follow [answer.md](answer.md), and give the
answer in the reply. Route on its last line:

- `Change needed: no`: the run ends with the answer. A tracker item stays open and uncommented.
- `Change needed: yes`: append `Does the requester want an answer or a change? -> change (provisional)`
  to the decisions, add the answer's findings to the request under `## Findings`, as a source, and run
  `triage-request` again, as step 2 says.

**A duplicate.** `Duplicate of:` names a candidate or a code location. Nobody is asked. For a candidate,
in this order:

1. Comment on the original with the input's text (**Comment**).
2. For a tracker input, close it as the original's duplicate (**Close as duplicate**), which records
   the relation. Free text and a report have nothing to close.
3. Stop, reporting the links of the original and of the closed input.

For a code location, report it and stop: there is no item to write to. To undo a wrong call, a person
reopens a closed input, then runs this flow again with `Is this a duplicate of <id>? -> no` in the
decisions; a closed input ends `blocked: item is closed`.

Done when the flow has ended, the answer is given, or the duplicate is reported.
