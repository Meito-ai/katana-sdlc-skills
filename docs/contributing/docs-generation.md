# README, guides and diagrams

Read this before changing `README.md`, a guide under `docs/`, a skill's description or upstream
dependencies (they are stamped), or `docs/diagrams/`.

## Keeping the README in step

Keep installation through first intake, the workflow walkthrough, the published skill catalog, and the
validation summary in `README.md`. Link to [setup](../setup.md) for installation variants,
factory repos, and upgrades, and to [orchestration](../orchestration.md) for headless workers and the Open Factory Spec.
Keep contributor operating rules in [AGENTS.md](../../AGENTS.md).

### README entries

1. Give each published skill exactly one bullet between `<!-- catalog:start -->` and
   `<!-- catalog:end -->`, grouped by purpose. Open it with
   ``- **[`name`](./src/skills/path)** <!-- stamp: HASH -->``.
2. In each entry, state the skill's purpose and outcome, name sibling Katana skills from its
   `## Requirements` section in backticks, name upstream repos, refs, and selected skills from its
   `apm.yml` in backticks, and credit every adapted project as `` `owner/repo` (MIT) `` (or its
   license from frontmatter).
3. Review changed entries before running `npm run readme:stamp`. Each stamp hashes the skill's
   `description` and `apm.yml` dependencies. A matching stamp cannot prove the prose is accurate —
   review the body and sibling files too.

### Workflow diagrams and validation

Edit `docs/diagrams/workflows.json` and the dependency-free renderer `scripts/build-diagrams.js`.
Keep the inline views readable at phone width. Link the full map (`docs/diagrams/map.svg`) and show
every SDLC skill under `src/skills/sdlc/` there. Keep text alternatives (`<title>`, `<desc>`) and
non-color cues in both light and dark themes.

- Run `npm run docs:refresh` to rebuild pixel art and SVGs and update the `<!-- stats:start -->`
  inventory block in `README.md` after a passing offline suite.
- `npm run readme:check` and the Claude Stop hook run the fast read-only checks (catalog stamps,
  credits, dependencies, artwork, diagrams, guide links, and release pins).
- `npm run docs:check` combines `npm run readme:check` with the full offline test suite (`npm test`)
  and verifies the published skill and optional scenario counts in `README.md`.
