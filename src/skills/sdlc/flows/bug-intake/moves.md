# Moving an item

Read this when a write step sets the label of a katana state on an item, or closes one as `wontfix`.

Each katana state is a column or a label only, as the team chose at setup. The label is set whether or not
the `States:` line maps its state, and stays on the item after a move: agents and the factory's triggers
read the label, people read the board's column.

1. **Pick the state**, once the item's labels are written. Read the `States:` line where
   [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives. The item's katana states are the
   labels it carries: `wontfix`, `needs-info`, `needs-tech-design`, `needs-ui-design`, `needs-spec`, and
   `ready-for-agent` for `ready`. Take the first one the line maps, in the order `wontfix`, `needs-info`,
   `needs-tech-design`, `needs-ui-design`, `needs-spec`, `ready`. With no `States:` line, or none of the
   item's states mapped, move nothing and add nothing to the report: a state the line leaves unmapped is a
   label only, by the team's choice.
2. **Move it** (**Move an item**) to that katana state.
3. **Report a state the tracker lacks.** When the line maps the state to a tracker state the tracker does
   not have, the move leaves the item where it is: name the item and its katana state in the report.

**An epic** never takes `ready-for-agent`. `build-up-spec` moves it by its design states alone,
`needs-tech-design` and `needs-ui-design`. `slice-spec` moves it to `ready` once every ticket is published,
whatever its labels, when the line maps `ready`; a `ready` the tracker lacks is reported as in item 3.

While no tracker tool is reachable, nothing moves: the item is handed back as text.
