# README, guides and diagrams

Read this before changing `README.md`, a guide under `docs/`, a skill's description, inputs, outputs or results (they are stamped), or `docs/diagrams/`.

## Keeping the README in step

Keep installation through first intake, the feature and bug walkthroughs, the catalog and the
validation methodology on the main page. Link to [setup](../setup.md) for installation variants,
[atomic contracts](../atomic-skills.md) for exact calls and [orchestration](../orchestration.md)
for binding, persistence and re-entry. Keep agent operating instructions in [AGENTS.md](../../AGENTS.md).

### README entries

1. Give each published skill exactly one bullet between `<!-- catalog:start -->` and
   `<!-- catalog:end -->`, grouped by development stage. Open it with
   ``- **[`name`](./src/skills/path)** <!-- stamp: HASH -->``. State its kind, purpose and outcome.
   For an atomic skill, link the word Atomic to its guide section. For other skills, name the
   Katana skills they call, conditional dependencies, upstream selections and credits here.
2. Give each atomic skill one heading between `<!-- atomic-contracts:start -->` and
   `<!-- atomic-contracts:end -->` in `docs/atomic-skills.md`. Open it with
   ``## [`name`](../src/skills/sdlc/atomic/name)``. Put `<!-- stamp: HASH -->` on the next
   line so GitHub generates the expected heading anchor.
   Read the shipped Inputs, Outputs, Results and procedure. Document every binding, required and
   conditional inputs, combinations a caller must avoid, outputs written on failure, and every
   possible result. Include called skills, upstream requirements and credits.
3. In the detailed entry, name upstream repositories, refs and selected skills from the skill's
   own `apm.yml` in backticks. Credit each adapted project by owner/repo and license from its
   frontmatter, pairing each source and license as `` `owner/repo` (MIT) ``. Name sibling skills
   from the Requirements section in backticks. Check the setup selection rules and workflow
   examples for the same change.
4. Review changed entries before running `npm run readme:stamp`. It writes stamps in both files.
   Each hashes the description, dependencies and any Inputs, Outputs and Results sections.
   A matching stamp cannot prove the prose is accurate. Review the body and sibling files too.

### Workflow diagrams and validation

Edit `docs/diagrams/workflows.json` and the shared dependency-free renderer
`scripts/build-diagrams.js`. Keep the four embedded views readable at phone width. Link the
full map and show every SDLC skill there, including the adapter and optional local utilities.
Check each handoff against the flow source. Distinguish direct entry from reused context, human
gates from automatic checks, and conditional paths from required steps. Label retry limits,
outcomes and upstream calls. Keep text alternatives and non-color cues in both themes.

- Run `npm run docs:refresh` to rebuild pixel art and SVGs and refresh the README skill and
  evaluation inventory after a successful full offline run. This leaves stamps and editorial prose
  alone. Commit the generated diff. Check the page and diagrams at desktop and phone widths in both
  themes.
- `npm run readme:check` and the Claude Stop hook use the same fast read-only checks for the
  catalog, contracts, artwork, diagrams, guide links and release pins. The hook watches branch
  changes including untracked docs. It runs neither tests nor model evaluations.
- `npm run docs:check` also runs the complete offline suite (reporting its actual result and
  rejecting an empty, skipped or failed suite) and verifies the published skill and evaluation
  inventory. Adding or removing an offline test requires no README edit. The evaluation inventory
  comes from `eval/scenarios.js` and distinguishes adapters from atomic skills. Keep the separate
  pre-PR evaluation policy in [evals.md](evals.md#pre-pr-verification-gate-and-pr-evidence). Never
  infer behavioral results from the inventory.
