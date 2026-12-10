# Moving an item

Read this when a write step sets the label of a katana state on an item, closes one as `wontfix`, or moves
an epic to `ready`.

Each katana state is a column or a label only, as the team chose at setup: a column is a tracker state the
`States:` line maps it to. The label is set whether or not the `States:` line maps its state, and stays on
the item after a move: agents and the factory's triggers read the label, people read the board's column.

1. **Pick the state**, once the item's labels are written. Read the `States:` line where
   [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives. The item's katana states are the
   labels it carries, under the names `label-map` gives them: `wontfix`, `needs-info`, `needs-tech-design`,
   `needs-ui-design`, `needs-spec`, and `ready-for-agent` for `ready`. Take the first one the line maps, in
   the order `wontfix`, `needs-info`, `needs-tech-design`, `needs-ui-design`, `needs-spec`, `ready`. An item
   labelled `wontfix` moves to `wontfix` or nowhere: it is already closed, and never goes back to a waiting
   column. With no `States:` line, or none of the item's states mapped, move nothing and add nothing to the
   report: a state the line leaves unmapped is a label only, by the team's choice.
2. **Move it** (**Move an item**) to that katana state.
3. **Report a move that could not happen.** When the line maps the state but the move leaves the item where
   it is (the tracker lacks that state, or no transition reaches it), name the item and its katana state in
   the report.

**An epic** never takes `ready-for-agent`. `build-up-spec` moves it by `wontfix` and its design states
alone, `needs-tech-design` and `needs-ui-design`. `slice-spec` moves it to `ready` once every ticket is
published, whatever its labels, when the line maps `ready`.
