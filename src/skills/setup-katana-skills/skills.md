# The skills this setup manages

Read this in step 1. Every skill comes from `Meito-ai/katana-sdlc-skills` at `src/skills/<path>`:

| Skill | `<path>` | Wiring it needs | Available when |
|---|---|---|---|
| `bare-clone-workflow` | `sdlc/utilities/bare-clone-workflow` | worktree rules, bootstrap commands, the layout itself | always |
| `branch-shutdown` | `sdlc/utilities/branch-shutdown` | one rule naming the default branch | always |
| `visual-pr` | `sdlc/atomic/visual-pr` | the PR description rule | on GitHub |
| `outcome-framing` | `sdlc/atomic/outcome-framing` | none: invoked on demand or by `build-up-spec` | always |
| `issue-tracker` | `sdlc/adapters/issue-tracker` | the tracker line, and where the tracker lines live | always |
| `wsjf` | `sdlc/atomic/wsjf` | the default comparison scope the calling flows read | always |
| `check-change` | `sdlc/atomic/check-change` | the checks, e2e and mutation lines | always |
| `verify-behavior` | `sdlc/atomic/verify-behavior` | the verification and e2e lines | always |
| `verify-change` | `sdlc/atomic/verify-change` | none; needs `check-change` and `verify-behavior` | always |
| `maintain-verification-map` | `sdlc/atomic/maintain-verification-map` | none: it reads the verification line, or takes the pack and its scope from its caller; needs `verify-behavior` | always |
| `review-change` | `sdlc/atomic/review-change` | none: it takes the standards, ADR and verification pack paths as inputs from its caller | always |
| `address-findings` | `sdlc/atomic/address-findings` | none: its caller passes the ledger, checks, standards and ADRs; reads `review-change`'s ledger | always |
| `check-ready` | `sdlc/atomic/check-ready` | none: its caller passes the item, PRD, blockers and, for a bug, its decisions, notes and reproduction | always |
| `triage-request` | `sdlc/atomic/triage-request` | none: it takes the request, its origin and the candidates, readiness and area notes as inputs from its caller | always |
| `triage-tech-design` | `sdlc/atomic/triage-tech-design` | none: it takes the item and, optionally, the ADR conventions as inputs from its caller, and judges whether its open choices are significant | always |
| `draft-design` | `sdlc/atomic/draft-design` | none: it takes the `Formal model:` line as an input from its caller; needs `codebase-design` from `mattpocock/skills` | always |
| `build-issue` | `sdlc/atomic/build-issue` | none: it takes the checks, and optionally the ADR conventions, knowledge base and verification pack, as inputs from its caller; needs `tdd` and `diagnosing-bugs` from `mattpocock/skills` | always |
| `open-pr` | `sdlc/atomic/open-pr` | none: its caller passes the ledger, verification report and closing reference; needs `review-change`, and `visual-pr` on GitHub | always |
| `assess-pr` | `sdlc/atomic/assess-pr` | none: its caller passes the snapshot | always |
| `survey-area` | `sdlc/atomic/survey-area` | none: it takes the knowledge base and verification pack as inputs from its caller | always |
| `reproduce-bug` | `sdlc/atomic/reproduce-bug` | none: invoked by `bug-intake`, which passes the verification pack | always |
| `draft-spec` | `sdlc/atomic/draft-spec` | none: it takes the level, the labels and the deferral as inputs from its caller; needs `draft-design` | always |
| `draft-slices` | `sdlc/atomic/draft-slices` | none: invoked by `slice-spec` | always |
| `resolve-workspace` | `sdlc/atomic/resolve-workspace` | none: it reads the factory repo's pointers and each linked repo at run time; flows run it only in a factory repo | `AGENTS.md` has a `<!-- factory-repo:start -->` block |
| `build-up-spec` | `sdlc/flows/build-up-spec` | the knowledge base and backlog lines, and the verification line when set; needs `survey-area`, `triage-tech-design`, `draft-design`, `draft-spec`, `outcome-framing`, `wsjf`, `slice-spec`, `issue-tracker` and `grilling` from `mattpocock/skills`, and `resolve-workspace` in a factory repo; offers `tech-design`, uses `bug-intake` when installed | always |
| `tech-design` | `sdlc/flows/tech-design` | knowledge base, optional formal model and verification lines, needs `survey-area`, `triage-tech-design`, `draft-design` and `issue-tracker`, and `resolve-workspace` in a factory repo | always |
| `slice-spec` | `sdlc/flows/slice-spec` | the knowledge base line, and the verification line when set; needs `survey-area`, `draft-slices`, `draft-spec`, `wsjf` and `issue-tracker`, and `resolve-workspace` in a factory repo; offers `tech-design` | always |
| `bug-intake` | `sdlc/flows/bug-intake` | the knowledge base and backlog lines, and the verification line when set; needs `survey-area`, `reproduce-bug`, `draft-spec`, `wsjf`, `check-ready` and `issue-tracker`, and `resolve-workspace` in a factory repo; uses `build-up-spec` when installed | always |
| `intake` | `sdlc/flows/intake` | the knowledge base and backlog lines, and the verification line when set; needs `survey-area`, `check-ready`, `triage-request`, `issue-tracker`, `resolve-workspace` in a factory repo, and the flows it hands off to: `bug-intake`, `build-up-spec`, `slice-spec` and `implement-issue` | always |
| `implement-issue` | `sdlc/flows/implement-issue` | the knowledge base, checks, e2e, mutation, formal model and verification lines; needs `check-ready`, `triage-tech-design`, `draft-design`, `build-issue`, `check-change`, `verify-behavior`, `review-change`, `address-findings`, `open-pr`, `repair-pr` and `issue-tracker`, `resolve-workspace` in a factory repo and `visual-pr` on GitHub; uses `bare-clone-workflow` when installed | always |
| `repair-pr` | `sdlc/flows/repair-pr` | none: it reads the code host through `gh` or `glab` | always |
| `create-verification-map` | `sdlc/flows/create-verification-map` | none: a user-run flow that writes the verification line itself, only once the user approves the proved pack; needs `verify-behavior`, and `resolve-workspace` in a factory repo; offered beside `implement-issue` and `verify-behavior`, never brought by another pick | always; recommended when the repo has something to run and no `Verification:` pack; run from a factory repo, it records one product map for its child repos in the factory repo |
| `paas-pulumi-infra-setup` | `paas/paas-pulumi-infra-setup` | none: a one-time, user-run scaffold that writes its own pointer line when run | always |
| `setup-factory-repo` | `setup-factory-repo` | none: a user-run skill that writes the factory repo's `AGENTS.md` block and its own `apm.yml` entries | `AGENTS.md` has a `<!-- factory-repo:start -->` block; anywhere else it is installed user-scope (`apm install -g`), since its first run starts from the folder holding the repos |
| `clone-code-repos` | `clone-code-repos` | none: the factory repo's `AGENTS.md` already tells a newcomer to run it | `AGENTS.md` has a `<!-- factory-repo:start -->` block |

