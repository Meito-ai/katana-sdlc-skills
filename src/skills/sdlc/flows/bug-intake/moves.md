# Moving an item

Applies after setting a katana state label, closing as `wontfix`, or moving an epic to `ready`. Always keep
the label on the item after moving (agents/triggers read labels; people read board columns).

1. **Pick state**: read `States:` ([Tracker lines](../issue-tracker/SKILL.md#tracker-lines)). Match the
   item's labels (via `label-map`) in priority order: `wontfix`, `needs-info`, `needs-tech-design`,
   `needs-ui-design`, `needs-spec`, `ready` (`ready-for-agent`). A `wontfix` item moves only to `wontfix`
   or nowhere (never back to a waiting column). If `States:` is absent or unmapped for the item's states,
   skip silently.
2. **Move**: run **Move an item** to that state.
3. **Report failures**: if a mapped move leaves the item in place (missing state or unreachable transition),
   name the item and katana state in the report.

**Epics** never carry `ready-for-agent`: `build-up-spec` moves epics only by `wontfix`,
`needs-tech-design`, or `needs-ui-design`; `slice-spec` moves the epic to `ready` once all tickets are
published (if `ready` is mapped).
