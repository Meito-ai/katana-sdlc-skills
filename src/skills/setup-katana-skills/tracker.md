# The tracker

Read this when `issue-tracker` or `wsjf` is picked or installed, or when a setup-managed
`WSJF scope:` line exists. When `wsjf` is picked standalone without `issue-tracker` (and no tracker
lines exist), skip tracker adapter discovery, `Board:`, `States:`, and `Verify`.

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
  workflow lacks, and recommend keeping them when none is flagged: keeping them preserves the
  existing lines, `States: none` included (any full-run `wsjf` removal is drafted in step 3).
  Declining takes the [reconfigure.md](reconfigure.md) actions instead. Either way, skip the
  questions below except those of a skill newly picked in this run and `Board:` when `States:` maps
  a destination without one.
- **Tracker** (no `Tracker:` line exists or is inferred). List every tracker in the tracker table, and
  "other", leading with and recommending one a signal points to; with no signal, recommend none.
  - **GitLab**: ask the tier, and record `gitlab (premium)` (Premium or Ultimate) or `gitlab (free)`.
  - **A shipped tracker**: read its adapter. While `issue-tracker` is not deployed, fetch it as
    [bare-clone.md](bare-clone.md#step-4-convert) fetches its skill.
  - **Other**: connect it by `custom.md` in `issue-tracker`'s directory, showing its compatibility
    report. Preview the adapter and its path for the user to confirm in the step 3 draft (focused mode:
    at Apply); suggest `docs/agents/trackers/<name>.md`, or any shared or gitignored path. A
    mandatory gap offers only an inactive draft there, and the current lines stay. Otherwise
    `Tracker:` holds that path: ask `Backlog:`, `Board:` and `States:` from its discovery.
- **Board** (the adapter's **Move an item** reads `Board:`). Ask for it apart from the filing target: on
  GitHub, list the owner's Projects (`gh project list --owner <owner> --format json`) and record one as
  `Board: <owner>/<number>`.
- **States** (`issue-tracker` picked, a tracker chosen). From the board's workflow states, else the
  `Backlog:` target's, show the six spec states (`needs-info`, `needs-spec`, `needs-tech-design`,
  `needs-ui-design`, `ready`, `wontfix`) and the two execution states (`in-progress` and `in-review`,
  offered independently so either can be left unmapped to native automation without requiring `ready`) with
  current and proposed destinations: keep each valid one, flag one the workflow lacks and suggest a match,
  and propose the rest. The user may add, edit or remove one at a time, let states share a destination, or
  choose no moves at all (`States: none`). Then ask what follows a merge, recommending the first unless the
  team has a QA or release step: keep native automation (no `merged` entry), move to a state once every
  required PR is merged (`merged=<state>`), or no automatic move (`merged=none`, a choice rather than a
  destination to check). With no other moves, `States: merged=none` replaces `States: none`. For the last two, show
  the adapter's `Merge automation` line, what can still close an issue early, and the setting that turns it
  off, for the user to change. A flow always sets the label, for agents; a destination moves
  the item, for people (execution moves add no labels). If a waiting state (the first four) gets a column
  and `ready` does not, ask for a `ready` column: only a move to `ready` takes an item out of a waiting
  column. Record `States: <katana state>=<tracker state>, …` only once `ready` has a column or no waiting
  state has one; a tracker with no workflow states records `States: none` (labels only). On GitHub, a
  destination is `<field>/<option>` of the `Board:` Project.
- **Capabilities** (a tracker chosen). Show the adapter's `## Capabilities`, with connection limits, and
  name every `unknown` or missing one and what a flow does without it.
- **Verify** (a tracker chosen, not an inactive draft). Once `Board:` and `States:` are answered, and
  `Backlog:` when step 2 asks it, verify it by `verify.md` in `issue-tracker`'s directory.
- **Tracker lines** (the repo is public, or its visibility is unknown, and the lines are not local
  yet). Recommend keeping them in a local file that agents load and git ignores: `CLAUDE.local.md`, or in a
  bare-clone layout the container's `CLAUDE.md`, outside every worktree. The committed block then names only where they live:
  `Tracker lines: local, see <file>`. The user may keep them in the block instead.
- **WSJF scope** (`wsjf` picked, or installed in focused tracker mode). When `issue-tracker` is
  picked or installed, propose the default comparison scope from the tracker signals: a target in
  the tracker (the adapter's **List targets**). The user may leave it unset; the skill then falls
  back to the target of the item it scores, and the scope line is dropped. Setup adds no calibration
  step.

## Step 3: draft

Show the local file and the tracker lines it holds when the tracker lines are local, and the host
repo's tracker adapter when the tracker is "other". In a full run whose final skill selection
removes or omits `wsjf`, drop `### WSJF` and any setup-managed `WSJF scope:` from the drafted
committed block or local tracker file (leaving existing ticket scores untouched) and show that
removal in the preview.

## Step 6: wire

**Write the tracker lines' local file** as approved in step 3 (or Apply in focused mode): its own
`## Katana skills` block, between the same markers, holding only the approved tracker lines under
the subsections they sit in. Then check it with `git check-ignore <file>`; when git does not ignore
it, add it to `.gitignore` (a bare-clone container's `CLAUDE.md` is outside every worktree and needs
nothing). Done when no committed file holds a line the user keeps local.

**Write the host repo's adapter** when the tracker is "other", at the confirmed path, drafts
too.

## Step 7: report

The tracker, its verification report or the inactive draft, and where the tracker lines live.
Then each of `Epic`, `needs-tech-design`, `needs-ui-design`, `needs-info`, `ready-for-agent`, `wontfix`
and the type labels `product`, `tech`, `compliance` and `bug` that a chosen skill applies and the
target's labels (the adapter's **Labels**) lack, under the name the repo's label map gives it. Only report them: each skill offers to create its own
label when it first applies it.
