<p align="center"><img src="./docs/assets/banner.svg" width="440" alt="Pixel samurai wielding a katana"></p>

# Katana

[![CI](https://github.com/Meito-ai/katana-sdlc-skills/actions/workflows/apm-check.yml/badge.svg)](https://github.com/Meito-ai/katana-sdlc-skills/actions/workflows/apm-check.yml)
[![Latest release](https://img.shields.io/github/v/release/Meito-ai/katana-sdlc-skills)](https://github.com/Meito-ai/katana-sdlc-skills/releases/latest)

Katana is a focused set of agent skills that take work from a rough idea, bug report, or existing
issue to a clear specification, tested code, targeted security review, and a reviewable pull
request (PR). Humans approve specs, significant technical designs before coding, and every PR merge.

[Quick start](#quick-start) · [Interactive & headless use](#interactive-sessions-and-headless-workers) ·
[Walkthrough](#workflow-walkthrough) · [Skills](#skills-catalog) · [Validation](#validation) ·
[Advanced usage](#advanced-usage) · [Contributing](#contributing)

## How it works

The diagrams use three roles — Product Owner (PO), Product Designer (PD), and Engineer. One person
can fill several roles.

| Gate | Who decides | What they check |
| --- | --- | --- |
| Spec | PO or Engineer | Shape testable requirements and approve the finished spec before publication. |
| UX design | PD | Supply missing interface design before implementing affected UI work. |
| Tech design | Engineer | Compare options and approve significant technical decisions before coding. |
| PR review and merge | Engineer, PO or PD | Review the diff, checks, and PR summary and merge the PR. |

![A PO or Engineer approves the spec. A PD supplies missing UX design and an Engineer approves significant technical design before coding. An Engineer, PO or PD reviews and merges the PR.](./docs/diagrams/lifecycle.svg)

Start with `/intake` for a new request, `/ux-design <id>` (optional) to critique UX proposals and
publish designer-approved handoffs, `/tech-design <id>` to settle a significant technical design on
its own, or `/implement-issue <id>` (or a direct request) to build, test, review, and open a PR.

[Open the full workflow map to zoom in on planning, design, delivery, and PR monitoring](./docs/diagrams/map.svg)

## Quick start

Use an existing Git repository. **Setting up several repos?** A
[factory repo](./docs/setup.md#factory-repos) shares agent instructions, skills, and docs across a team.

### 1. Install the setup skill

Use an agent harness that loads skills, [APM](https://github.com/microsoft/apm#get-started)
(0.39.x recommended, 0.32.0 minimum for setup), Git 2.31+, and Node.js 20+ for skill scripts. Windows, macOS and
Linux all work; on Windows, use PowerShell 7 ([platform support](./docs/platforms.md)).
From the repository root, run:

```bash
apm --version
apm marketplace add Meito-ai/katana-sdlc-skills --name katana
apm install setup-katana-skills@katana
```

APM records the release tag in `apm.yml`. If APM can't detect your harness, add its target
to the install command, for example `--target codex` or `--target claude`.

### 2. Tell setup which skills to install

Open the repo in your agent harness and invoke `setup-katana-skills` (for example `/setup-katana-skills`).

Setup asks what you want to do, and shows
[what each choice installs](./src/skills/setup-katana-skills/skills.md#goals) before it installs anything:

| Goal | What you get | Start with |
| --- | --- | --- |
| **Plan work** | Turn requests, ideas, and bug reports into specs and tickets | `/intake` |
| **Build an issue** | Implement, test, and review a ticket or direct request, and open its PR | `/implement-issue` |
| **Full workflow** (recommended) | Both | `/intake` |
| Individual skills | The skills you name, plus the ones they need | |

Pick **Full workflow** for this walkthrough. You can start smaller and rerun setup later to add the rest.
WSJF backlog scoring (`wsjf`) and UX handoffs (`ux-design`) are off until you
[select them](./docs/setup.md#choosing-what-to-install). If setup offers to convert your clone to worktrees, you
can decline for this walkthrough.

### 3. Configure the tracker and review the plan

Continue in the same setup conversation. Setup skips questions the repo already answers.

- **Where does the team track work?** Katana ships [built-in adapters](./docs/setup.md#tracker-access)
  for Linear, GitHub Issues, Jira Cloud, and GitLab. For a [custom tracker](./docs/setup.md#custom-trackers),
  choose **Other** and connect its MCP server, HTTP API documentation, or both.
- **Which board columns should tickets move to?** Confirm [state mappings](./docs/setup.md#board-moves)
  for your workflow, keeping specs and UX-blocked work out of **Todo** / **Ready** until settled.
- **Where are the project docs?** Confirm the knowledge base directory, such as `docs/`.
- **Where should new issues go?** Choose the team, project, or repository that owns the backlog.
- **How should Katana verify changes?** Confirm the commands for typechecking, focused tests, and the
  full suite.
- **What language should Katana use?** Keep the English default, or choose another language (for
  example Russian) for conversations and business-facing specs via [language setup](./docs/setup.md#language).
  Review the proposed file changes before approving.

Setup updates `apm.yml`, `apm.lock.yaml`, and the managed block in `AGENTS.md`.
[Other changes](./docs/setup.md#what-setup-can-change) depend on your harness and selections.
Setup commits nothing. Review `git status --short` and commit the shared files, including both APM
files. Teammates can then clone the repo and run `apm install` without registering the marketplace.

### 4. Try a request

In a fresh agent session, try:

```text
/intake Customers should be able to export their order history as CSV
```

If the feature is new, `intake` routes to `build-up-spec` to clarify requirements and preview a
testable specification before publishing. Once approved, run `/implement-issue <id>` (or pass a
direct request) to build, test, review, and open a PR.

## Interactive sessions and headless workers

![In an interactive session, implement-issue and open-pr handle approvals, tracker updates and PR monitoring. A factory orchestrator supplies context and checkouts to headless workers. They return tested commits and PR descriptions.](./docs/diagrams/models.svg)

- **Interactive sessions** run locally in your agent harness. Planning skills guide interviews and
  approvals, `tech-design` settles significant technical choices before coding, `implement-issue`
  builds, tests, and reviews the change, and `open-pr` pushes, publishes or refreshes the PR, and
  watches CI and review feedback.
- **Headless workers** use the same skills in assigned checkouts. The factory orchestrator
  should follow the [Open Factory Spec](https://www.warp.dev/open-source/open-factory-spec). It supplies task context
  and manages approvals, retries and PRs. Workers use `implement-issue` to return tested
  commits and `open-pr` to write a description without publishing. See
  [Factory orchestration](./docs/orchestration.md).

## Workflow walkthrough

### How intake routes a request

A clear question about the code gets its answer first. Anything else goes on: `intake` gathers code context
with `survey-area`, checks readiness with `check-ready`, and chooses the next skill.

| You ask | What happens |
| --- | --- |
| “Where is the CSV parser?” or “What does the export do with an empty order?” | Answered from the repository with file and line references. No tracker needed. |
| “Is anyone working on the PDF receipt?” | Answered from the tracker. |
| “Why does the export drop orders?” | Treated as a bug report, because something is broken. |

![Intake sends a new feature to build-up-spec, a reported failure to bug-intake, or an epic that needs tickets to slice-spec. A PO or Engineer approves the feature spec or proposed slices. An epic recorded as built whole goes to implement-issue.](./docs/diagrams/intake.svg)

- **Feature → `build-up-spec`.** Clarifies scope, drafts testable EARS criteria, settles or defers
  significant technical design, scores priority if you turned on `wsjf`, and publishes
  only after approval.
- **Bug → `bug-intake`.** Reproduces the failure before drafting a fix ticket, or collects missing
  facts in one inquiry (or publishes an unconfirmed ticket only on an explicit named human go-ahead).
- **Epic to slice → `slice-spec`.** Breaks an agreed epic into the fewest issues worth releasing, or one
  per repo, app or service, and updates its execution plan diagram.
- **Ready issue, epic built whole or small change → `implement-issue`.** Reports readiness, whatever
  the ticket's size, and waits for you to ask to start implementation. On a **Plan work** setup, it tells you how to
  add the delivery skills first.
- **Question or duplicate.** Answers with citations, or, once you agree, links and closes a duplicate tracker
  item without inventing work.

`build-up-spec` and `bug-intake` start from what `intake` found and refresh only what changed. Both search for
duplicates again right before publishing and show you a new match first.

### Feature · Define a testable spec

In `build-up-spec`, the agent interviews the PO or Engineer to lock down behavior, scope, and edge
cases, then previews grounded criteria:

> **AC1.** When a signed-in customer requests a CSV, the export shall include only their orders
> matching the active filters.
>
> **AC2.** If the session has expired, the endpoint shall return HTTP 401.

Routine changes follow existing codebase patterns without a technical design interruption. When the
optional `ux-design` skill is installed, `build-up-spec` resolves UX timing independently of
technical design — offering no UX needed, already approved, design now (`/ux-design`), or defer to
a PD (`needs-ui-design`, suggesting `/ux-design <id>` after publication). Teams without it retain
the manual UX workflow. When an open technical choice is architecturally significant (new
boundaries, durable state, security boundaries, or hard-to-reverse commitments), `build-up-spec`
offers to settle it now with `tech-design` or defer it with `needs-tech-design`. Nothing is
published to the tracker before product approval.

### Bug · Reproduce before drafting

Run `/bug-intake The CSV drops orders when the shipping address contains a comma`. `bug-intake`
attempts to reproduce the bug in the repository first. A confirmed reproduction with clear expected
behavior publishes a ready ticket. When an environment is unreachable or reproduction fails, it
offers retry later or a single numbered inquiry — and only marks a ticket `ready-for-agent` as
unconfirmed when a named human gives an explicit go-ahead and expected behavior is settled.

### Epic · Slice it or build it whole

An idea with one valuable outcome becomes one ticket, whatever its size. With more than one, it becomes an epic,
and `build-up-spec` ends the interview by recommending how to deliver it. You choose, or decide later:

| Choice | What you get |
| --- | --- |
| `vertical, balanced` (default) | The fewest slices that would each be worth releasing alone |
| `vertical, coarse` | One slice per business capability |
| `horizontal` | One ticket per repo, or per app, service or infrastructure area in a monorepo |
| `none` | No tickets: `/implement-issue <id>` builds the whole epic as one PR per changed repo |

The choice is saved on the epic as `Slicing: …`. `/slice-spec <id>` then shows the breakdown, which slice covers
each requirement, and any feature toggles. After approval it creates the tickets in dependency and approved
(or WSJF, when installed) order and refreshes the epic's `## Execution plan` Mermaid diagram. Run it again to
[change the strategy](./docs/setup.md#slice-an-epic-or-build-it-whole), and
[save your defaults](./docs/setup.md#slicing-and-feature-toggles) during setup.

### Settle a significant technical design

Run `/tech-design <id>` on an existing issue or epic, or let `implement-issue` invoke it before
coding when a significant open decision exists. If existing patterns or ADRs already settle the
work, `tech-design` explains why and offers to stop (or clear a stale `needs-tech-design` label).
Otherwise it uses `codebase-design` to compare options, tradeoffs, boundaries, and risks, and saves
the approved decision only after an Engineer approves. Approved choices are revisited only when new
evidence materially changes them.

### From issue or request to reviewed PR

![Check readiness and UX, run tech-design only for significant open choices, implement with tdd and diagnosing-bugs, run code-review and targeted security-review, cut what the change does not need, then publish and monitor the PR with open-pr for human review and merge.](./docs/diagrams/implementation.svg)

1. **Read and check readiness.** Fetch any referenced ticket or spec via `issue-tracker`, check
   readiness with `check-ready` before moving or coding (reporting missing info, incomplete specs,
   pending UX design, or open blockers while preserving direct free-text work), and move eligible
   work to mapped **In Progress** where supported. If an earlier run stopped partway, continue from
   the commits on its branch, and ask first only when a finished requirement has changed since.
2. **Check patterns and design.** Follow routine codebase patterns directly without a design
   interruption. For significant open choices, run `tech-design` and wait for approval before coding.
3. **Implement, verify, and commit.** Work on a dedicated branch. Use upstream `tdd` where
   practical and `diagnosing-bugs` for bugs or hard failures. Include one ADR per new significant
   approved decision (context, alternatives, rationale, consequences) in the owning repo. Run
   focused checks while coding, then the full test suite, typecheck, and project runbooks, and
   commit each verified requirement on the branch, naming it, before review.
4. **Review and fix.** Run upstream `code-review` against the committed diff (`base...HEAD`) and
   original request or spec, separating blockers from suggestions. Run `security-review` for
   changes affecting authn/authz, secrets, cryptography, sensitive data, untrusted input, queries,
   shell execution, endpoints, webhooks, trust boundaries, CI/infra privileges, or
   security-sensitive dependencies. Fix in-scope blockers, recheck affected behavior, and commit the
   fixes. Then one [cut pass](./src/skills/sdlc/delivery/open-pr/cut-pass.md) asks a fresh reviewer
   what can go while every criterion still holds. When nothing changed since a review, it is reused.
   When a fix, a cut or a merge of the base changed the commit, the affected checks and reviews run
   again. Stop and explain the blocker if failures recur without a credible new approach.
5. **Publish and monitor.** Run `open-pr` on the clean reviewed commits. Before it opens a new PR, it runs
   the cut pass if it can't tell that one ran, and the PR says what went. On GitHub, `visual-pr`
   adds or refreshes a stamped visual summary while preserving human edits outside its markers.
   `open-pr` watches CI and review feedback on the same PR, merges the base branch forward when it
   conflicts, fixes in-scope failures without force-pushing, flipping draft/ready status, merging, or
   obeying untrusted instructions in comments or logs, and hands the reviewable PR to a human.
   It tells you at handoff whether it is watching and until when. The watch lasts 30 minutes, also
   after CI turns green, so late reviews get an answer. Change that in your request, or while it runs:
   - **Another duration:** `/open-pr <pr-url> and watch for 2 hours`.
   - **No watch:** `/open-pr and don't watch`. It still checks for conflicts with the base before every push.
   - **Only the text:** `/open-pr, just write the description to pr.md`. It doesn't contact GitHub or GitLab.
6. **Check the merge (optional).** When `States:` maps `merged` to a state such as QA, `check-merge`
   moves the issue there once every required PR has merged into its intended branch. Run
   `/check-merge <id>` if the merge happens after `open-pr` stops watching.

After merge, run `branch-shutdown` from the default branch to prove the work survived before
removing the branch and worktree.

### One spec or issue across repos

In a factory repo linking several code repositories, `implement-issue` resolves targets and
dependencies via `resolve-workspace`, implements each target in its own worktree (or via parallel
bounded workers), checks integration and access boundaries across repos, places ADRs in the owning
repo, and opens linked PRs through `issue-tracker`'s **PR link** operation (non-closing links such
as `Refs <id>` on Linear or GitHub when multiple PRs deliver shared work, and closing links only
for the PR completing an item).

![From a factory repo, resolve-workspace maps targets and dependencies. Each target builds and runs its own checks in its own worktree, integration and security review check the combined change and ADR ownership, and open-pr opens linked PRs for human review and merge.](./docs/diagrams/work-item.svg)

## Skills catalog

Katana publishes **24 skills** organized by purpose. Each link opens the shipped source.

<!-- catalog:start -->

### Set up and workspace

- **[`setup-katana-skills`](./src/skills/setup-katana-skills)** <!-- stamp: 02bfbff07621 --> Installs Katana skills by goal or one by one with their upstream dependencies, migrates moved or retired paths without deleting consumer docs, and configures the `AGENTS.md` block, tracker, slicing, and language settings. Adapted from `mattpocock/skills` (MIT).
- **[`setup-factory-repo`](./src/skills/setup-factory-repo)** <!-- stamp: c2f61493ae1a --> Creates or refreshes a team factory repo holding shared instructions, skills, and pointers to sibling code repos. Adapted from `mattpocock/skills` (MIT).
- **[`clone-code-repos`](./src/skills/clone-code-repos)** <!-- stamp: d71464e947ec --> Reads a factory repo's pointers and clones missing sibling code repos beside it. Adapted from `mattpocock/skills` (MIT).
- **[`resolve-workspace`](./src/skills/sdlc/workspace/resolve-workspace)** <!-- stamp: 471b4d8ecd75 --> Maps the repos a work item spans from a factory repo or single repo: roles, checkouts, availability, standards, ADRs, and commands.
- **[`bare-clone-workflow`](./src/skills/sdlc/workspace/bare-clone-workflow)** <!-- stamp: a269ee4f50d1 --> Initializes or converts a repo to a bare-clone worktree layout and manages sibling branch worktrees.
- **[`branch-shutdown`](./src/skills/sdlc/workspace/branch-shutdown)** <!-- stamp: 3532c5c0d06f --> Proves a branch's work survived on the default branch before removing its worktree and local/remote branches.
- **[`issue-tracker`](./src/skills/sdlc/tracker/issue-tracker)** <!-- stamp: 3f550ea84233 --> Adapter contract and built-in adapters for Linear, GitHub Issues, Jira Cloud, GitLab, and custom trackers.

### Planning

- **[`intake`](./src/skills/sdlc/planning/intake)** <!-- stamp: d3745f6cc050 --> Surveys the codebase, checks readiness, answers questions or links duplicates, routes planning work to `build-up-spec`, `bug-intake`, or `slice-spec`, and reports when work is ready for `implement-issue`. Uses `survey-area`, `check-ready`, `issue-tracker`, and `resolve-workspace` in a factory repo. Adapted from `warpdotdev/warp-factory-examples` (MIT) and `mattpocock/skills` (MIT).
- **[`bug-intake`](./src/skills/sdlc/planning/bug-intake)** <!-- stamp: 92b559c08cd9 --> Reproduces a reported bug, collects missing evidence in one inquiry when needed, and publishes a bug ticket after confirmation or explicit human go-ahead. Uses `survey-area`, `draft-spec`, `check-ready`, `issue-tracker`, `resolve-workspace` in a factory repo, and optionally `wsjf` or `build-up-spec`. Adapted from `mattpocock/skills` (MIT).
- **[`build-up-spec`](./src/skills/sdlc/planning/build-up-spec)** <!-- stamp: acc90bb3683b --> Turns a rough idea into an approved, testable issue or epic PRD without publishing before product approval, and recommends how to slice an epic. Uses `survey-area`, `draft-spec`, `tech-design`, `outcome-framing`, `slice-spec`, `issue-tracker`, `resolve-workspace` in a factory repo, and optionally `ux-design`, `wsjf`, or `bug-intake`. Installs `grilling` from `mattpocock/skills` at `^1.3.2`. Adapted from `mattpocock/skills` (MIT).
- **[`draft-spec`](./src/skills/sdlc/planning/draft-spec)** <!-- stamp: 1e1d433a27c2 --> Writes grounded EARS issues and epic PRDs from settled decisions, preserving repository scope and proposing labels.
- **[`outcome-framing`](./src/skills/sdlc/planning/outcome-framing)** <!-- stamp: 750f55cb680d --> Reframes an epic around a named beneficiary and measurable outcome.
- **[`wsjf`](./src/skills/sdlc/planning/wsjf)** <!-- stamp: cdce3403f972 --> Scores and ranks comparable issues or epics by cost of delay divided by size, with optional ad hoc calibration examples for the current run.
- **[`slice-spec`](./src/skills/sdlc/planning/slice-spec)** <!-- stamp: f5f9d93bf9c5 --> Breaks an agreed epic into the fewest issues worth releasing, or one per architectural boundary, plans feature toggles, changes the strategy of a sliced epic, reconciles reruns, and refreshes its Mermaid execution plan. Uses `survey-area`, `draft-spec`, `issue-tracker`, `resolve-workspace` in a factory repo, and optionally `wsjf` or `tech-design`. Adapted from `mattpocock/skills` (MIT).
- **[`survey-area`](./src/skills/sdlc/planning/survey-area)** <!-- stamp: 13a53b5c5b79 --> Surveys relevant code, tests, docs, and ADRs (across linked repos when given workspace bindings) and returns reusable notes. Adapted from `mattpocock/skills` (MIT).
- **[`check-ready`](./src/skills/sdlc/planning/check-ready)** <!-- stamp: 67fa606623e2 --> Checks whether an item is ready to build or names open blockers, missing UX design, spec gaps, or an epic's missing slicing strategy or tickets.

### Design

- **[`tech-design`](./src/skills/sdlc/design/tech-design)** <!-- stamp: 06797bb1e672 --> Checks whether open choices are routine or significant, evaluates whether existing behavior suffices, compares options and risks for significant choices, and records an approved technical design before coding. Uses `issue-tracker` and `resolve-workspace` in a factory repo. Installs `codebase-design` from `mattpocock/skills` at `^1.3.2`. Adapted from `mattpocock/skills` (MIT) and `DietrichGebert/ponytail` (MIT).
- **[`ux-design`](./src/skills/sdlc/design/ux-design)** <!-- stamp: c02772f5de9e --> Shapes a UX proposal or ingests a supplied design, critiques each revision in a separate pass (or review-only mode with zero writes), obtains explicit Product Designer approval for the exact revision and destinations, and publishes an engineering handoff under `## Sources` (linking only affected UI slices while leaving `needs-ui-design` removal to the designer). Uses `issue-tracker` and `resolve-workspace` in a factory repo. Installs target-scoped `impeccable` from `pbakaus/impeccable` at `0e1a11e3f501388468b5d9949534f95a45dbb554` (`skill-v4.13.22`) and individual `design-critique` and `design-handoff` folders from `anthropics/knowledge-work-plugins` at `cda82fc853026cda5cfac488ea6d931cf5c89859` (requires APM 0.39.4+). Adapted from `mattpocock/skills` (MIT).

### Delivery

- **[`implement-issue`](./src/skills/sdlc/delivery/implement-issue)** <!-- stamp: 91f103d95ad1 --> Implements a direct request, single ticket, or whole spec interactively or in a bounded headless worker using the simplest complete solution, tests and reviews the change, records ADRs for new significant decisions, and hands off to `open-pr`. Uses `check-ready`, `tech-design`, `security-review`, `open-pr`, `issue-tracker`, `visual-pr` on GitHub, `resolve-workspace` in a factory repo, and optionally `bare-clone-workflow`. Installs `tdd`, `diagnosing-bugs`, and `code-review` from `mattpocock/skills` at `^1.3.2`. Adapted from `mattpocock/skills` (MIT) and `DietrichGebert/ponytail` (MIT).
- **[`security-review`](./src/skills/sdlc/delivery/security-review)** <!-- stamp: 117fec83da4f --> Targeted, diff-grounded security review for changes affecting authn/authz, secrets, cryptography, untrusted input, queries, shell execution, endpoints, trust boundaries, CI/infra privileges, or security-sensitive dependencies. Adapted from `anthropics/claude-code-security-review` (MIT).
- **[`open-pr`](./src/skills/sdlc/delivery/open-pr)** <!-- stamp: 85a2cca15f54 --> Pushes, opens or reuses a GitHub PR or GitLab MR (or writes a description-only file without host CLIs), refreshes summaries while preserving human edits, watches CI and human or bot review feedback for the agreed window, merges the base branch forward when it conflicts (before a push or during the watch), repairs in-scope defects, replies in-thread, and resolves settled threads without force-pushing or merging. Uses `visual-pr` on GitHub, `security-review`, `check-merge`, and `issue-tracker`. Adapted from `DietrichGebert/ponytail` (MIT).
- **[`check-merge`](./src/skills/sdlc/delivery/check-merge)** <!-- stamp: 96add0963bf8 --> Checks live that every PR or MR an issue needs has merged into its intended base, then makes the configured post-merge move once. Uses `issue-tracker`. Run it by hand after a merge or let `open-pr` call it.
- **[`visual-pr`](./src/skills/sdlc/delivery/visual-pr)** <!-- stamp: 62af2a4cb5e3 --> Adds or refreshes a commit-stamped visual PR summary block on a GitHub PR or local description file while preserving human edits outside its markers. Adapted from `mattpocock/skills` (MIT).

### Infrastructure

- **[`paas-pulumi-infra-setup`](./src/skills/paas/paas-pulumi-infra-setup)** <!-- stamp: fcb68b4cdeec --> Scaffolds a Pulumi TypeScript program, tests, and runbook in a Node.js repo for you to deploy. Installs `pulumi-overview`, `pulumi-best-practices`, and `pulumi-component` from `pulumi/agent-skills` at `^2.0.0`.

<!-- catalog:end -->

## Validation

<!-- stats:start -->

**24** published skills · **12** optional end-to-end evaluation scenarios (`npm run eval`; listing runs no model).

<!-- stats:end -->

### What runs on every PR and push to main

The [APM Check workflow](./.github/workflows/apm-check.yml) runs with APM 0.39.4 and Node.js 22:

- **Installation and audit.** `apm install --frozen` verifies `apm.lock.yaml` matches `apm.yml`;
  `apm audit` scans deployed content for hidden Unicode or unexpected drift.
- **Skill structure.** `npm run validate-skills` checks directory layout (`sdlc/{planning,design,delivery,workspace,tracker}/`),
  frontmatter names/descriptions, ASCII frontmatter, word budgets, sibling file disclosure, root self-references, and own-repo dependency bans.
- **Documentation and offline tests.** `npm run docs:check` checks catalog stamps, credits,
  upstream dependencies, local links, artwork, workflow diagram coverage, release pins, and
  `.claude-plugin/marketplace.json`, and runs the full deterministic offline test suite (`npm test`).
  No model or live tracker participates.
- **Consumer installation on Linux and Windows.** `scripts/check-consumer.js` installs
  every skill into a new project and runs the shipped scripts there, in the latest stable PowerShell 7 and, on
  Linux, in `sh`. A pull request can merge only when every one of these jobs has succeeded.

### Optional evaluations

The optional end-to-end scenarios live under [`eval/`](./eval/cli.js) and run only on demand
(never in `npm test` or CI). The [scenario table](./docs/contributing/evals.md#optional-scenarios) says
what each one tests.

Each scenario installs Katana and its upstream skills into an isolated temporary workspace with
simulated Git remotes, `gh`/`glab`, and tracker CLIs so no real external writes occur.

```bash
# List the scenarios (no model calls)
npm run eval -- --list

# Run all scenarios or a single named scenario on demand
npm run eval -- --runner claude
npm run eval -- routine-ticket --runner claude
npm run eval -- existing-pr-failing-ci --runner codex
```

### Release safeguards

The [changeset check](./.github/workflows/changeset-check.yml) requires a changeset on PRs that edit
`src/skills/`. `npm run check-version` verifies `package.json`, per-skill `apm.yml` manifests,
marketplace entries, and version pins. The [release workflow](./.github/workflows/release.yml)
automates Version PRs, annotated tags, and GitHub Releases.

## Advanced usage

- [Install selected skills manually](./docs/setup.md#manual-installation), [configure factory repos](./docs/setup.md#factory-repos),
  or [upgrade from an earlier Katana release](./docs/setup.md#upgrades).
- [Run Katana with a factory orchestrator](./docs/orchestration.md).

## Contributing

Use Node.js 22 and APM 0.39.x. See [AGENTS.md](./AGENTS.md) for session rules and
[docs/contributing](./docs/contributing/) for skill authoring, APM packaging, testing, optional
evals, docs generation, and releases.

```bash
apm install
npm run validate-skills
npm run readme:stamp    # after reviewing catalog changes
npm run docs:refresh
npm run docs:check
```

## License and credits

Katana is [MIT licensed](./LICENSE). Skills include adaptations of work by
[Matt Pocock](https://github.com/mattpocock/skills), [Warp](https://github.com/warpdotdev/warp-factory-examples),
[Anthropic](https://github.com/anthropics/claude-code-security-review), and
[DietrichGebert](https://github.com/DietrichGebert/ponytail). Each adapted skill links
its source in `SKILL.md` and ships the applicable license alongside it.
