# Repository scope

Read when `area-notes`, `slice`, `parent-prd`, `current` or `current-prd` carry a `## Repository scope`
section: the work spans more than one repo. Without one, leave the section out; a single-repo item
has none.

The section sits after `## Requirements` in a PRD and between `## Current behaviour` and
`## Key interfaces` in an issue, shaped as the [templates](templates.md) show. It names repos, never
local paths.

- **Roles**: `target` (a repo the item changes) or `dependency` (one it relies on unchanged). The
  factory repo is the `Home:` line; a repo unrelated to the item has no row.
- **Evidence**: one or more `<source>: <fact>` items, `;`-separated. Sources: `registry`, `item`,
  `code`, `map`, `scope`, `decision`. Code evidence names a module or interface, not a line.
- **ADRs**: ids qualified by their owning repo (`ADR-0007 (factory)`), comma-separated, or `none`.

## Carrying it forward

- **Epic**: copy every row of the source scope (`area-notes`, or `current-prd`) with its evidence and
  ADRs. Cite the requirement an `item:` row rests on.
- **Issue from a slice**: keep the rows its **Repos** line names, a subset of `parent-prd`'s. A parent
  `target` the slice only relies on becomes a `dependency` with `scope: parent PRD` added to its evidence.
  Every kept row keeps the parent's evidence and ADRs.
- **Issue from `area-notes` or `current`**: copy every row as it stands.
- A `dependency` the code shows may be added with `code:` or `map:` evidence. A new `target`, or a role
  change other than the slice rule, needs a `decision:` line in `decisions`; without one, keep the
  source's roles and log the gap in `Report:`.
