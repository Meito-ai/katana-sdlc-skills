---
name: triage-request
description: "Route an incoming request, free text, an automated error report or a backlog item, to answer, bug, feature, slice, ready or duplicate. Use when a request needs sorting before any work on it starts."
disable-model-invocation: true
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Triage request

Decide what an incoming request is and where it goes next: an `answer`, a `bug`, a `feature`, an epic to
`slice`, an item that is `ready` to build, or a `duplicate` of work already there. The route is one line
for the caller to route on.

The skill reads files and the code, and writes one file. It never closes an item as `wontfix`: rejecting work is a person's call. It judges the `candidates` it is handed, and says when it got none.

## Inputs

- **`input`** (required): the path of a file holding the request: free text, an automated report, or a
  backlog item as fetched (title, body, state, labels, children, comments).
- **`origin`** (required): where the request came from: `text` (free text), `report` (an automated
  error or bug report, from any reporting system) or `tracker` (a backlog item, which carries its
  labels).
- **`candidates`** (optional): the path of a file holding the backlog items the caller found that may
  track the same work, each with its id, title, state and body.
- **`readiness`** (optional): the path of a file holding `check-ready`'s report, or its `blocked:` line
  written to a file.
- **`area-notes`** (optional): the path of the area notes `survey-area` wrote.
- **`decisions`** (optional): the path of the run's decisions file, one line per settled answer:
  `<question> -> <answer> (<who answered>)`. When a question has several lines, the last one holds; a
  `(provisional)` line holds only until a person answers.
  Reads it as published Markdown: one wrapping code fence, with or without a language tag, is removed
  and a backslash before a punctuation mark is ignored. A non-blank line that is not `<question> ->
  <answer> (<who answered>)`, where `(provisional)` may stand for who answered, ends the run `blocked:
  decisions is malformed`.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): the path the [routing](#output-layout) is written to.

Writes its ports only on `done`, overwriting any file there, and no other file.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`. The file opens with the `Route:` line.
- `decision needed`: the goal or the kind is unclear. The reply ends with the block of the question
  that matched, with the recommendation from [Questions](#questions). The caller adds the answer to
  `decisions` and runs the skill again.

  ```
  Options: answer | change
  Recommendation: <answer or change> - <the reading the input supports best>
  decision needed: Does the requester want an answer or a change?
  ```

  ```
  Options: bug | feature
  Recommendation: <bug or feature> - <the reading the input supports best>
  decision needed: Does this report something broken or ask for something new?
  ```

- `blocked`: `blocked: <reason>`:
  - `missing <input>`, `origin is malformed`, `decisions is malformed`, or `output overwrites <input>`
    when `output` is the path of one of the inputs.
  - `item is closed`: the item under triage is in a closed state.
  - `no open child`: the item is an epic whose children are all closed.
  - `open blocker <id>`, `needs ui design`: `readiness` reports it.

## Steps

### 1. Read

Read every input and judge the [facts](#facts). Search the code and tests for behaviour the request asks
for or expects, by domain concept, starting from `area-notes` when passed, and record where you looked.

### 2. Route

Walk the [decision table](#decision-table) from row 1. The first row that matches decides.

### 3. Write

Write the [routing](#output-layout) to `output`. Then `done: <output>`.

## Facts

Each fact carries its source: the input, the area notes, the code, a candidate, `readiness` or
`decisions`. An answer in `decisions`, a provisional one included, replaces the agent's own judgment.

- **Goal**: `answer` (a question, diagnosis, opinion or estimate: "can we do X?", "how does Y work?"),
  `change`, or unclear. A `report` is always `change`. A question that describes behaviour failing is
  goal `change` and kind `broken`: a bug to reproduce, not to answer. While
  `decisions` answers `Does the requester want an answer or a change?` with `change`, row 4 never
  matches: the goal cannot revert, so the request never routes `answer`.
- **Kind**, for a change: `broken` (something that worked, or should work, and doesn't), `new` (a
  feature or an improvement), or unclear.
  - A `report` is broken, unless the report itself asks for a change.
  - When `origin` is `tracker`, the kind comes from the item's body, and a `bug` label is supporting
    evidence. When the body and the label disagree, the kind is unclear.
  - When `readiness` is `ready: …`, its `Bug:` line gives the kind.
- **Same work**: a candidate that tracks the same work, judged by domain concept, not by wording. The
  item under triage is never its own candidate, and one that `decisions` rules out
  (`Is this a duplicate of <id>? -> no`) does not count.
- **Already there**: code or tests that already give the behaviour the request asks for or expects. A
  location that `decisions` rules out (`Does <location> already give this behaviour? -> no`) does not
  count.
- **Epic**: the item carries the `Epic` label or an attached PRD. A child the file lists is open unless
  its state is a closed one.

Only `ready: …`, `slice first`, an open blocker and `needs ui design` decide a route alone. `needs spec`,
`needs reproduction`, `placeholder in criteria`, `needs-info` and `unconfirmed current behaviour`, and
no `readiness` at all, decide nothing: the row of the kind does. When `readiness` names a kind that
disagrees with the agent's own, the agent's judgment holds.

## Decision table

Rows are checked in order, and the first row that matches decides. Rows 3 and 7 catch every unknown and
rows 12 and 13 every known kind.

| # | When | Result |
|---|---|---|
| 1 | A required input is missing, `origin` is not `text`, `report` or `tracker`, `decisions` is malformed, or `output` is one of the inputs | `blocked: missing <input>`, `blocked: origin is malformed`, `blocked: decisions is malformed`, `blocked: output overwrites <input>` |
| 2 | The item under triage is closed | `blocked: item is closed` |
| 3 | The goal is unclear | `decision needed`: `Does the requester want an answer or a change?` |
| 4 | Goal is `answer` | `Route: answer` |
| 5 | A candidate tracks the same work | `Route: duplicate`, `Duplicate of: <candidate>` |
| 6 | The item is an epic with children | At least one open child: `Route: ready`, since the build picks from its open children. None open: `blocked: no open child` |
| 7 | The kind is unclear | `decision needed`: `Does this report something broken or ask for something new?` |
| 8 | Kind is `new`, and the behaviour is already there | `Route: duplicate`, `Duplicate of: <code location>` |
| 9 | `readiness` reports an open blocker, or `needs ui design` | `blocked: open blocker <id>`, `blocked: needs ui design` |
| 10 | `readiness` reports `ready: issue`, `ready: epic-as-issue` or `ready: trivial` | `Route: ready` |
| 11 | `readiness` reports `slice first` | `Route: slice` |
| 12 | Kind is `broken` | `Route: bug`. A behaviour already there is recorded as a match, not a duplicate |
| 13 | Kind is `new` | `Route: feature` |

## Questions

The question texts are fixed, so a line in `decisions` matches them on the next run.

| Question | Options | Recommendation |
|---|---|---|
| `Does the requester want an answer or a change?` | `answer`, `change` | The reading the input supports best. On a tie: `change`, because a change goes through a spec gate where a person sees it. |
| `Does this report something broken or ask for something new?` | `bug`, `feature` | The reading the input supports best. On a tie: `bug` for a `report`, otherwise `feature`. |

## Output layout

```
Route: <answer | bug | feature | slice | ready | duplicate>
Goal: <answer | change>
Next: <spec | implement | none>
Kind: <bug | idea | none>
Duplicate of: <candidate or code location | none>
Readiness: <check-ready's line | not passed>
Tracker search: <N candidates judged | not done>

## Evidence
- Rule <n>: <why it matched>
- Goal: <judgment>, from <source>
- Kind: <judgment>, from <source>
- Candidates: <id>: <same work | different>, <why>
- Already there: <where it looked>; <match or none>
```

- **`Goal:`**: `answer` gives `answer`, every other route gives `change`.
- **`Next:`**: `ready` gives `implement`. `bug`, `feature` and `slice` give `spec`. `answer` and
  `duplicate` give `none`.
- **`Kind:`** takes `restate-input`'s values, so a downstream step binds it straight to that skill's
  `kind`: `bug` gives `bug`, `feature` gives `idea`, and every other route gives `none`.
- **`Tracker search:`** is `not done` when `candidates` was not passed, and `0 candidates judged` for an
  empty file.
- **`Rule <n>`** names the table row that decided. The evidence also records a disagreement between
  `readiness` and the agent's kind.
