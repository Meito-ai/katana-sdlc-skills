# The tracker

Read this when `issue-tracker` or `wsjf` is picked or installed.

The trackers `issue-tracker` ships an adapter for, each at `trackers/<name>.md` in that skill's
directory:

| Tracker | Adapter | Signals |
|---|---|---|
| `linear` | `trackers/linear.md` | a connected Linear MCP server |
| `github` | `trackers/github.md` | a GitHub `origin`; `gh` installed |
| `jira` | `trackers/jira.md` | a connected Atlassian Rovo MCP server; `acli` installed |
| `gitlab` | `trackers/gitlab.md` | a GitLab `origin`; `glab` installed |

## Step 1: explore

- **Tracker**: the signals in the tracker table (the `origin` host, the connected MCP servers, `gh`,
  `glab` and `acli` on the `PATH`), and where new items are filed. An existing `Tracker:` line wins,
  wherever the tracker lines live. With none, an existing `Backlog:` or `WSJF scope:` line naming a
  Linear team or a GitHub repo settles the tracker as `issue-tracker` infers it, so an earlier install
  keeps its tracker without being asked again. Existing `WSJF scope` and `Backlog` lines win too.
- **Current settings**: every tracker line and where it lives; show them in the summary.
- **Visibility** (for the tracker lines): whether the repo is public, from the code host
  (`gh repo view --json visibility`, `glab repo view`), and whether the block already reads
  `Tracker lines: local, see <file>`.

## Step 2: questions

- **Keep** (any tracker line exists). Show the current settings, flag each `States:` destination the
  workflow lacks, and recommend keeping them when none is flagged: keeping them writes every line back
  unchanged, `States: none` included, and asks only the questions below no line answers yet (such as
  `Board:`, or `WSJF scope:` for `wsjf` picked now). Declining takes the actions of
  [reconfigure.md](reconfigure.md) here, and setup then goes on.
- **Tracker** (no `Tracker:` line exists or is inferred). List every tracker in the tracker table, and
  "other". When a signal points to one, recommend it and lead with it; when none does, list them all
  without a recommendation.
  - **GitLab**: ask the tier, and record `gitlab (premium)` (Premium or Ultimate) or `gitlab (free)`.
  - **A shipped tracker**: read its adapter and run its `## Check` before drafting the line. When the
    check fails, show the failing command or call and its output, and record the line only once the
    user picks again or accepts it unverified.
  - **Other**: ask the user to describe the tracker (its tool, how an epic, its children and its
    blockers are represented, where a long spec goes, how a PR links an item), then draft an adapter
    in the shape of the `## Adapter file` section of `issue-tracker`'s `SKILL.md`, every operation
    filled from the description or marked `**Fallback.**`, at a path the user confirms
    (such as `docs/agents/tracker.md`). The `Tracker:` line holds that path.
- **Board** (the adapter's **Move an item** reads `Board:`). Ask for it apart from the filing target: on
  GitHub, list the owner's Projects (`gh project list --owner <owner> --format json`) and record the chosen
  Project as `Board: <owner>/<number>`.
- **States** (`issue-tracker` picked, a tracker chosen). From the workflow states of the board, else of
  the `Backlog:` target, show the six katana states (`needs-info`, `needs-spec`, `needs-tech-design`,
  `needs-ui-design`, `ready` and `wontfix`) with current and proposed destinations: keep each valid one,
  flag one the workflow lacks and suggest a match, and propose matches for unmapped states. The user may
  add, edit or remove one state at a time, let states share a destination, or choose no moves at all
  (`States: none`). A flow always sets the label, which agents read; a destination also moves the item,
  for people reading the board.
  If a waiting state (`needs-info`, `needs-spec`, `needs-tech-design` or `needs-ui-design`) gets a column
  and `ready` does not, ask for a `ready` column: an item leaves a waiting column only when a flow moves
  it to `ready`. Record `States: <katana state>=<tracker state>, …` only once `ready` has a column or no
  waiting state has one; a tracker with no workflow states records `States: none` (labels only). On GitHub, a destination is a field of the `Board:`
  Project as `<field>/<option>`.
- **Tracker lines** (the repo is public, or its visibility is unknown, and the lines are not local
  yet). Recommend keeping the tracker lines (`Tracker:`, `Backlog:`, `Board:`, `WSJF scope:`, `States:`)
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
between the same markers, holding only the `Tracker:`, `Backlog:`, `Board:`, `WSJF scope:` and `States:` lines under the
subsections they sit in. Then check it with `git check-ignore <file>`; when git does not ignore it, add
it to `.gitignore` (a bare-clone container's `CLAUDE.md` is outside every worktree and needs nothing).

**Write the host repo's adapter** when the tracker is "other", at the confirmed path.

Step 6 is done for the tracker when no committed file holds a tracker line the user chose to keep local,
and git ignores the local file.

## Step 7: report

The tracker, whether its check passed or the user accepted it unverified, and where the tracker lines
live. Then the labels the chosen skills apply that the tracker lacks: read the target's labels (the
adapter's **Labels**), and list each of `Epic`, `needs-tech-design`, `needs-ui-design`, `needs-info`, `ready-for-agent`, `wontfix` and the
type labels `product`, `tech`, `compliance` and `bug` that a chosen skill applies and the target does not
hold, under the name the repo's label map gives it. Only report them: each skill offers to create its own
label when it first applies it.
