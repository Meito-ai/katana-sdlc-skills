# The skills this setup manages

Read this in step 1. Every skill comes from `Meito-ai/katana-sdlc-skills` at `src/skills/<path>`:

| Skill | `<path>` | Wiring it needs | Available when |
|---|---|---|---|
| `bare-clone-workflow` | `sdlc/utilities/bare-clone-workflow` | worktree rules, bootstrap commands, the layout itself | always |
| `branch-shutdown` | `sdlc/utilities/branch-shutdown` | one rule naming the default branch | always |
| `visual-pr` | `sdlc/atomic/visual-pr` | the PR description rule | `origin` is on GitHub |
| `outcome-framing` | `sdlc/atomic/outcome-framing` | none: invoked on demand or by `build-up-spec` | always |
| `issue-tracker` | `sdlc/adapters/issue-tracker` | the tracker line, and where the tracker lines live | always |
| `wsjf` | `sdlc/atomic/wsjf` | the default comparison scope, which the flows that call it read; it works only on the files they pass it | always |
| `verify-change` | `sdlc/atomic/verify-change` | the checks, e2e and mutation lines it reads from the block | always |
| `review-change` | `sdlc/atomic/review-change` | none: it takes the standards and ADR paths as inputs from its caller | always |
| `address-findings` | `sdlc/atomic/address-findings` | none: it takes the ledger, the checks and the standards and ADR paths as inputs from its caller; reads `review-change`'s ledger | always |
| `check-ready` | `sdlc/atomic/check-ready` | none: it takes the item, its PRD, its blockers and, for a bug, its decisions, area notes and reproduction as inputs from its caller | always |
| `triage-design` | `sdlc/atomic/triage-design` | none: it takes the issue, the PRD and the ADRs as inputs from its caller | always |
| `triage-request` | `sdlc/atomic/triage-request` | none: it takes the request, its origin and the candidates, readiness and area notes as inputs from its caller | always |
| `draft-design` | `sdlc/atomic/draft-design` | none: it takes the `Formal model:` line as an input from its caller; needs `formal-model`, and `codebase-design` from `mattpocock/skills` | always |
| `formal-model` | `sdlc/atomic/formal-model` | none: it takes the `Formal model:` line as an input from its caller | always |
| `record-adrs` | `sdlc/atomic/record-adrs` | none: it takes the file naming the repo's ADR conventions as an input from its caller | always |
| `build-issue` | `sdlc/atomic/build-issue` | none: it takes the checks as an input from its caller; needs `tdd` and `diagnosing-bugs` from `mattpocock/skills` | always |
| `update-docs` | `sdlc/atomic/update-docs` | none: it takes the knowledge base as an input from its caller | always |
| `open-pr` | `sdlc/atomic/open-pr` | none: it takes the ledger, the verification report and the closing reference as inputs from its caller; needs `review-change`, and uses `visual-pr` when installed | always |
| `survey-area` | `sdlc/atomic/survey-area` | none: it takes the knowledge base as an input from its caller | always |
| `restate-input` | `sdlc/atomic/restate-input` | none: invoked by `build-up-spec` and `bug-intake` | always |
| `reproduce-bug` | `sdlc/atomic/reproduce-bug` | none: invoked by `bug-intake` | always |
| `draft-prd` | `sdlc/atomic/draft-prd` | none: it takes the labels and the deferral as inputs from its caller; needs `draft-design` | always |
| `draft-issue` | `sdlc/atomic/draft-issue` | none: it takes the labels and the deferral as inputs from its caller; needs `draft-design` | always |
| `draft-slices` | `sdlc/atomic/draft-slices` | none: invoked by `slice-spec` | always |
| `build-up-spec` | `sdlc/flows/build-up-spec` | the knowledge base and backlog lines; needs `survey-area`, `restate-input`, `draft-prd`, `draft-issue`, `outcome-framing`, `wsjf`, `slice-spec`, `issue-tracker`, and `grilling` from `mattpocock/skills`; uses `bug-intake` when installed | always |
| `slice-spec` | `sdlc/flows/slice-spec` | the knowledge base line; needs `survey-area`, `draft-slices`, `draft-issue`, `wsjf` and `issue-tracker` | always |
| `bug-intake` | `sdlc/flows/bug-intake` | the knowledge base and backlog lines; needs `restate-input`, `survey-area`, `reproduce-bug`, `draft-issue`, `wsjf`, `check-ready` and `issue-tracker`; uses `build-up-spec` when installed | always |
| `intake` | `sdlc/flows/intake` | the knowledge base and backlog lines; needs `survey-area`, `check-ready`, `triage-request`, `issue-tracker`, and the flows it hands off to: `bug-intake`, `build-up-spec`, `slice-spec` and `implement-issue` | always |
| `implement-issue` | `sdlc/flows/implement-issue` | the knowledge base, checks, e2e, mutation and formal model lines; needs `check-ready`, `triage-design`, `draft-design`, `record-adrs`, `build-issue`, `update-docs`, `verify-change`, `review-change`, `address-findings`, `open-pr` and `issue-tracker`; uses `bare-clone-workflow` and `visual-pr` when installed | always |
| `paas-pulumi-infra-setup` | `paas/paas-pulumi-infra-setup` | none: a one-time, user-run scaffold that writes its own pointer line when run | always |
| `setup-factory-repo` | `setup-factory-repo` | none: a user-run skill that writes the factory repo's `AGENTS.md` block and its own `apm.yml` entries | `AGENTS.md` has a `<!-- factory-repo:start -->` block; anywhere else it is installed user-scope (`apm install -g`), since its first run starts from the folder holding the repos |
| `clone-code-repos` | `clone-code-repos` | none: the factory repo's `AGENTS.md` already tells a newcomer to run it | `AGENTS.md` has a `<!-- factory-repo:start -->` block |

