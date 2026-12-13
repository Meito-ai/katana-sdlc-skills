---
name: triage-request
description: "Route an incoming request, free text, an automated error report or a backlog item, to answer, bug, feature, slice, ready or duplicate. Use when a request needs sorting before any work on it starts."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/f3fc5632/skills/engineering/triage"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Triage request

Classify an incoming request into one route (`answer`, `bug`, `feature`, `slice`, `ready`, `duplicate`) from
its inputs and code. Never close an item as `wontfix` (a person's call); judge only the `candidates` passed.

## Inputs

Text inputs accept inline text or a file path.

- **`input`** (required): free text, automated report, or fetched backlog item (title, body, state, labels,
  children, comments).
- **`origin`** (required): `text`, `report` (automated error/bug report), or `tracker` (backlog item with
  labels).
- **`candidates`** (optional): backlog items (`id`, `title`, `state`, `body`) that may track the same work;
  empty if search found none.
- **`readiness`** (optional): `check-ready` report or `blocked:` line.
- **`area-notes`** (optional): `survey-area` output.
- **`decisions`** (optional): `<question> -> <answer> (<who answered>)` lines; last line wins,
  `(provisional)` holds until a person answers. Normalized published Markdown (unwrap one fence, unescape
  `\` before punctuation).

## Outputs

Returns [Output layout](#output-layout) inline above the result line.

- **`output`** (optional): file path to also write the routing to.

## Results

Last line of the reply is exactly one result:

- `done`: `done`, or `done: <output>` when `output` is passed (routing opens with `Route:`).
- `decision needed`: goal or kind unclear; end with the matching block (caller adds answer to `decisions`
  and reruns):

  ```
  Options: answer | change
  Recommendation: <answer or change> - <best supported; tie -> change, reviewed at spec gate>
  decision needed: Does the requester want an answer or a change?
  ```

  ```
  Options: bug | feature
  Recommendation: <bug or feature> - <best supported; tie -> bug for origin=report, else feature>
  decision needed: Does this report something broken or ask for something new?
  ```

- `blocked`: `blocked: <reason>` — see [Decision table](#decision-table) rows 1, 2, 6, 9.

## Steps

1. Validate inputs, judge [Facts](#facts), and search code/tests by domain concept (from `area-notes` when
   given), noting where you looked.
2. Walk [Decision table](#decision-table) from row 1; first matching row decides.
3. Emit [Output layout](#output-layout) (writing `output` if passed), then `done` or `done: <output>`.

## Facts

Cite each fact's source (`input`, `area-notes`, code, candidate, `readiness`, `decisions`). Any `decisions`
entry (including `(provisional)`) overrides agent judgment.

- **Goal** (`answer` | `change` | unclear): `answer` = question, diagnosis, opinion, or estimate. `origin`
  `report` is always `change`. A question describing failing behaviour is `change` + `broken`. When
  `decisions` answers `Does the requester want an answer or a change? -> change`, row 4 never matches.
- **Kind** (`broken` | `new` | unclear): `origin` `report` is `broken` unless asking for a change. For
  `origin` `tracker`, read body with `bug` label as supporting evidence; disagreement -> unclear. `readiness`
  `ready: …` suggests kind via `Bug:`, but agent judgment wins on disagreement (note in Evidence).
- **Same work**: candidate for the same domain concept (never self); excluded by
  `Is this a duplicate of <id>? -> no`.
- **Already there**: code/tests already delivering requested/expected behaviour; excluded by
  `Does <location> already give this behaviour? -> no`.
- **Epic**: `Epic` label or attached PRD; children are open unless closed.
- **`readiness` scope**: only `ready: …`, `slice first`, open blocker, and `needs ui design` route alone;
  `needs spec`, `needs reproduction`, `placeholder in criteria`, `needs-info`, `unconfirmed current
  behaviour`, or omitted `readiness` fall through to kind rows.

## Decision table

| # | When | Result |
|---|---|---|
| 1 | Required input missing/unreadable; invalid `origin`; malformed `decisions` line | `blocked: missing <input>`, `origin is malformed`, or `decisions is malformed` |
| 2 | Item is closed | `blocked: item is closed` |
| 3 | Goal unclear | `decision needed`: `Does the requester want an answer or a change?` |
| 4 | Goal `answer` | `Route: answer` |
| 5 | Candidate tracks same work | `Route: duplicate`, `Duplicate of: <candidate>` |
| 6 | Epic with children | Open child -> `Route: ready`; none open -> `blocked: no open child` |
| 7 | Kind unclear | `decision needed`: `Does this report something broken or ask for something new?` |
| 8 | Kind `new` + already there | `Route: duplicate`, `Duplicate of: <code location>` |
| 9 | `readiness` open blocker or `needs ui design` | `blocked: open blocker <id>` or `blocked: needs ui design` |
| 10 | `readiness` is `ready: issue` / `epic-as-issue` / `trivial` | `Route: ready` |
| 11 | `readiness` is `slice first` | `Route: slice` |
| 12 | Kind `broken` | `Route: bug` (already-there goes in Evidence, not duplicate) |
| 13 | Kind `new` | `Route: feature` |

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
- Rule <n>: <why matched>
- Goal: <judgment>, from <source>
- Kind: <judgment>, from <source>
- Candidates: <id>: <same work | different>, <why>
- Already there: <where looked>; <match or none>
```

Field maps: write only the exact value on each header line (keep explanations under `## Evidence`). `Goal:` `answer` for `answer`, else `change`; `Next:` `implement` (`ready`), `spec`
(`bug`/`feature`/`slice`), `none` (`answer`/`duplicate`); `Kind:` `bug` (`bug`), `idea` (`feature`), else
`none`; `Tracker search:` `not done` if `candidates` omitted, `0 candidates judged` if empty. Note any
`readiness`-vs-agent kind disagreement in Evidence.
