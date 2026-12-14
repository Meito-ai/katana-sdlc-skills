# Focused tracker mode

Read this when invoked as `/setup-katana-skills tracker`, or when the user asks to change tracker settings.
It replaces steps 1-7 of [SKILL.md](SKILL.md): skip skill selection, upgrades, installation and the rest
of the block. In a full run whose Keep was declined, take the [Actions](#actions) in step 2 instead:
their changes join the step 3 draft, and the run goes on. Changes apply to later flow runs only: never
migrate items or move existing tickets.

## Explore

When `issue-tracker` is not installed, offer to install only it: on the user's yes, add its entry at
setup's ref and take step 5 of [SKILL.md](SKILL.md) for it alone; on no, stop. Read the settings as
[tracker.md](tracker.md) does. With no `Tracker:` line and none inferred from `Backlog:` or `WSJF scope:`,
offer to set one up with its questions, then [Apply](#apply).

## Actions

Show the current settings and offer the actions that apply, leading with **Keep**; the user may take
several before one [Apply](#apply). The lines stay where they live unless the user moves them. Ask for
`Backlog:` as step 2 of [SKILL.md](SKILL.md) does, whenever the setup or an action needs it.

- **Keep**: change nothing.
- **Change tracker**: pick and check one as [tracker.md](tracker.md) does, then start fresh: ask again
  for `Backlog:`, `Board:`, `States:` and `WSJF scope:`.
- **Change team or project**: pick the filing target from the adapter's List targets, rediscover its
  targets, labels and workflow states, revalidate `States:`, and revisit `WSJF scope:` when it named the
  old target.
- **Change board**: only when the adapter's Move an item reads `Board:`. Pick it, then revalidate
  `States:`; `Backlog:` stays unchanged.
- **Edit mappings**: the States question of [tracker.md](tracker.md).
- **Edit WSJF scope**: set, change or clear it.
- **Change storage**: the committed block or a local file, as [tracker.md](tracker.md) offers. Write the
  lines to the new place, delete them from the old place and update the `Tracker lines:` pointer, so one
  authoritative copy remains. A local file must be git-ignored, as Step 6 of [tracker.md](tracker.md) checks.
- **Refresh adapter**: only when `Tracker:` names a path. Redraft it as "Other" in
  [tracker.md](tracker.md), keep the user's edits, and show the diff.
- **Verify access**: run the adapter's `## Check`, writing nothing.
- **Remove**: clear `Tracker:`, `Backlog:`, `Board:`, `States:` and `WSJF scope:`. Keep the storage
  pointer, the installed skills and any adapter file; the next flow asks, as Resolve the adapter in
  `issue-tracker` says.

## Apply

Preview every affected setting and file together: each line's current and new value, its file, and any
adapter diff. Write only after the user's yes, leaving everything outside the markers untouched. Cancel
writes nothing. Leave changes uncommitted, and report that they apply to later flow runs.