## What a pick brings with it

Picking `tech-design` also picks `survey-area`, `triage-tech-design`, `draft-design` and `issue-tracker`.
Picking `build-up-spec` also picks `tech-design`, `triage-tech-design`, `draft-design`, `survey-area`, `draft-spec`, `outcome-framing`, `wsjf` and
`slice-spec`. Picking `slice-spec` also picks `tech-design`, `survey-area`, `draft-slices`, `draft-spec` and `wsjf`.
Picking `bug-intake` also picks `survey-area`, `reproduce-bug`, `draft-spec`, `wsjf` and `check-ready`. Picking `intake` also picks `survey-area`, `check-ready`, `triage-request`, `bug-intake`, `build-up-spec`,
`slice-spec` and `implement-issue`, and so what those pick. Picking `implement-issue` also picks `check-ready`, `triage-tech-design`,
`draft-design`, `build-issue`, `check-change`, `verify-behavior`, `review-change`, `address-findings`, `open-pr` and `repair-pr`. Picking `repair-pr` also picks `assess-pr`, `build-issue`, `check-change`, `verify-behavior`, `review-change` and `open-pr`. Picking `verify-change` also picks `check-change` and `verify-behavior`. Picking `maintain-verification-map` also picks `verify-behavior`. Picking
`draft-spec` also picks `draft-design`; picking `address-findings` or `open-pr`
also picks `review-change`. On GitHub, picking `open-pr`, `implement-issue` or `repair-pr` also picks `visual-pr`. On GitHub: `origin` or a factory repo's linked repo `remote` is there. Picking `create-verification-map` also picks `verify-behavior`. Picking any of `build-up-spec`, `slice-spec`, `bug-intake`, `intake`,
`implement-issue` and `repair-pr` also picks `issue-tracker`. In a factory repo, picking any of `intake`, `build-up-spec`, `bug-intake`,
`tech-design`, `slice-spec`, `implement-issue` and `create-verification-map` also picks `resolve-workspace`. A skill that a picked skill needs stays picked: when the
user unselects one, name the skill that needs it.

## Entry forms

An `apm.yml` entry under `dependencies.apm` pins a katana skill at `src/skills/<path>` in one of three
forms. Each is the same pin to apm:

1. `git: Meito-ai/katana-sdlc-skills/src/skills/<path>` with `ref: <ref>`.
2. `git: https://github.com/Meito-ai/katana-sdlc-skills` (or the shorthand
   `git: Meito-ai/katana-sdlc-skills`) with `path: src/skills/<path>` and `ref: <ref>`. This is what
   `apm install <skill>@katana` writes.
3. The plain string `Meito-ai/katana-sdlc-skills/src/skills/<path>#<ref>`, which a one-line
   `apm install` of that string writes.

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
