# The skills this setup manages

Read this in step 1. Every skill comes from `Meito-ai/katana-sdlc-skills` at `src/skills/<path>`:

| Skill | `<path>` | Wiring it needs |
|---|---|---|
| `intake` | `sdlc/planning/intake` | knowledge base and backlog lines |
| `bug-intake` | `sdlc/planning/bug-intake` | knowledge base and backlog lines |
| `build-up-spec` | `sdlc/planning/build-up-spec` | knowledge base and backlog lines; declares upstreams |
| `draft-spec` | `sdlc/planning/draft-spec` | none: writes grounded EARS specs and label plans |
| `outcome-framing` | `sdlc/planning/outcome-framing` | none: invoked on demand or by `build-up-spec` |
| `wsjf` | `sdlc/planning/wsjf` | optional default `WSJF scope:` comparison group |
| `slice-spec` | `sdlc/planning/slice-spec` | knowledge base line and `### Slicing` preferences |
| `survey-area` | `sdlc/planning/survey-area` | none: reads code, tests, knowledge base, and ADRs |
| `check-ready` | `sdlc/planning/check-ready` | none: checks readiness, blockers, and UX/spec gates |
| `tech-design` | `sdlc/design/tech-design` | knowledge base line; declares upstreams |
| `ux-design` | `sdlc/design/ux-design` | knowledge base line; declares upstreams (`apm >= 0.39.4`) |
| `implement-issue` | `sdlc/delivery/implement-issue` | knowledge base, `Checks:` and optional `E2E:` lines; declares upstreams |
| `security-review` | `sdlc/delivery/security-review` | none: targeted security review for sensitive diffs and PR repairs |
| `open-pr` | `sdlc/delivery/open-pr` | none: publishes/reuses GitHub PRs or GitLab MRs and watches CI/feedback |
| `check-merge` | `sdlc/delivery/check-merge` | the optional `merged` entry in `States:` |
| `visual-pr` | `sdlc/delivery/visual-pr` | PR description rule and optional refresh hook; on GitHub only |
| `resolve-workspace` | `sdlc/workspace/resolve-workspace` | none; in a factory repo only (`AGENTS.md` has a `<!-- factory-repo:start -->` block) |
| `bare-clone-workflow` | `sdlc/workspace/bare-clone-workflow` | worktree rules, bootstrap commands, and optional bare-clone conversion |
| `branch-shutdown` | `sdlc/workspace/branch-shutdown` | one rule naming the default branch |
| `issue-tracker` | `sdlc/tracker/issue-tracker` | tracker line, board/state mappings, and local/committed location |
| `paas-pulumi-infra-setup` | `paas/paas-pulumi-infra-setup` | none: one-time scaffold that writes its own pointer line; declares upstreams |
| `setup-factory-repo` | `setup-factory-repo` | none; in a factory repo only (else install user-wide via `apm install -g`) |
| `clone-code-repos` | `clone-code-repos` | none; in a factory repo only |

## Goals

| Goal | Picks | Katana skills | Upstream skills |
|---|---|---|---|
| **Plan work** | `intake` | `intake`, `bug-intake`, `build-up-spec`, `draft-spec`, `outcome-framing`, `slice-spec`, `survey-area`, `check-ready`, `tech-design`, `issue-tracker` | `grilling`, `codebase-design` |
| **Build an issue** | `implement-issue` | `implement-issue`, `check-ready`, `tech-design`, `security-review`, `open-pr`, `check-merge`, `issue-tracker` | `tdd`, `diagnosing-bugs`, `code-review`, `codebase-design` |
| **Full workflow** | `intake`, `implement-issue` | both lists | both lists |

On GitHub, the last two also install `visual-pr`. In a factory repo, each also installs `resolve-workspace`.
A goal adds to what is installed and removes nothing.

## What a pick brings with it

Picking `tech-design` or `ux-design` also picks `issue-tracker`.
Picking `build-up-spec` also picks `tech-design`, `survey-area`, `draft-spec`, `outcome-framing`, `slice-spec` and `issue-tracker`.
Picking `slice-spec` also picks `tech-design`, `survey-area`, `draft-spec` and `issue-tracker`.
Picking `bug-intake` also picks `survey-area`, `draft-spec`, `check-ready` and `issue-tracker`.
Picking `intake` also picks `survey-area`, `check-ready`, `bug-intake`, `build-up-spec`, `slice-spec` and `issue-tracker`, and so what those pick.
Picking `implement-issue` also picks `check-ready`, `tech-design`, `security-review`, `open-pr` and `issue-tracker`.
Picking `open-pr` also picks `security-review`, `check-merge` and `issue-tracker`.
Picking `check-merge` also picks `issue-tracker`.
On GitHub, picking `open-pr` or `implement-issue` also picks `visual-pr`. On GitHub means `origin` or a factory repo's linked repo `remote` is on GitHub.
In a factory repo, picking any of `intake`, `build-up-spec`, `bug-intake`, `tech-design`, `ux-design`, `slice-spec` and `implement-issue` also picks `resolve-workspace`.
`wsjf` and `ux-design` are in no goal: offer each by name, unselected unless installed already, and add or remove either independently.
A skill that a picked skill needs stays picked: if the user unselects one, name the skill that needs it.

## Entry forms

An `apm.yml` entry under `dependencies.apm` pins a katana skill at `src/skills/<path>` in one of three
forms:

1. `git: Meito-ai/katana-sdlc-skills/src/skills/<path>` with `ref: <ref>`.
2. `git: https://github.com/Meito-ai/katana-sdlc-skills` (or `Meito-ai/katana-sdlc-skills`) with
   `path: src/skills/<path>` and `ref: <ref>` (written by `apm install <skill>@katana`).
3. The string `Meito-ai/katana-sdlc-skills/src/skills/<path>#<ref>`.

## Writing entries

Setup's own entry (`setup-katana-skills`) sets the ref of every katana entry (else form 2 with full URL and user's ref). Add newly chosen skills beside it in its form; upgrade installed entries to its ref; remove unselected/retired skills with `apm uninstall Meito-ai/katana-sdlc-skills/src/skills/<path>` using the pinned `<path>`.
