# Slicing preferences

Read this when `slice-spec` is picked or installed, or invoked as `/setup-katana-skills slicing`. These
are defaults; an epic's own `Slicing:` line overrides them.

## Values

- **`Slicing:`** holds `vertical, balanced` (the fewest slices worth releasing), `vertical, coarse` (one per
  business capability), `horizontal` (one per repo, app or service) or `none` (epics are built whole).
- **`Feature toggles:`** holds the repo's toggle solution, a link to its conventions or both, then, after the last
  comma, `per feature` (one toggle per user-facing feature, across its slices) or `per epic`:
  `Feature toggles: Unleash, see docs/toggles.md, per feature`. A repo without a solution holds `none`.

For a missing or unrecognised part, the skills say so and use `vertical, balanced`, no toggle solution, and
`per feature` for vertical or `per epic` otherwise. A named solution counts even when its setting is wrong.

## Questions

Recommend the saved value while it is valid and fits the repo. Otherwise say what is missing, unrecognised or
contradicted by the repo, and recommend:

1. **Strategy**: `vertical, balanced`.
2. **Toggle solution and conventions**: what the manifests, a flags module or a conventions doc show, else
   `none`. Setup recommends no new system.
3. **Toggle setting** (only with a solution): `per feature` for vertical, else `per epic`.

Write both lines, defaults included.

## Focused mode (`/setup-katana-skills slicing`)

This replaces steps 1-7 of [SKILL.md](SKILL.md). Read `### Slicing` in `AGENTS.md`, or in `CLAUDE.md` when the
block is there, and look for a toggle solution. Then offer, per [interview.md](interview.md):

- **Change** (recommended when a part is missing, unrecognised or contradicted by the repo): show the lines you
  recommend, and ask only about the parts to change.
- **Keep** (recommended otherwise): stop with no writes.

Preview the current and new lines and ask for approval. Then write only those lines, uncommitted. Without a
managed block, create one from the intro in [agents-block.md](agents-block.md) and `### Slicing`. When `apm.yml`
lists no `slice-spec`, say that the lines wait for it.
