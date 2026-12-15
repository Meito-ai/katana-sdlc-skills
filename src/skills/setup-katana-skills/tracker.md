# The tracker

Read this when `issue-tracker` or `wsjf` is picked or installed.

The adapters `issue-tracker` ships, in its directory:

| Tracker | Adapter | Signals |
|---|---|---|
| `linear` | `trackers/linear.md` | a connected Linear MCP server |
| `github` | `trackers/github.md` | a GitHub `origin`; `gh` installed |
| `jira` | `trackers/jira.md` | a connected Atlassian Rovo MCP server; `acli` installed |
| `gitlab` | `trackers/gitlab.md` | a GitLab `origin`; `glab` installed |

## Step 1: explore

- **Tracker**: the signals in the tracker table, other connected MCP servers, and where new
  items are filed. An existing `Tracker:` line wins,
  wherever the tracker lines live; with none, a `Backlog:` or `WSJF scope:` line naming a Linear team or
  a GitHub repo settles it, as `issue-tracker` infers it. Existing `WSJF scope` and `Backlog` lines win
  too.
- **Current settings**: every tracker line and where it lives; show them in the summary.
- **Visibility** (for the tracker lines): whether the repo is public, from the code host
  (`gh repo view --json visibility`, `glab repo view`), and whether the block already reads
  `Tracker lines: local, see <file>`.

## Step 2: questions

- **Keep** (any tracker line exists). Show the current settings, flag each `States:` destination the
  workflow lacks, and recommend keeping them when none is flagged: keeping them writes every line back
  unchanged, `States: none` included. Declining takes the [reconfigure.md](reconfigure.md) actions
  instead. Either way, skip the questions below except those of a skill newly picked in this run and
  `Board:` when `States:` maps a destination without one.
- **Tracker** (no `Tracker:` line exists or is inferred). List every tracker in the tracker table, and
  "other", leading with and recommending one a signal points to; with no signal, recommend none.
  - **GitLab**: ask the tier, and record `gitlab (premium)` (Premium or Ultimate) or `gitlab (free)`.
  - **A shipped tracker**: read its adapter and run its `## Check` before drafting the line. When the
    check fails, show the failing command or call and its output, and record the line only once the
    user picks again or accepts it unverified.
  - **Other**: connect it as `custom.md` in `issue-tracker`'s directory says, showing its
    compatibility report. A mandatory gap offers only an inactive draft; the current lines stay.
    Preview the adapter and its path (suggest `docs/agents/trackers/<name>.md`, or another shared or
    gitignored path) in the step 3 draft, or at Apply in focused mode; `Tracker:` holds that path. Offer to run its
    `## Check` (a skip saves it unverified), then ask `Backlog:`, `Board:` and `States:` from what it
    discovered.
- **Board** (the adapter's **Move an item** reads `Board:`). Ask for it apart from the filing target: on
  GitHub, list the owner's Projects (`gh project list --owner <owner> --format json`) and record one as
  `Board: <owner>/<number>`.
- **States** (`issue-tracker` picked, a tracker chosen). From the workflow states of the board, else of
  the `Backlog:` target, show the six katana states (`needs-info`, `needs-spec`, `needs-tech-design`,
  `needs-ui-design`, `ready`, `wontfix`) with current and proposed destinations: keep each valid one,
  flag one the workflow lacks and suggest a match, and propose the rest. The user may add, edit or remove
  one at a time, let states share a destination, or choose no moves at all (`States: none`). A flow
  always sets the label, for agents; a destination also moves the item, for people. If a waiting state
  (the first four) gets a column and `ready` does not, ask for a `ready` column: only a move to `ready`
  takes an item out of a waiting column. Record `States: <katana state>=<tracker state>, …` only once
  `ready` has a column or no waiting state has one; a tracker with no workflow states records
  `States: none` (labels only). On GitHub, a destination is `<field>/<option>` of the `Board:` Project.
- **Tracker lines** (the repo is public, or its visibility is unknown, and the lines are not local
  yet). Recommend keeping the tracker lines
  out of committed files, in a local file that agents load and git ignores: `CLAUDE.local.md`, or in a
  bare-clone layout the container's
  `CLAUDE.md`, outside every worktree. The committed block then names only where they live:
  `Tracker lines: local, see <file>`. The user may keep them in the block instead.
- **WSJF scope** (`wsjf` picked). Propose the default comparison scope from the tracker signals: a
  target in the tracker (the adapter's **List targets**). The user may leave it unset; the skill then
  falls back to the target of the item it scores, and the scope line is dropped.

## Step 3: draft

Show the local file and the tracker lines it holds, when the tracker lines are local, and the host
repo's tracker adapter, when the tracker is "other".

## Step 6: wire

**Write the tracker lines' local file** when the user chose one: its own `## Katana skills` block,
between the same markers, holding only the tracker lines, under the subsections they sit in. Then check it with `git check-ignore <file>`; when git does not ignore it, add
it to `.gitignore` (a bare-clone container's `CLAUDE.md` is outside every worktree and needs nothing).

**Write the host repo's adapter** when the tracker is "other", at the confirmed path, an inactive
draft too.

Step 6 is done for the tracker when no committed file holds a tracker line the user chose to keep local,
and git ignores the local file.

## Step 7: report

The tracker, whether its check passed or was accepted unverified (for "other", its untested
operations, or an inactive draft), and where the tracker lines live.
Then each of `Epic`, `needs-tech-design`, `needs-ui-design`, `needs-info`, `ready-for-agent`, `wontfix`
and the type labels `product`, `tech`, `compliance` and `bug` that a chosen skill applies and the
target's labels (the adapter's **Labels**) lack, under the name the repo's label map gives it. Only report them: each skill offers to create its own
label when it first applies it.
