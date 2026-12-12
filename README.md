<p align="center"><img src="./docs/assets/banner.svg" width="440" alt="Pixel samurai wielding a katana"></p>

# Katana

[![CI](https://github.com/Meito-ai/katana-sdlc-skills/actions/workflows/apm-check.yml/badge.svg)](https://github.com/Meito-ai/katana-sdlc-skills/actions/workflows/apm-check.yml)
[![Latest release](https://img.shields.io/github/v/release/Meito-ai/katana-sdlc-skills)](https://github.com/Meito-ai/katana-sdlc-skills/releases/latest)

Katana is a set of composable agent skills that take a request from a one-line idea or bug report
to a specification, tested code and an open pull request (PR). You decide the scope, settle design
questions and review the evidence before merging.

[Quick start](#quick-start) · [Execution models](#two-execution-models) ·
[Walkthrough](#workflow-walkthrough) · [Skills](#skills-catalog) · [Validation](#validation) ·
[Advanced usage](#advanced-usage) · [Contributing](#contributing)

## How it works

![Intake routes the request. A specification defines what to build. The agent implements, verifies and reviews the change before handing the PR to people.](./docs/diagrams/lifecycle.svg)

Start with `/intake` when you have a request. If you already have a specified issue, go straight to
`/implement-issue <id>`. A question can end with an answer. A change can end with a PR that lists
the checks, evidence gaps and unresolved findings.

[Open the full workflow map to zoom in on decisions, retries and stop conditions](./docs/diagrams/map.svg)

## Quick start

Use an existing Git repository. **Setting up several repos?** A
[factory repo](./docs/setup.md#factory-repos) shares agent instructions, skills and docs across a team.

### 1. Install setup

This example uses Claude Code and GitHub Issues. Install [APM](https://github.com/microsoft/apm#get-started)
(0.39.x recommended, 0.32.0 minimum for setup), Node.js 20+ for skill scripts and GitHub CLI 2.94+
with access to the repo. From the repository root, run these shell commands.

```bash
apm --version
gh auth status
apm marketplace add Meito-ai/katana-sdlc-skills --name katana
apm install setup-katana-skills@katana --target claude
```

Run `gh auth login` if you need to sign in. APM records the release tag in `apm.yml`. This page
tracks the source tree, so check your pinned release when integrating individual skills.

### 2. Choose the workflow

Open Claude Code in that repo and run `/setup-katana-skills`.

- Choose **`intake`**. Keep the dependencies it selects, including `issue-tracker`, the feature,
  bug, slicing and implementation flows, and their atomic skills. Leave worktree conversion off
  for a first run in a plain clone.
- Choose **GitHub** as the tracker and your `owner/repo` as the backlog. Confirm access and
  keep states as labels unless you want board moves. You can also
  [configure Linear, Jira or GitLab](./docs/setup.md#tracker-access).
- Confirm where project docs live and how to run the typecheck, one test file and the full
  suite. Review the proposed file changes before approving.

Setup updates `apm.yml` and `apm.lock.yaml` and manages a block in `AGENTS.md`. It mirrors that
block in an existing `CLAUDE.md` unless the file already points to `AGENTS.md`. If you use
Claude Code and have no `CLAUDE.md`, add one containing `@AGENTS.md` so it loads those rules.
[Optional changes](./docs/setup.md#what-setup-can-change) include local tracker settings, hooks,
skill replacements and moving the clone. Setup commits nothing. Review `git status --short` and
commit the shared files, including both APM files. Teammates can then clone the repo and run
`apm install` without registering the marketplace.

### 3. Try a request

In a fresh agent session, try the following in a project with order history.

```text
/intake Customers should be able to export their order history as CSV
```

If the feature is new, expect `Route: feature` and a conversation about scope. You can edit the
draft before publishing. For a change that fits one session, publishing gives you an issue link
and acceptance criteria. Run `/implement-issue <id>` when you're ready to authorize the build,
push and PR.

**Intake can act on the tracker.** It can comment on an existing item, close a duplicate report,
publish a confirmed bug through the bug flow or start implementation of a ready issue. Use a
test backlog if you're exploring.

## Two execution models

![A local flow brings questions to you. A custom orchestrator calls atomic skills and handles decisions, tracker writes and retries.](./docs/diagrams/models.svg)

**Interactive flows** run in your agent session. The flow gathers context, calls individual skills,
uses the tracker adapter and asks you to resolve open decisions.

**Atomic skills** run unattended with explicit inputs. Your orchestrator reads the result, stores
artifacts, updates the tracker and decides when to retry or bring in a person. Start with the
[calling convention](./docs/orchestration.md#binding-inputs-and-outputs) and
[skill contracts](./docs/atomic-skills.md).

## Workflow walkthrough

### From order history to a spec

![Intake can answer, identify a duplicate, route a feature or bug to a spec flow, slice an epic or start a ready issue.](./docs/diagrams/intake.svg)

For the CSV request, `intake` searches the tracker, surveys code and tests, and checks readiness.
The feature, bug and slicing flows reuse that survey. If you enter one directly with an item
and no survey, it gathers its own context.

- **A question** such as “Where do I download my orders?” can end with an answer. If investigation
  reveals a change is needed, intake adds the findings and routes again.
- **A duplicate** adds the request to the original item and closes a duplicate tracker input.
  If the feature already exists in code, intake points to it and leaves the tracker alone.
- **A new feature** goes to `build-up-spec`. Intake carries uncertain choices forward as provisional
  recommendations for review.

Suppose the order page already has an export menu. Do customers need every order or only the
filtered rows? Which columns? How should the download handle an expired session? You settle scope,
success measures and rollout, then confirm that a single session can build and verify the change.
The issue preview might pair these criteria with tests at the download endpoint.

> **AC1.** When a signed-in customer requests a CSV, the export shall include only their orders
> matching the active filters.
>
> **AC2.** If the session has expired, the endpoint shall return HTTP 401.

Review the design, criteria, labels, target and any priority score. Choose **edit** or **publish**.
If the tracker is unreachable, you get text to paste.

**When the work grows.** Background exports and email delivery might need several sessions. Approve
an epic with a product requirements document (PRD). Once its technical design is settled,
`slice-spec` asks you to check the proposed tickets, blockers, testing interfaces and requirement
coverage. Approval publishes the tickets and identifies which can start. A deferred epic design
waits for an engineer to run `/build-up-spec <id>`. A missing UI design still allows slicing.
Only affected tickets inherit `needs-ui-design`.

### If the export breaks

Try `/bug-intake The CSV drops orders when the shipping address contains a comma`.
A confirmed reproduction with a clear expected result and no open questions can go straight
to a published `ready-for-agent` issue with severity, regression criteria and the next command,
`/implement-issue <id>`.
A failed reproduction or missing evidence prompts one numbered inquiry. Supply the input and
expected output to retry. If you choose to proceed with gaps, or nobody is present, the flow
records triage notes and `needs-info`. Reply and rerun `/bug-intake <id>`. Only a person can
confirm that the behavior was intended. For an existing tracker item, the flow records the reason
and closes it as `wontfix`. For a free-text report, it stops and explains why.

### From issue to reviewed PR

![Readiness and design precede the build. Verification failures return to implementation. Review allows up to three fix rounds before asking a person how to proceed.](./docs/diagrams/implementation.svg)

1. **Check readiness.** Run `/implement-issue <id>` for the CSV issue. Open blockers stop the build
   unless you approve stacking on a blocker's branch. For an item marked `needs-ui-design`, a designer
   must attach the design under `Sources` and remove the label. Missing criteria or unconfirmed
   behavior go back to specification or bug intake.
2. **Settle the design.** The flow starts a branch. With a bare clone it hands you a new worktree
   path to continue in. An issue can reach this step with technical design deferred. If the design
   is still open, review the proposed interfaces and tests and approve the design before coding.
3. **Build and verify.** The agent writes failing tests for the filtered download and expired
   session, implements the change and commits it. Verification records checks and evidence or gaps
   against the commit. A failed check sends the change back to the build.
4. **Review and fix.** Sub-agents check the spec, repository standards, correctness and security.
   The findings ledger tracks each fix through verification and re-review. Decisions come back
   to you. After three fix rounds with important issues still open, choose a new approach with
   another three rounds or open the PR listing the findings.
5. **Hand off.** With evidence current for the final commit, the flow pushes and opens or updates
   a GitHub PR or GitLab merge request. On GitHub, an installed `visual-pr` adds a visual summary.
   **Your team reviews and merges.** After merge, you can run the optional `branch-shutdown`
   utility from the default branch to check the work survived and retire the named branch
   and its worktree.

## Skills catalog

Pick a **flow** for a conversation or an **atomic** skill for one step. Each name opens the
shipped source. Follow **Atomic** for that skill’s inputs, results, dependencies and credits.

<!-- catalog:start -->

### Set up a workspace

- **[`setup-katana-skills`](./src/skills/setup-katana-skills)** <!-- stamp: 1eb27868a408 --> Setup · Installs your picks and records the checks and conventions you approve.
  Uses `issue-tracker` for tracker setup and `bare-clone-workflow` if you choose a bare clone.
- **[`setup-factory-repo`](./src/skills/setup-factory-repo)** <!-- stamp: c2f61493ae1a --> Setup · Moves shared instructions and skills into a team repo with local commits after approval. Interview adapted from `mattpocock/skills` (MIT).
- **[`clone-code-repos`](./src/skills/clone-code-repos)** <!-- stamp: d71464e947ec --> Setup · Reads the factory’s pointers and clones missing repos beside it. Interview adapted from `mattpocock/skills` (MIT).
- **[`issue-tracker`](./src/skills/sdlc/adapters/issue-tracker)** <!-- stamp: 3f550ea84233 --> Adapter · Translates flow operations into reads and writes for Linear, GitHub, Jira, GitLab or a custom tracker.

### Route and investigate

- **[`intake`](./src/skills/sdlc/flows/intake)** <!-- stamp: e9e67eccdf4c --> Flow · Answers a question, records a duplicate or hands a change to the right flow.
  Needs `survey-area`, `check-ready`, `triage-request` and `issue-tracker`, then `build-up-spec`, `bug-intake`, `slice-spec` or `implement-issue` for that route. Adapted from `warpdotdev/warp-factory-examples` (MIT).
- **[`survey-area`](./src/skills/sdlc/atomic/survey-area)** <!-- stamp: 4fa1c9522ed6 --> [Atomic](./docs/atomic-skills.md#survey-area) · Finds relevant code, tests and past decisions and returns reusable notes.
- **[`triage-request`](./src/skills/sdlc/atomic/triage-request)** <!-- stamp: edaafdbedd45 --> [Atomic](./docs/atomic-skills.md#triage-request) · Compares the request with code and possible duplicates and returns a route with evidence.
- **[`bug-intake`](./src/skills/sdlc/flows/bug-intake)** <!-- stamp: f984c3183bb8 --> Flow · Publishes a reproduced issue or collects missing facts in one inquiry.
  Needs `survey-area`, `reproduce-bug`, `draft-spec`, `draft-design`, `wsjf`, `check-ready` and `issue-tracker`. Can hand ideas to `build-up-spec`. Adapted from `mattpocock/skills` (MIT).
- **[`reproduce-bug`](./src/skills/sdlc/atomic/reproduce-bug)** <!-- stamp: 249478cb659f --> [Atomic](./docs/atomic-skills.md#reproduce-bug) · Runs the reported steps and returns evidence or gaps for the reporter.

### Specify and prioritize

- **[`build-up-spec`](./src/skills/sdlc/flows/build-up-spec)** <!-- stamp: ee6b95d2ebef --> Flow · Turns an idea into an approved issue or an epic with a product requirements document (PRD).
  Needs `survey-area`, `draft-spec`, `draft-design`, `outcome-framing`, `wsjf`, `slice-spec` and `issue-tracker`. Can hand bugs to `bug-intake`. Installs `grilling` from `mattpocock/skills` at `^1.3.2`. Adapted from `triage` in `mattpocock/skills` (MIT).
- **[`draft-spec`](./src/skills/sdlc/atomic/draft-spec)** <!-- stamp: ce3b6f69bffb --> [Atomic](./docs/atomic-skills.md#draft-spec) · Writes an issue or epic from decisions, flags missing facts and proposes labels.
- **[`draft-design`](./src/skills/sdlc/atomic/draft-design)** <!-- stamp: 6ed0bbc9db59 --> [Atomic](./docs/atomic-skills.md#draft-design) · Checks for a settled design or drafts interfaces, test boundaries and open choices.
- **[`outcome-framing`](./src/skills/sdlc/atomic/outcome-framing)** <!-- stamp: d600d2f94337 --> [Atomic](./docs/atomic-skills.md#outcome-framing) · Rewrites an epic around a beneficiary and a measurable outcome.
- **[`wsjf`](./src/skills/sdlc/atomic/wsjf)** <!-- stamp: babd31321f18 --> [Atomic](./docs/atomic-skills.md#wsjf) · Ranks comparable issues or epics by cost of delay divided by size.
- **[`slice-spec`](./src/skills/sdlc/flows/slice-spec)** <!-- stamp: 7fadf3510f98 --> Flow · Publishes child issues and their blocking relationships after you approve the breakdown.
  Needs `survey-area`, `draft-slices`, `draft-spec`, `draft-design`, `wsjf` and `issue-tracker`. Adapted from `mattpocock/skills` (MIT).
- **[`draft-slices`](./src/skills/sdlc/atomic/draft-slices)** <!-- stamp: 6142ef701920 --> [Atomic](./docs/atomic-skills.md#draft-slices) · Maps requirements to proposed issues and highlights coverage gaps.

### Build and verify

- **[`implement-issue`](./src/skills/sdlc/flows/implement-issue)** <!-- stamp: ca232740583e --> Flow · Builds a ready change test-first, verifies it and opens a PR with review findings.
  Needs `check-ready`, `draft-design`, `build-issue`, `verify-change`, `review-change`, `address-findings`, `open-pr` and `issue-tracker`. Can use `bare-clone-workflow` and `visual-pr`. Adapted from `mattpocock/skills` (MIT).
- **[`check-ready`](./src/skills/sdlc/atomic/check-ready)** <!-- stamp: 9028d6ceef96 --> [Atomic](./docs/atomic-skills.md#check-ready) · Identifies what can be built now or names the first blocker.
- **[`build-issue`](./src/skills/sdlc/atomic/build-issue)** <!-- stamp: 2969d5bcc8cc --> [Atomic](./docs/atomic-skills.md#build-issue) · Tests the criteria, commits the implementation and reports the checks.
- **[`verify-change`](./src/skills/sdlc/atomic/verify-change)** <!-- stamp: 110225a0e7dc --> [Atomic](./docs/atomic-skills.md#verify-change) · Records check results and optional end-to-end evidence against one commit.

### Review and publish

- **[`review-change`](./src/skills/sdlc/atomic/review-change)** <!-- stamp: 8c26c3c2c8ea --> [Atomic](./docs/atomic-skills.md#review-change) · Reviews the diff from several angles and writes a findings ledger.
- **[`address-findings`](./src/skills/sdlc/atomic/address-findings)** <!-- stamp: 2312ef27d6f2 --> [Atomic](./docs/atomic-skills.md#address-findings) · Fixes, answers or escalates each open finding and returns an updated ledger.
- **[`open-pr`](./src/skills/sdlc/atomic/open-pr)** <!-- stamp: 2269438abbc2 --> [Atomic](./docs/atomic-skills.md#open-pr) · Opens or updates a pull or merge request, or writes just the description.
- **[`visual-pr`](./src/skills/sdlc/atomic/visual-pr)** <!-- stamp: d144dead02ff --> [Atomic](./docs/atomic-skills.md#visual-pr) · Adds a visual summary stamped with the branch head to a GitHub PR or a local file.

### Manage local branches

- **[`bare-clone-workflow`](./src/skills/sdlc/utilities/bare-clone-workflow)** <!-- stamp: a269ee4f50d1 --> Utility · Creates or converts a clone and adds a separate worktree for each branch.
- **[`branch-shutdown`](./src/skills/sdlc/utilities/branch-shutdown)** <!-- stamp: 3532c5c0d06f --> Utility · Checks that the work survived on the default branch before asking to remove the branch and worktree.

### Scaffold infrastructure

- **[`paas-pulumi-infra-setup`](./src/skills/paas/paas-pulumi-infra-setup)** <!-- stamp: fcb68b4cdeec --> Infrastructure · Scaffolds a Pulumi TypeScript program, tests and runbook in a Node.js repo. You deploy it.
  Installs `pulumi-overview`, `pulumi-best-practices` and `pulumi-component` from `pulumi/agent-skills` at `^2.0.0`.

<!-- catalog:end -->

## Validation

<!-- stats:start -->

**27** published skills, including **15** atomic skills.
**428** offline tests passed in the full suite.

**Evaluation inventory** · **16** scenarios across **5** skills. Listing scenarios does not run a model.

<!-- stats:end -->

### What runs on every PR and push to main

The [APM Check workflow](./.github/workflows/apm-check.yml) runs two jobs. You can reproduce
them from the repo root with APM 0.39.4 and Node.js 22.

- **Installation and audit.** `apm install --frozen` checks the manifest against the lockfile.
  `apm audit` scans deployed content for problems such as hidden Unicode. CI also checks
  `git status --porcelain` for unexpected changes. A clean install says nothing about how an
  agent will interpret a prompt.
- **Skill structure.** `npm run validate-skills` checks names, locations, descriptions, size
  limits and local references. These rules catch packaging mistakes. A well-formed skill
  can still give the wrong advice.
- **Documentation.** `npm run readme:check` checks catalog and contract stamps, credits,
  upstream dependencies, local links, artwork, diagram coverage, release pins and marketplace
  entries. Reviewers still need to compare the routes and examples with the shipped skills.
- **Offline behavior.** `npm test` exercises shipped scripts, including their failure paths,
  with files and temporary Git repos. It checks that flows select the skills they call and that
  atomic skills declare inputs, outputs and final results without depending on a tracker.
  `npm run docs:check` combines the documentation checks with that full suite and verifies the
  published totals. No model or live tracker participates.

### What the optional model evaluations cover

List the [evaluation scenarios](./eval/scenarios.js) with `npm run eval -- --list`.
Listing needs no credentials. To try a subset, sign in to the Claude CLI and run
`npm run eval -- --skill triage-request,check-ready`. Runs can incur model costs.

Each scenario gives the model a skill and fixture inputs in a temporary workspace. Assertions
check results such as the selected route, a readiness verdict, a file written or a script
invoked. A pass applies to that scenario and model run. It cannot establish that every route
works. Before opening or refreshing a PR that changes an evaluated skill, run its scenarios
and report the model, results and any retries or access limits in the PR evidence.

### Release safeguards

The [changeset check](./.github/workflows/changeset-check.yml) checks for a changeset on skill
PRs. `npm run check-version` compares package versions, marketplace entries and install pins.
The [release workflow](./.github/workflows/release.yml) prepares a version PR and publishes
the tag and GitHub release after merge. Existing installations keep their pinned versions
until you [upgrade](./docs/setup.md#upgrades). These checks cannot predict compatibility
with every consumer's setup.

## Advanced usage

- [Install selected skills by hand](./docs/setup.md#manual-installation) or
  [troubleshoot setup](./docs/setup.md#troubleshooting).
- [Onboard a teammate](./docs/setup.md#onboarding) or [upgrade pinned skills](./docs/setup.md#upgrades).
- [Persist decisions and resume a run](./docs/orchestration.md#persistence-and-re-entry) or
  [follow a Warp build stage](./docs/orchestration.md#warp-build-stage).

## Contributing

Use Node.js 22 and APM 0.39.x. See the [agent handbook](./AGENTS.md) for layout, dependency
rules and release steps. After a skill change, run `apm install`, review the catalog and atomic
contracts against the source, and update the diagrams. Run `npm run readme:stamp` only after
that review.

```bash
npm run validate-skills
npm run docs:refresh
npm run docs:check
```

Review the generated diff. Use `npm run readme:check` for a fast check while editing. Include a
changeset for consumer changes and the [required evaluation evidence](#validation) for changes
to evaluated skills.

## License and credits

Katana is [MIT licensed](./LICENSE). Skills include adaptations of work by
[Matt Pocock](https://github.com/mattpocock/skills), [Warp](https://github.com/warpdotdev/warp-factory-examples)
and [Anthropic](https://github.com/anthropics). Each adapted skill links its source in `SKILL.md`
and includes the applicable license alongside it.
