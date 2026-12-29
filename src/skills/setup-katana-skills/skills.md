# The skills this setup manages

Read this in step 1. Every skill comes from `Meito-ai/katana-sdlc-skills` at `src/skills/<path>`:

| Skill | `<path>` | Wiring it needs | Available when |
|---|---|---|---|
| `intake` | `sdlc/planning/intake` | knowledge base and backlog lines; routes requests to planning or implementation | always |
| `bug-intake` | `sdlc/planning/bug-intake` | knowledge base and backlog lines | always |
| `build-up-spec` | `sdlc/planning/build-up-spec` | knowledge base and backlog lines; declares `grilling` from `mattpocock/skills` | always |
| `draft-spec` | `sdlc/planning/draft-spec` | none: writes grounded EARS specs and label plans | always |
| `outcome-framing` | `sdlc/planning/outcome-framing` | none: invoked on demand or by `build-up-spec` | always |
| `wsjf` | `sdlc/planning/wsjf` | optional default `WSJF scope:` comparison group | always |
| `slice-spec` | `sdlc/planning/slice-spec` | knowledge base line and `### Slicing` preferences | always |
| `survey-area` | `sdlc/planning/survey-area` | none: reads code, tests, knowledge base, and ADRs | always |
| `check-ready` | `sdlc/planning/check-ready` | none: checks readiness, blockers, and UX/spec gates | always |
| `tech-design` | `sdlc/design/tech-design` | knowledge base line; declares `codebase-design` from `mattpocock/skills` | always |
| `implement-issue` | `sdlc/delivery/implement-issue` | knowledge base, `Checks:` and optional `E2E:` lines; declares `tdd`, `diagnosing-bugs` and `code-review` from `mattpocock/skills` | always |
| `security-review` | `sdlc/delivery/security-review` | none: targeted security review for sensitive diffs and PR repairs | always |
| `open-pr` | `sdlc/delivery/open-pr` | none: publishes/reuses GitHub PRs or GitLab MRs and watches CI/feedback | always |
| `check-merge` | `sdlc/delivery/check-merge` | the optional `merged` entry in `States:` | always |
| `visual-pr` | `sdlc/delivery/visual-pr` | PR description rule and optional refresh hook | on GitHub |
| `resolve-workspace` | `sdlc/workspace/resolve-workspace` | none: reads factory repo pointers and linked repos at run time | `AGENTS.md` has a `<!-- factory-repo:start -->` block |
| `bare-clone-workflow` | `sdlc/workspace/bare-clone-workflow` | worktree rules, bootstrap commands, and optional bare-clone conversion | always |
| `branch-shutdown` | `sdlc/workspace/branch-shutdown` | one rule naming the default branch | always |
| `issue-tracker` | `sdlc/tracker/issue-tracker` | tracker line, board/state mappings, and local/committed location | always |
| `paas-pulumi-infra-setup` | `paas/paas-pulumi-infra-setup` | none: one-time scaffold that writes its own pointer line | always |
| `setup-factory-repo` | `setup-factory-repo` | none: builds or refreshes a factory repo's `AGENTS.md` and manifest | `AGENTS.md` has a `<!-- factory-repo:start -->` block (else install user-wide via `apm install -g`) |
| `clone-code-repos` | `clone-code-repos` | none: factory repo `AGENTS.md` points newcomers to it | `AGENTS.md` has a `<!-- factory-repo:start -->` block |

## What a pick brings with it

Picking `tech-design` also picks `issue-tracker`.
Picking `build-up-spec` also picks `tech-design`, `survey-area`, `draft-spec`, `outcome-framing`, `slice-spec` and `issue-tracker`.
Picking `slice-spec` also picks `tech-design`, `survey-area`, `draft-spec` and `issue-tracker`.
Picking `bug-intake` also picks `survey-area`, `draft-spec`, `check-ready` and `issue-tracker`.
Picking `intake` also picks `survey-area`, `check-ready`, `bug-intake`, `build-up-spec`, `slice-spec`, `implement-issue` and `issue-tracker`, and so what those pick.
Picking `implement-issue` also picks `check-ready`, `tech-design`, `security-review`, `open-pr` and `issue-tracker`.
Picking `open-pr` also picks `security-review`, `check-merge` and `issue-tracker`.
Picking `check-merge` also picks `issue-tracker`.
On GitHub, picking `open-pr` or `implement-issue` also picks `visual-pr`. On GitHub means `origin` or a factory repo's linked repo `remote` is on GitHub.
In a factory repo, picking any of `intake`, `build-up-spec`, `bug-intake`, `tech-design`, `slice-spec` and `implement-issue` also picks `resolve-workspace`.
`wsjf` is optional for `build-up-spec`, `bug-intake`, `slice-spec`, and `intake`: on first setup (no other Katana skills or `<!-- katana-skills:start -->` block yet), it starts selected and can be unchecked even when those skills are picked; on later runs and upgrades, it starts selected only if already installed (including moved paths), and can be added or removed independently without forcing or blocking those skills.
`clone-code-repos` uses `bare-clone-workflow` for bare-clone pointers when it is installed, and works without it.
A skill that a picked skill needs stays picked: if the user unselects one, name the skill that needs it.

## Entry forms

An `apm.yml` entry under `dependencies.apm` pins a katana skill at `src/skills/<path>` in one of three
forms:

1. `git: Meito-ai/katana-sdlc-skills/src/skills/<path>` with `ref: <ref>`.
2. `git: https://github.com/Meito-ai/katana-sdlc-skills` (or `Meito-ai/katana-sdlc-skills`) with
   `path: src/skills/<path>` and `ref: <ref>` (written by `apm install <skill>@katana`).
3. The string `Meito-ai/katana-sdlc-skills/src/skills/<path>#<ref>`.

## Writing entries

Setup's own entry (`setup-katana-skills`) sets the ref of every katana entry written in this run.
With no such entry, write form 2 with the full URL at the ref the user gives.

- **Add** each newly chosen skill next to setup's entry, in its form, at its ref verbatim.
- **Upgrade** every installed katana entry to setup's ref in its existing form.
- **Remove** unselected or retired skills with
  `apm uninstall Meito-ai/katana-sdlc-skills/src/skills/<path>` using the pinned `<path>` (old paths
  included) so both the manifest entry and deployed copy are removed cleanly.
