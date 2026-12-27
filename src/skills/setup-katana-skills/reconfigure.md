# Focused tracker mode

Read this when invoked as `/setup-katana-skills tracker` or asked to change tracker settings: it
replaces steps 1-7 of [SKILL.md](SKILL.md), so skip skill selection, upgrades, installation and the
rest of the block. When a full run's Keep is declined, take the [Actions](#actions) in its step 2: they
join the step 3 draft, and the run goes on. Changes apply to later flow runs only: never migrate items
or move existing tickets.

## Explore

When `issue-tracker` is not installed, offer to install only it: on yes, add its entry at setup's ref
and take step 5 of [SKILL.md](SKILL.md) for it alone; on no, stop. Read the settings as
[tracker.md](tracker.md) does. With no `Tracker:` line and none inferred from `Backlog:` or
`WSJF scope:`, offer to set one up with its questions and `Backlog:`, then [Apply](#apply).

## Actions

Offer the actions that apply, leading with **Keep**; the user may take several before one
[Apply](#apply). The lines stay where they live unless the user moves them. Ask for
`Backlog:` as step 2 of [SKILL.md](SKILL.md) does. Below, "`wsjf` is active" means picked in a full
run or installed in focused tracker mode.

- **Keep**: change nothing.
- **Change tracker**: pick one as [tracker.md](tracker.md) does, ask afresh for `Backlog:`, `Board:`,
  `States:`, and (when `wsjf` is active) `WSJF scope:`, then verify it; an inactive draft changes no
  line.
- **Change team or project**: pick the filing target, rediscover its targets, labels and workflow
  states, revalidate `States:`, and revisit `WSJF scope:` if `wsjf` is active and it named the old
  target.
- **Change board**: only when the adapter's Move an item reads `Board:`. Pick it and revalidate
  `States:`; `Backlog:` stays unchanged.
- **Edit mappings**: the States question of [tracker.md](tracker.md), `merged` included, preserving all other lines
  (including `WSJF scope:` when `wsjf` is active).
- **Edit WSJF scope**: when `wsjf` is active (or to clear a stale `WSJF scope:`): set, change or
  clear it.
- **Change storage**: move all active tracker lines (including `### WSJF` / `WSJF scope:` when
  `wsjf` is active) between the committed block and a local file; delete them from the old place and
  update the `Tracker lines:` pointer, so one authoritative copy remains.
- **Refresh adapter**: only when `Tracker:` names a path. Rediscover it as `custom.md` in
  `issue-tracker`'s directory says; show the diff and capability changes, each conflict for the user to decide. Cancel
  keeps the file.
- **Verify access**: verify the active adapter by `verify.md` in `issue-tracker`'s directory, without
  repeating setup.
- **Remove**: clear `Tracker:`, `Backlog:`, `Board:`, `States:` and `WSJF scope:`; keep the storage
  pointer, the installed skills and any adapter file. The next flow asks, as Resolve the adapter in
  `issue-tracker` says.

## Apply

Preview every affected setting and file together: each line's current and new value, its file, and any
adapter diff. Write only after the user's yes, applying the approved draft as shown and leaving
everything outside the markers untouched; cancel writes nothing. Write and git-ignore any local file
as Step 6 of [tracker.md](tracker.md) says. Leave changes uncommitted.
