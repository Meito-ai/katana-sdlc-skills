# Epic UI design during slicing

Applies at step 4 when the epic carries `needs-ui-design` or an approved `### UX handoff`:

- **While the epic carries `needs-ui-design`** (slicing is not blocked; UI tickets wait on the
  designer):
  1. Note that UI design is needed because the epic carries `needs-ui-design`.
  2. `draft-spec` adds `needs-ui-design` to `UI: yes` tickets only (omitted on `UI: no`).
  3. Step 5 publishes `needs-ui-design` without `ready-for-agent` (alongside `needs-info` if
     placeholders remain), lists those tickets in the report as waiting on design, and suggests
     `/ux-design <epic id>` when `ux-design` is installed. Only a designer clears `needs-ui-design`.
- **When the epic already carries a verified `### UX handoff` under `## Sources`**:
  - `draft-spec` adds one concise `- **UX handoff:** <epic link> (<rev>)` pointer under `## Sources`
    on `UI: yes` slices only, without duplicating the handoff body or touching `UI: no` slices.