## What a pick brings with it

Picking `build-up-spec` also picks `survey-area`, `restate-input`, `draft-prd`, `draft-issue`,
`outcome-framing`, `wsjf` and `slice-spec`. Picking `slice-spec` also picks `survey-area`,
`draft-slices`, `draft-issue` and `wsjf`. Picking `bug-intake` also picks `restate-input`, `survey-area`,
`reproduce-bug`, `draft-issue`, `wsjf` and `check-ready`. Picking `intake` also picks `survey-area`, `check-ready`, `triage-request`, `bug-intake`, `build-up-spec`,
`slice-spec` and `implement-issue`, and so what those pick. Picking `implement-issue` also picks `check-ready`,
`triage-design`, `draft-design`, `record-adrs`, `build-issue`, `update-docs`, `verify-change`,
`review-change`, `address-findings` and `open-pr`. Picking `draft-prd` or `draft-issue` also picks
`draft-design`; picking `draft-design` also picks `formal-model`; picking `address-findings` or `open-pr`
also picks `review-change`. Picking any of `build-up-spec`, `slice-spec`, `bug-intake`, `intake` and
`implement-issue` also picks `issue-tracker`. A skill that a picked skill needs stays picked: when the
user unselects one, name the skill that needs it.

## Entry forms

An `apm.yml` entry under `dependencies.apm` pins a katana skill at `src/skills/<path>` in one of three
forms. Each is the same pin to apm:

1. `git: Meito-ai/katana-sdlc-skills/src/skills/<path>` with `ref: <ref>`.
2. `git: https://github.com/Meito-ai/katana-sdlc-skills` (or the shorthand
   `git: Meito-ai/katana-sdlc-skills`) with `path: src/skills/<path>` and `ref: <ref>`. This is what
   `apm install <skill>@katana` writes.
3. The plain string `Meito-ai/katana-sdlc-skills/src/skills/<path>#<ref>`. This is what a one-line
   `apm install "Meito-ai/katana-sdlc-skills/src/skills/<path>#<ref>"` writes.

## Writing entries

Setup's own entry, `<path>` `setup-katana-skills`, sets the ref of every entry the run writes. With no
such entry, write form 2 with the full URL, at the ref the user gives.

- **Add** each newly chosen skill next to setup's entry, in its form, at its ref verbatim: copy its
  `git:` value too, changing only `<path>`.
- **Upgrade** every installed katana entry to setup's ref, in the form it already has: its `ref:`, or
  the `#<ref>` of its string. This is the upgrade path: `apm install setup-katana-skills@katana` moves
  setup's own entry to the newest tag, and a rerun of setup moves the rest.
- **Remove** an unselected skill with `apm uninstall Meito-ai/katana-sdlc-skills/src/skills/<path>`,
  using the `<path>` its entry pins, an old one included. That one identifier removes the entry in any of
  the three forms, and the skill's deployed copy with it.

An entry pinned to a semver range (`ref: "^0.2.0"`, as setups before the marketplace wrote) needs apm
>= 0.16 to resolve; the upgrade replaces the range with setup's ref.
