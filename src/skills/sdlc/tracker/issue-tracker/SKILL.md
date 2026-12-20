---
name: issue-tracker
description: "The tracker contract katana skills read and write through. Use when a skill reads or writes a tracker item or a Tracker, Backlog or WSJF scope line, or asked which tracker a repo uses."
---

# Issue tracker

SDLC flows stay tracker-blind by calling the 12 **operations** below through an **adapter**: a shipped file
in [`trackers/`](trackers) or a host-repo file. Missing native features use the operation's **text
fallback**, shown verbatim in previews.

## Resolve the adapter

Before the first operation:

1. **Read `Tracker:`** under `### Issue tracker` in `## Katana skills` (or the local file per
   [Tracker lines](#tracker-lines)), stripping any trailing period:
   - Shipped name (`linear`, `github`, `jira`, or `gitlab (free)` / `gitlab (premium)`) ->
     `trackers/<name>.md` (tier selects mode in `trackers/gitlab.md`).
   - Repo-relative path -> host repo's adapter file.
   - Unknown or missing file -> stop before writing and name the line.
2. **No `Tracker:` line**: infer `linear` from a Linear team/project or `github` from `owner/name` in
   `Backlog:` / `WSJF scope:`, and record it.
3. **Nothing to infer**: ask the user (shipped trackers + "other") and record it. For "other", stop and
   name `/setup-katana-skills`.
4. **Read adapter & run `## Check`**: if Check fails, treat tracker as [Unreachable](#unreachable) and name
   the failed check.

## Tracker lines

Lines: `Tracker:`, `Board:`, `States:` (under `### Issue tracker`), `Backlog:` (`### Backlog items`),
`WSJF scope:` (`### WSJF`). `Backlog:` is where items are filed; `Board:` is the board moves use, only
when the adapter's **Move an item** keeps moves apart from filing (a GitHub Project as `<owner>/<number>`).
`States: <katana state>=<tracker state>, …` maps `needs-info`, `needs-spec`, `needs-tech-design`,
`needs-ui-design`, `ready`, `in-progress`, `in-review`, and `wontfix` (`in-progress` and `in-review` are
optional, independent execution moves); `States: none` records a deliberate labels-only choice.
Respect any repo `label-map` when reading, adding, removing, or checking Katana labels.
To change existing tracker settings, name `/setup-katana-skills tracker`.

- **Local file**: if `Tracker lines: local, see <file>` is set, read/write all tracker lines in that file's
  `## Katana skills` block only.
- **Committed block**: otherwise write to `AGENTS.md` (and `CLAUDE.md` if it exists without referencing
  `AGENTS.md`), creating the block/subsections if missing.
- **Public repo gate**: before writing tracker lines to a committed file, check visibility
  (`gh repo view --json visibility` / `glab repo view`). If public or unknown, ask whether to use a
  gitignored local file (e.g. `CLAUDE.local.md` or bare-clone container's `CLAUDE.md`, recording
  `Tracker lines: local, see <file>` in the committed block) or commit anyway. Leave changes uncommitted.

## Operations

An **id** is the tracker's key (`ENG-12`, `#42`, `PROJ-7`); a **target** matches `Backlog:`.

### 1. List targets
- **In**: none or parent target. **Out**: targets available for filing.
- **Fallback**: ask the user.

### 2. Fetch an item
- **In**: id or URL. **Out**: title, body, state, author, labels, comments, attachments, parent, children,
  relations (`blocked by`, `blocks`, `related`, `duplicate of`), and epic PRD.
- **Fallback**: `Part of <id>`, `Blocked by: <id>, …`, `Related: <id>, …`, and `# Spec` section.

### 3. Search
- **In**: key terms in a target; epics in a target; or open items at one level (`epic`/`issue`) in a target.
  **Out**: open items (`id`, `title`, `labels`, `body`).
- **Fallback**: epics are items labelled `Epic`.

### 4. Create an item
- **In**: title, body, target, labels, parent, related, blocked by, duplicate of. **Out**: id and link
  (default state).
- **Fallback**: prepend missing relation lines (`Part of`, `Blocked by:`, `Related:`) after `Epic:`/`Spec:`.
  Duplicate: create then [Close as duplicate](#9-close-as-duplicate).

### 5. Update an item
- **In**: id + any of title, body, labels to add/remove (incremental only; preserve unrelated labels,
  types, parents, blockers, and readiness labels; never remove `needs-ui-design` automatically),
  relations to add.
- **Fallback**: whole-body replace = fetch, edit (incl. WSJF), write back; where full-set label writes
  are unavoidable, fetch current labels first and merge; relations as in Create.

### 6. Comment
- **In**: id, body. **Out**: comment link. **Fallback**: none needed.

### 7. Labels
- **In**: target. **Out**: its labels. **Create**: one label, only on user's yes.
- **Fallback**: creating means applying to the written item (note in preview).

### 8. Epic PRD
- **Read / attach / patch** an epic's PRD.
- **Fallback**: `# Spec` section in epic body after card (drop card `Spec:` and PRD `Card:` lines); patch
  via [Update](#5-update-an-item).

### 9. Close as duplicate
- **In**: duplicate id, original id. **Fallback**: comment `Duplicate of <id>`, then close.

### 10. Frontier
- **In**: epic. **Out**: open children with no open blocker.
- **Fallback**: parse `Part of <id>` and `Blocked by:` lines.

### 11. PR link
- **In**: id, code host (GitHub/GitLab), closing (`yes` default for the PR completing an item; `no`
  for shared work where one PR of several delivers an item). **Out**: adapter-specific link text +
  whether merging auto-closes the item. Callers always use this operation rather than hardcoding
  reference syntax; with closing `no`, return link text that never closes the item.
- **Fallback**: end PR description with `Close <id> on merge`; with closing `no`, `Part of <id>` and no
  close line.

### 12. Move an item
- **In**: id, katana state, optional expected live state. **Out**: new state (from `States:` mapping) or
  conflict/failure report.
- Check the mapped state against the item's own workflow (its team, project or board), not the repo
  default: an item filed elsewhere still moves when its workflow holds that state; otherwise skip the
  move and report it. Never change a tracker line.
- **Preserve item metadata**: moves change only the workflow state/column and preserve all unrelated
  labels, type labels, parents, blockers, relations, and readiness labels (including `ready-for-agent`,
  `needs-ui-design`, `needs-tech-design`, `needs-info`, `needs-spec`), except scoped workflow labels in
  the same scope representing the board column.
- **Conditional write & verification**: use a conditional write (optimistic concurrency, expected-state
  guard or live transition check) where the tracker supports it, then read the item's state back to verify
  the target holds and report any transition failure or observed conflict.
- **Column placement (optional)**: when a caller supplies an ordered batch of items sharing a target
  column, place them in that order within the column where the adapter supports explicit positioning. If
  placement is unavailable or fails, leave the moved items intact and report placement unavailable or
  failed so the caller's numbering fallback applies.
- **Fallback**: unmapped state, `States: none` (labels-only workflow), or no workflow states -> leave
  state and labels unchanged and report it.

## Bounded reads

Keep tracker output small enough to reason over. Before walking a response, check its type before
enumerating its keys (a string, a list and an object read differently); from a long body or document,
extract only the sections the step needs. Summarise search candidates as `<id> · <title> · <state>`.
A **Search** follows every page (cursor or page number) to the end, then deduplicate by id; fetch the
full body only for plausible matches. Within a run, reuse evidence that has not changed since it was
read (same `updated` time), but the pre-publication duplicate search still runs.

## Verified writes

After **Create an item**, **Update an item**, an **Epic PRD** patch or **Move an item**, read the item
back and compare it with the approved fields (title, body, labels, parent, relations) or moved state,
confirming unrelated labels, types, parents, blockers, and readiness labels survived unchanged.
Report any difference, transition failure, or observed conflict; a relation the tracker created from a
link in the body that the preview did not approve is one, removed where the adapter can. An update
fetches first and changes only the approved fields, keeping unrelated edits a person made since the
preview.

## Body limit & Unreachable

- **Body limit**: if adapter declares `Body limit: <n> characters`, check each body before preview (card +
  PRD together when combined) and warn if exceeded.
- **Unreachable**: when `Check` fails or no adapter exists, return pasteable text with fallback relation
  lines and `# Spec` PRD.

## Adapter file

Format for shipped (`trackers/<name>.md`, plus a row in `setup-katana-skills`) and custom adapters:

```markdown
# <Tracker> adapter

Tool: <MCP or CLI + min version>. Bodies are <format>.
Body limit: <n> characters  # optional

## Check
<reachability/auth check and success condition>

## Epics
Epic label: <yes|no>
<epic, children, blockers, and PRD representation>

## 1. List targets
**Native.** <calls>
…
## 12. Move an item
**Native, with fallback:** <calls; fallback behaviour>
```

Each of the 12 numbered headings opens with `**Native.**`, `**Fallback.**`, or `**Native, with fallback:**`.
`Epic label: no` tells `build-up-spec` to omit the `Epic` label.

A host adapter for a custom tracker also names its connections (MCP, HTTP or both), credential
sources and each operation's connection: discover, report and refresh it by [custom.md](custom.md).

Verify a shipped or host adapter, Skip, Read-only or End-to-end, by [verify.md](verify.md).
