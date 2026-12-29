# Moved, consolidated, and retired skills

Read this when `apm.yml` pins a katana skill at an old path, a consolidated or retired skill is
still pinned, an obsolete Katana hook/setting exists, or a local skill collides with a katana name.

## Moved paths

A pin moved when its path starts with `sdlc/flows/`, `sdlc/atomic/`, `sdlc/adapters/`, `sdlc/utilities/`,
`sdlc/branch-management/`, `sdlc/code-review/`, `sdlc/feature-management/` or `sdlc/implementation/` and its
last folder names a skill in [skills.md](skills.md), which gives the new `<path>`.

- **Step 2**: list every moved pin (`<old path>` -> `<new path>`).
- **Step 5**: rewrite each old path to its new path in its existing form and move its ref to
  setup's ref (or `apm uninstall` the old path if the new path is already pinned).

## Merged and retired skills

No skill is published at these paths in the new release:

| Old `<path>` | Now |
|---|---|
| `sdlc/atomic/triage-request` | folded into `sdlc/planning/intake` |
| `sdlc/atomic/reproduce-bug` | folded into `sdlc/planning/bug-intake` |
| `sdlc/atomic/draft-slices` | folded into `sdlc/planning/slice-spec` |
| `sdlc/atomic/triage-tech-design` | folded into `sdlc/design/tech-design` |
| `sdlc/atomic/draft-design` | folded into `sdlc/design/tech-design` |
| `sdlc/flows/repair-pr` | folded into `sdlc/delivery/open-pr` |
| `sdlc/atomic/assess-pr` | folded into `sdlc/delivery/open-pr` |
| `sdlc/atomic/build-issue` | retired; replaced by `sdlc/delivery/implement-issue` (with upstream `tdd`, `diagnosing-bugs`) |
| `sdlc/atomic/check-change` | retired; replaced by `sdlc/delivery/implement-issue` |
| `sdlc/atomic/review-change` | retired; replaced by upstream `code-review` and `sdlc/delivery/security-review` |
| `sdlc/atomic/address-findings` | retired; replaced by `sdlc/delivery/implement-issue` |
| `sdlc/atomic/verify-change` | retired; replaced by `sdlc/delivery/implement-issue` |
| `sdlc/atomic/verify-behavior` | retired; replaced by `sdlc/delivery/implement-issue` |
| `sdlc/flows/create-verification-map` | retired; use project tests and runbooks (`sdlc/delivery/implement-issue`) |
| `sdlc/atomic/maintain-verification-map` | retired; use project tests and runbooks (`sdlc/delivery/implement-issue`) |
| `sdlc/atomic/draft-prd` | merged into `sdlc/planning/draft-spec` |
| `sdlc/atomic/draft-issue` | merged into `sdlc/planning/draft-spec` |
| `sdlc/atomic/restate-input` | folded into `sdlc/planning/build-up-spec` and `sdlc/planning/bug-intake` |
| `sdlc/atomic/triage-design` | superseded by `sdlc/design/tech-design` |
| `sdlc/atomic/formal-model` | superseded by `sdlc/design/tech-design` |
| `sdlc/atomic/record-adrs` | superseded by `sdlc/delivery/implement-issue` |
| `sdlc/atomic/update-docs` | superseded by `sdlc/delivery/implement-issue` |

- **Step 2**: list every such pin with its replacement, pre-selected where a surviving skill replaces it.
- **Step 5**: remove each old pin via `apm uninstall` (clearing its deployed files too) and add the
  chosen surviving replacement at setup's ref (plus its upstream dependencies per
  [upstream-pins.md](upstream-pins.md)) if not already present.

## Obsolete Katana hooks and settings

- Inside `<!-- katana-skills:start -->` … `<!-- katana-skills:end -->`, drop retired Katana lines
  (`Verification:`, `Formal model:`, `Mutation:`, `/create-verification-map`, `/repair-pr`) when
  rewriting the block.
- In `.claude/settings.json`, remove any hook invoking a retired Katana skill script while keeping
  every user-authored hook and keeping the `visual-pr` refresh hook when `visual-pr` is selected.

## Local skills

`apm.yml` entries `./<path>` and directories under `.apm/skills/` whose name matches a picked
katana skill cannot coexist with the katana copy.

- **Step 2**: name any colliding local skill and recommend removing it.
- **Step 5**: remove approved local-skill directories, their `apm.yml` entry, and gitignored
  deployed copies under `.claude/skills/<name>/` and `.agents/skills/<name>/` (stop and ask if
  deployed copies are tracked).
