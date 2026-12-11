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
person nothing. A question a skill returns is answered with its recommendation, written to the decisions
file as `<question> -> <option> (provisional)`, and the next flow's gate shows it to a person. Its only
tracker writes are the ones for a duplicate: it never closes an item as `wontfix`, which only a person decides in
`build-up-spec` or `bug-intake`.

## Requirements

- **`survey-area`, `check-ready` and `triage-request`**, the atomic skills the steps run, and
  **`issue-tracker`**, whose [contract](../issue-tracker/SKILL.md) operations are named below in bold.
  Before step 1, check that each is deployed (`.claude/skills/<name>/` or `.agents/skills/<name>/`);
  when one is missing, stop with `blocked: <name> not installed` and `/setup-katana-skills` to install it.
  Load every helper or target flow by reading its deployed `SKILL.md` directly (not via the `Skill` tool).
- **`bug-intake`, `build-up-spec`, `slice-spec` and `implement-issue`**, the flows it hands off to. The
  route decides which one is needed, so step 3 checks that one.

## Bindings and routing

Every port lies in the [run folder](#run-folder), `<run>`. Unless a step names another path, every input and port binds by name: a file to `<run>/<name>.md`, a directory to `<run>/<name>/`, and `output` to `<run>/<skill>.md`, ending `.json` for a JSON file. A skill run once per round or per ticket adds `-<n>` to each of its ports, as in `<run>/review-change-<n>.md`. An optional input is passed when its file exists, an optional port only when the step names it, and every path is still passed explicitly.

Wherever passed, `item` is `<run>/input.md`, `area-notes` `<run>/survey-area.md`, `knowledge-base`
the one step 1 located, and `label-map` the names `AGENTS.md` / `CLAUDE.md` or the knowledge base give
the katana labels.

A step lists only the results it routes itself: otherwise `done` goes on to the next step, and any `blocked: <reason>` stops the run and reports it.

The **decisions file**, `<run>/decisions.md`, holds every answer, one line each:
`<question> -> <answer> (<who answered>)`. A flow it hands off to reads it, so an answer is never asked
twice.

## 1. Read the input

Create the [run folder](#run-folder), and resolve the tracker's adapter as `issue-tracker` says. Write
what the user gave to `<run>/input.md`, and take its **origin**:

- **Free text**: `text`.
- **A tracker item** (an identifier or a URL): `tracker`. Fetch it (**Fetch an item**) and write its
  title, body, state, labels, children and comments. Write the same text to `<run>/current.md`, which
  the flows that refine an item in place read. For an epic or an issue under one, write the epic's PRD
  (**Epic PRD**) to `<run>/prd.md`; when the item has blockers, write them to `<run>/blockers.md`, one
  `<id>: <state>` line each.
- **An automated report** (an error from a reporting system, a stack trace, an alert): `report`.
- **A URL or a file** that is none of these: a source. Save a URL's page under `<run>/sources/`; a file
  stays where it is. Its facts are part of the input.

Locate the **knowledge base**: the `Knowledge base:` line in the `## Katana skills` block, else where
`AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on
without one and say so in the report.

Then **search the tracker** (**Search**, in the `Backlog:` line's target or every target; read where
[Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives) for open and closed items that
may track the same work, by the request's key terms, leaving out the item itself. Write each, with its
id, title, state and body, to `<run>/candidates.md`; a search that finds nothing writes an empty file.
While no tracker tool is reachable, write no file: `triage-request` then says the search was not done.

Done when `<run>/input.md` and its origin are known, and the search is done or reported unreachable.

## 2. Triage the request

Run `survey-area`, then `check-ready` with `prd`, `blockers`, `label-map`, `decisions` and `area-notes`. A `blocked` line from `check-ready`
is a fact about the request, not a stop: write that line to `<run>/readiness.md`. After `done`, write its
report there.

Run `triage-request` with `origin`, `candidates`, `readiness`, `area-notes` and `decisions`. Route on
its result:

- `done`: step 3, on its `Route:` line.
- `decision needed`: if `decisions` already answers that question, stop with `blocked: routing loop`
  and name the question. Otherwise append `<question> -> <recommended option> (provisional)` to the
  decisions file, and run `triage-request` again.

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

**A flow.** Run it in this conversation on the item (its identifier, or the text of `<run>/input.md`).
`bug-intake`, `build-up-spec` and `slice-spec` take the run folder, its decisions file and area notes included, and run no `survey-area` of their own; they reuse any other output already in it only when its skill would run with the same inputs. `slice-spec` takes the epic's identifier with it. `implement-issue` keeps its own run folder: it starts from the item. The run ends when the flow does.

**The answer step.** When `<run>/answer.md` exists, the step has already run: stop with `blocked: routing
loop`, naming `Does the requester want an answer or a change?`. Otherwise follow [answer.md](answer.md),
write the answer to `<run>/answer.md`, and give it in the reply. Route on its last line:

- `Change needed: no`: the run ends with the answer. A tracker item stays open and uncommented.
- `Change needed: yes`: append `Does the requester want an answer or a change? -> change (provisional)`
  to the decisions file, add `<run>/answer.md`'s findings to `<run>/input.md` under `## Findings`, as a source,
  and run `triage-request` again, as step 2 says.

**A duplicate.** `Duplicate of:` names a candidate or a code location. Nobody is asked. For a candidate,
in this order:

1. Comment on the original with the input's text (**Comment**).
2. For a tracker input, close it as the original's duplicate (**Close as duplicate**), which records
   the relation. Free text and a report have nothing to close.
3. Stop, reporting the links of the original and of the closed input.

For a code location, report it and stop: there is no item to write to. To undo a wrong call, a person
reopens a closed input, then runs this flow again with `Is this a duplicate of <id>? -> no` in the
decisions file; a closed input ends `blocked: item is closed`.

Done when the flow has ended, the answer is given, or the duplicate is reported.

## Run folder

Every port of the atomic skills this run calls is bound inside the **run folder**, `<run>`: a fresh
temporary directory outside the working tree, created in step 1 with
`mktemp -d "${TMPDIR:-/tmp}/katana-intake.XXXXXX"`. Nothing in it outlives the run.

Remove it (`rm -rf <run>`) at every end of the run: after the flow it handed to ends (a flow that takes
the folder over may have removed it already), after the answer, after a duplicate, and at any stop. A run
abandoned mid-conversation leaves its folder to the operating system.
