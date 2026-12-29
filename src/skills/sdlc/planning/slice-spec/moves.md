# Moving an item

Applies after setting a katana state label, closing as `wontfix`, or moving an epic to `ready`. Always keep
the label on the item after moving (agents/triggers read labels; people read board columns).

1. **Pick state**: read `States:` ([Tracker lines](../issue-tracker/SKILL.md#tracker-lines)). Match the
   item's labels (via `label-map`) in priority order: `wontfix`, `needs-info`, `needs-spec`,
   `needs-ui-design`, `needs-tech-design`, `ready` (`ready-for-agent`). A `wontfix` item moves only to
   `wontfix` or nowhere (never back to a waiting column). If `States:` is absent, `States: none`
   (labels-only workflow), or unmapped for the item's states, skip silently without altering labels.
2. **Move**: run **Move an item** to that state, preserving unrelated labels, types, parents, blockers,
   and readiness labels.
3. **Report failures**: if a mapped move fails, conflicts on read-back, or leaves the item in place
   (missing state or unreachable transition), name the item and katana state in the report.

**Epics** carry `ready-for-agent` only when the card records `Slicing: none`, no unstarted ticket is open
under the epic, no waiting label applies and no `[add ...]` placeholder is left under `## Requirements`; they
then move to `ready` like an issue. `build-up-spec` moves any other epic only
by `wontfix`, `needs-tech-design`, or `needs-ui-design`; `slice-spec` moves it to `ready` once all tickets
are published (if `ready` is mapped).
