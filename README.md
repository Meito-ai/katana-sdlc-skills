<p align="center"><img src="./docs/assets/banner.svg" width="440" alt="Pixel samurai wielding a katana"></p>

# Katana

[![CI](https://github.com/Meito-ai/katana-sdlc-skills/actions/workflows/apm-check.yml/badge.svg)](https://github.com/Meito-ai/katana-sdlc-skills/actions/workflows/apm-check.yml)
[![Latest release](https://img.shields.io/github/v/release/Meito-ai/katana-sdlc-skills)](https://github.com/Meito-ai/katana-sdlc-skills/releases/latest)

Katana is a set of composable agent skills that take a request from a one-line idea or bug report
to a specification, tested code and an open pull request (PR). The agent gathers evidence so
reviewers can check the result against the spec before merging.

[Quick start](#quick-start) · [Execution models](#two-execution-models) ·
[Walkthrough](#workflow-walkthrough) · [Skills](#skills-catalog) · [Validation](#validation) ·
[Advanced usage](#advanced-usage) · [Contributing](#contributing)

## How it works

The diagrams use three roles — Product Owner (PO), Product Designer (PD) and Engineer. One
person can fill several roles. For the spec, UX design and tech design gates, someone acting
on behalf of the named role can make the decision.

| Gate | Who decides | What they check |
| --- | --- | --- |
| Spec | PO or Engineer | Shape the requirements and validate the finished spec before publication. |
| UX design | PD | Supply the missing design and confirm how the interface should work. |
| Tech design | Engineer | Resolve open technical choices and approve the design before coding. |
| Implementation verification | Engineer, PO or PD | Compare the working change and PR evidence with the acceptance criteria before merge. |

![A PO or Engineer validates the spec. The PD and Engineer resolve any UX and technical design gaps. After automated checks, an Engineer, PO or PD verifies the result before merge.](./docs/diagrams/lifecycle.svg)

Start with `/intake` for a new request. For an existing spec, use **`/tech-design <id>`** to
settle technical choices in a separate session. Run `/implement-issue <id>` when ready to
build. A question can end with an answer. A change can end with a PR that lists the checks,
evidence gaps and unresolved findings.

[Open the full workflow map to zoom in on decisions, retries and stop conditions](./docs/diagrams/map.svg)

## Quick start

Use an existing Git repository. **Setting up several repos?** A
[factory repo](./docs/setup.md#factory-repos) shares agent instructions, skills and docs across a team.

### 1. Install the setup skill

Use an agent harness that loads skills, [APM](https://github.com/microsoft/apm#get-started)
(0.39.x recommended, 0.32.0 minimum for setup) and Node.js 20+ for skill scripts.
From the repository root, run the following commands.

```bash
apm --version
apm marketplace add Meito-ai/katana-sdlc-skills --name katana
apm install setup-katana-skills@katana
```

APM records the release tag in `apm.yml`. If APM can't detect your harness, add its target
to the install command, for example `--target codex` or `--target claude`. See
`apm install --help` for other targets.

### 2. Tell setup which skills to install

Open the repo in your agent harness and invoke `setup-katana-skills`. The examples use
slash commands such as `/setup-katana-skills`. Use your harness's skill invocation syntax.

When the agent lists available skills, reply **“Install `intake` and its dependencies.”**
The `intake` skill routes a request to the right flow. Setup adds the flows for features, bugs,
technical design, epic slicing and implementation, plus the atomic skills they call. It also
adds `issue-tracker`, the adapter those flows use to read and write issues.
If setup offers to convert your clone to worktrees, you can decline for this walkthrough.

### 3. Configure the tracker and review the plan

Continue in the same setup conversation. Setup skips questions the repo already answers.

- **Where does the team track work?** Katana has [built-in adapters](./docs/setup.md#tracker-access)
  for Linear, GitHub Issues, Jira Cloud and GitLab. For a [custom tracker or work ledger](./docs/setup.md#custom-trackers),
  choose **Other** and connect its MCP server, its HTTP API documentation or both. Setup discovers
  what the tracker supports and generates an adapter for you to review.
- **Which board columns should tickets move to?** Setup suggests [state mappings](./docs/setup.md#board-moves)
  from your workflow. Keep issues in **Backlog** or **In Design** until the spec and any
  required UX design are settled. An issue can enter **Todo** or **Ready** with technical
  design still open. Check how overlapping labels affect moves before confirming.
- **Where are the project docs?** Confirm the proposed knowledge base, such as `docs/`, if present.
- **Where should new issues go?** Choose the team, project or repository that owns the backlog.
  Use a test backlog if you're exploring.
- **How should Katana verify changes?** Confirm the commands for typechecking, running one
  test file and running the full suite. Review the proposed file changes before approving.

Setup updates `apm.yml`, `apm.lock.yaml` and the agent instructions in `AGENTS.md`.
[Other changes](./docs/setup.md#what-setup-can-change) depend on your harness and selections.
Setup commits nothing. Review `git status --short` and commit the shared files, including both
APM files. Teammates can then clone the repo and run `apm install` without registering the
marketplace.

### 4. Try a request

In a fresh agent session, try the following in a project with order history.

```text
/intake Customers should be able to export their order history as CSV
```

If the feature is new, expect `Route: feature` and a conversation about scope. The PO or
Engineer can edit the draft before approving it. For a change that fits one session, publishing
gives you an issue link and acceptance criteria. Run `/implement-issue <id>` when you're ready
to authorize the build, push and PR.

**Intake can act on the tracker.** It can comment on an existing item, close a duplicate report,
publish a confirmed bug through the bug flow or start implementation of a ready issue.

## Two execution models

![A local flow asks a PO or Engineer to validate the draft spec. An orchestrator calls the same draft-spec skill and routes the result for approval.](./docs/diagrams/models.svg)

**Interactive flows** run in your agent session. The flow gathers context, calls individual skills,
uses the tracker adapter and asks for decisions in the session. For example, `build-up-spec`
brings the completed draft to the PO or Engineer for validation.

**Atomic skills** run unattended with explicit inputs. Your orchestrator reads the result, stores
artifacts, updates the tracker and decides when to retry or bring in a person. Start with the
[calling convention](./docs/orchestration.md#binding-inputs-and-outputs) and
[skill contracts](./docs/atomic-skills.md).

## Workflow walkthrough

### How intake routes a request

The top of the [full workflow map](./docs/diagrams/map.svg) starts with `intake`. It searches
the tracker, surveys the code and tests, then checks readiness. **The request determines which
flow runs next.** The diagram shows the three routes that prepare work for implementation.

![Intake sends a new feature to build-up-spec, a reported failure to bug-intake, or an epic that needs smaller issues to slice-spec. A PO or Engineer validates the feature spec or proposed slices.](./docs/diagrams/intake.svg)

- **Feature → `build-up-spec`.** The CSV export doesn't exist yet, so the agent asks what
  customers need and drafts a specification.
- **Bug → `bug-intake`.** The export exists but drops orders, so the agent tries to reproduce
  the failure before drafting a fix.
- **Large epic → `slice-spec`.** The export is already specified but needs several sessions,
  so the agent proposes smaller issues and their dependencies. You don't have to ask for slicing.
  For a new spec, the PO or Engineer settles issue versus epic in `build-up-spec`'s level question.
  For an existing epic or issue, `check-ready` reports `slice first`, naming what makes it too big,
  when one session can't finish it.
  To slice an epic directly, run `/slice-spec <id>`.

Each flow reuses intake's notes and carries provisional decisions forward for review. A direct
call without notes gathers its own context. A ready issue goes straight to `implement-issue`.

A question can end with an answer. If investigation shows a change is needed, intake routes
again with the findings. For a duplicate, intake comments on the original and closes a duplicate
tracker input. A match in code alone leaves the tracker untouched.

### Feature · Define the CSV export

Suppose the order page already has an export menu. Do customers need every order or only the
filtered rows? Which columns? How should the download handle an expired session? The PO or
Engineer works with the agent to define scope, success measures and rollout, then checks that
the change fits one session. The issue preview might pair these criteria with endpoint tests.

> **AC1.** When a signed-in customer requests a CSV, the export shall include only their orders
> matching the active filters.
>
> **AC2.** If the session has expired, the endpoint shall return HTTP 401.

Once the requirements are agreed, `build-up-spec` calls `triage-tech-design` to check
whether the change holds an **architecturally significant** decision, one worth an architecture
decision record (ADR). Examples include a new pattern or module boundary, several defensible
alternatives and a commitment that is hard to reverse. The repo's ADR conventions replace this
rubric when they define significance. Only a significant decision goes to an Engineer.

An export endpoint shaped like its neighbours is **routine**, and so is a regression test
at an existing seam. The agent drafts the interfaces and test seams itself. At spec review it
marks each one as agent-chosen and names the prior art it follows.

If the export needs a significant decision, such as how clients collect a background export,
Katana explains it and asks once unless the team has already decided when to handle it.

> Do you want to settle the technical design now or leave it for an Engineer later?

Choose **now** to run `draft-design` first, settle its open choices and any open durable-artifact
lifecycle rows in one numbered grilling round, and have an Engineer approve the proposal. Choose
**later** to finish the spec without engineering questions. Katana asks about UX separately.

At the **spec gate**, the PO or Engineer checks the draft against those decisions, reviews the
labels, target and priority score, then chooses **edit** or **publish**. If the tracker is
unreachable, the agent returns text to paste.

### Bug · Reproduce a missing order

Try `/bug-intake The CSV drops orders when the shipping address contains a comma`.
A confirmed reproduction with a clear expected result and no open questions can go straight
to a published `ready-for-agent` issue with severity, regression criteria and the next command,
`/implement-issue <id>`.
When a required service, account, credential or data set is unreachable, `reproduce-bug`
reports `not run` without asking the reporter about the outage, and `bug-intake` offers
**retry later** or a **go-ahead**. A failed reproduction or missing evidence prompts one
numbered inquiry that also offers the go-ahead. A named person can give the go-ahead (live or
in a reply on resume) to publish `ready-for-agent` with current behavior marked
`Unconfirmed (go-ahead: <who>, <date>):` — as long as expected behavior is settled and no
placeholder remains. During `/implement-issue <id>`, `build-issue` commits a failing
regression test at the issue's seam as the reproduction before changing production code. If
that test passes before any fix, the implementer decides how to go on by the nearest settled rule,
and the PR lists that decision.
If gaps remain, a go-ahead is provisional or from an agent, or the run is unattended, the flow
records triage notes and `needs-info`: reply (or reply `"go ahead"`) and rerun
`/bug-intake <id>`, or rerun it once the unreachable system is back. If a PO or Engineer
confirms that the behavior was intended, the flow records the reason and closes an existing
tracker item as `wontfix`. For a free-text report, it stops and explains why.

### Large epic · Split the export into issues

Adding background exports and email delivery might take several sessions. In that case,
`build-up-spec` can publish an epic with a product requirements document (PRD) after approval.
For a deferred epic, settle the design with `/tech-design <id>`, then run `/slice-spec <id>`.
After publishing an epic whose design is routine or approved, `build-up-spec` asks once whether to
slice it now or stop and run `/slice-spec <id>` later.
At the spec gate for `slice-spec`, a PO or Engineer checks the proposed
tickets, blockers, testing interfaces and requirement coverage. Approval publishes the tickets
and identifies which can start. A missing UX design still allows slicing. Only affected tickets
inherit `needs-ui-design`.

### Settle a design independently

Run `/tech-design <id>` on an existing issue or epic. The flow can stop without drafting.
If `triage-tech-design` finds nothing significant, an Engineer adds little. The flow names the
reason: an existing pattern covers it, an accepted ADR decides it, or the choice is local and
reversible. It then asks **draft anyway / stop** and stops by default. If `needs-tech-design`
is the only reason, it asks **draft anyway / clear the label** instead. Otherwise it runs `draft-design`,
which checks each cross-module integration under a Balanced Coupling lens (`## Coupling`), checks
every added or changed durable artifact against a nine-row lifecycle table (`## Artifact lifecycle`),
and, when a significant decision has multiple defensible options, drafts alternatives in parallel so
the Engineer can compare them at the gate and record rejected options in proposed ADRs. For an optional standalone
coupling review an Engineer can run themselves outside Katana, see
[vladikk/modularity](https://github.com/vladikk/modularity) (separate project under CC BY-NC-SA — check its non-commercial terms before use).
For the CSV export, an Engineer
can agree on the download endpoint, authorization checks and tests while the PD works
on the export control. The agent previews the changes, including `## Coupling`, `## Artifact lifecycle`
and proposed architecture decision records (ADRs). Approval saves the design in the issue or PRD and clears
`needs-tech-design`. It leaves `needs-ui-design` in place and stops without rescoring,
slicing or writing code.

### From issue to reviewed PR

This is a closer look at the `implement-issue` lane of the [full workflow map](./docs/diagrams/map.svg).
An Engineer can [settle technical design](./docs/setup.md#when-to-settle-technical-design)
in the original spec, refine it separately with `/tech-design <id>`, or resolve it during
`/implement-issue <id>` before coding.

![The PD supplies missing UX design. An Engineer approves any new technical design. The implementer hands passing checks and a clean commit to an independent verifier. Up to three fix cycles, each decided first and paused for an Engineer when it needs new scope, precede opening the PR, ready for review, or a draft when required evidence has gaps. An Engineer, PO or PD verifies the change against the spec.](./docs/diagrams/implementation.svg)

1. **Check readiness and UX design.** An open blocker stops the build unless an Engineer
   approves stacking on the blocker's branch. If the issue carries `needs-ui-design`, the PD attaches
   the design under `Sources` and removes the label. Run `/implement-issue <id>` again once
   the issue is ready. Missing criteria or unconfirmed behavior go back to specification or bug intake.
2. **Check tech design.** After branch setup, `triage-tech-design` checks whether any open
   decision is significant. If none is, the agent goes straight to the build. During the build,
   `build-issue` decides any new routine test seam and lists it in the PR. If `needs-tech-design`
   is the only reason, the Engineer chooses to draft anyway or clear the label. Otherwise the
   flow runs `draft-design` immediately and skips the timing question. The Engineer
   resolves open choices and approves the technical design. The agent records it in the issue
   before coding. In a bare clone, continue in the worktree the agent reports at branch setup.
3. **Build and hand off.** The implementer records applicable ADRs, writes tests at the agreed
   seams, implements the change and updates affected docs. It hands over a clean commit and the
   results of required scripted checks, including mutation testing when configured. With an E2E
   command configured, it also hands over eval results for the scenarios the change adds or edits and
   those of changed skills.
4. **Verify independently.** A fresh-context verifier reuses clean results for that commit, exercises
   applicable end-to-end scenarios (holding the change to the base verification map unless an approved
   source authorizes a change, and saving readable artifacts outside the checkout), reviews the spec,
   standards, correctness and security, and records coverage and gaps for each axis. Reviewers look
   for every instance of a confirmed cause in the reviewed change, and the implementer fixes and
   tests related findings together in each owning repo. Routine choices follow the nearest settled
   rule and appear in the PR. Before each fix cycle the agent records whether it continues, citing the
   reports and every open blocker, or pauses with one question for an Engineer when the fix needs a
   new capability, a scope change or has no credible plan; it resumes only after the answer. An
   unsupported finding goes back to review once instead of starting a cycle. A blocker that recurs
   after two cycles requires a recorded design reassessment before cycle three. The flow resumes from saved progress and stops before publication
   if a blocker remains after three cycles.
5. **Open the PR.** The PR carries evidence for the final commit and opens ready for review. It
   names any required scenarios or contracts that could not be checked, and opens as a draft whenever
   a required evidence gap remains. On GitHub, `visual-pr` adds a visual summary stamped with the
   pushed commit; setup installs it there, and a missing one stops the flow before any push. An
   Engineer, PO or PD compares the result with the spec before merge.
6. **Watch the published PR.** The agent shows each URL as soon as it exists and hands the PR, or
   the whole linked set, to `repair-pr` in the same session. For up to 30 minutes from the first
   publication it watches CI, automated reviews and mergeability. A failing check or bot finding the
   change caused, a conflict or a required base update gets up to three repair cycles: the base is
   merged into the branch only when the result follows mechanically from both sides, and each repair
   is verified and reviewed independently before it is pushed to the same PR. It reports success only from an
   assessment taken after every remaining PR has stayed clean for two minutes. A merge or closure retires that PR at once. A push by
   someone else pauses that PR and the PRs verified with it. Each PR keeps its review status. You can
   leave the session: the handoff lists each PR's outcome, evidence and, for anything unfinished, the
   blocker, the remedy and the exact `/repair-pr <URL>` command to continue. Running that command
   later starts a fresh 30-minute run, and a second invocation during a run joins it without a
   second writer. After someone else's push it takes up their head with their commits intact, sets
   its own unpushed repair aside instead of replaying it, and verifies the new head before it claims
   success. A push whose outcome was lost is checked on the host first, never repeated.

After merge, an Engineer can run `branch-shutdown` from the default branch to check that the
work survived and retire the named branch and its worktree.

### One work item across repos

When Katana lives in a home repo that links several code repos, `/implement-issue <id>` runs from
the home and treats the item as one change, whichever repos it touches. A checkout feature, for
example, may change the frontend and the API and call an unchanged payments service.

![From the home repo, the agent determines the item's scope. Each target is built and runs its own checks in its own worktree. A fresh verifier runs the combined product at the tested revisions and reviews each repo and the whole change. Any blocker sends a fix to its owning repo, for up to three cycles. Then one linked PR opens per changed repo, plus a home repo PR only when the map changed: all ready for review, or all drafts when required evidence has gaps.](./docs/diagrams/work-item.svg)

1. **Determine the scope.** `resolve-workspace` finds each repo's role, checkout and commands. A
   missing target stops the build; a missing dependency leaves an evidence gap.
2. **Build and check each target.** Every changed repo gets its own branch and worktree, its own
   standards and its own lint, type, build and test commands. The home repo's commands never run for
   a target. Independent targets build at once.
3. **Verify and review together.** A fresh verifier starts the combined product from the exact
   revisions handed off. A failed journey blocks the item even when every repo passed its own checks.
   Review applies each repo's conventions to its own diff, then checks the combined change and every
   shared contract. Each finding names the repo and revision it belongs to.
4. **Fix in the owning repo.** Failed checks, failed journeys and blocking findings go back to the
   repos that own them. All repos share one budget of three fix cycles, kept across sessions.
5. **Open linked PRs.** Each changed repo gets a PR that links its siblings and lists the tested
   revisions and the combined outcome. The home repo gets a PR only when its verification map
   changed. Every PR opens ready for review, or every PR opens as a draft when required evidence has
   gaps. With several PRs, each references the item without closing it; a single PR closes it as
   before. Any remaining blocker withholds every PR.

See [orchestration](./docs/orchestration.md#reviewing-and-publishing-across-repos) to run the same
steps from your own runner.

## Skills catalog

Pick a **flow** for a conversation or an **atomic** skill for one step. Each name opens the
shipped source. Follow **Atomic** for that skill’s inputs, results, dependencies and credits.

<!-- catalog:start -->

### Set up a workspace

- **[`setup-katana-skills`](./src/skills/setup-katana-skills)** <!-- stamp: 1eb27868a408 --> Setup · Installs your picks and records the checks and conventions you approve. In a factory repo it lists the linked repos with their layout and checkout.
  Uses `issue-tracker` for tracker setup and `bare-clone-workflow` if you choose a bare clone. Brings `repair-pr` with `implement-issue`. On GitHub, brings `visual-pr` with `implement-issue`, `repair-pr` or `open-pr`. Interview adapted from `mattpocock/skills` (MIT).
- **[`setup-factory-repo`](./src/skills/setup-factory-repo)** <!-- stamp: c2f61493ae1a --> Setup · Moves shared instructions and skills into a team repo with local commits after approval. Recognises an existing factory repo by its managed block, whatever its folder is called. Interview adapted from `mattpocock/skills` (MIT).
- **[`clone-code-repos`](./src/skills/clone-code-repos)** <!-- stamp: d71464e947ec --> Setup · Reads the factory’s pointers and clones missing repos beside it. Interview adapted from `mattpocock/skills` (MIT).
- **[`issue-tracker`](./src/skills/sdlc/adapters/issue-tracker)** <!-- stamp: 3f550ea84233 --> Adapter · Translates flow operations into reads and writes for Linear, GitHub, Jira, GitLab or a custom tracker.

### Route and investigate

- **[`intake`](./src/skills/sdlc/flows/intake)** <!-- stamp: e9e67eccdf4c --> Flow · Answers a question, records a duplicate or hands a change to the right flow.
  Needs `survey-area`, `check-ready`, `triage-request` and `issue-tracker`, `resolve-workspace` in a factory repo, then `build-up-spec`, `bug-intake`, `slice-spec` or `implement-issue` for that route. Adapted from `warpdotdev/warp-factory-examples` (MIT).
- **[`resolve-workspace`](./src/skills/sdlc/atomic/resolve-workspace)** <!-- stamp: a9f8db6f8157 --> [Atomic](./docs/atomic-skills.md#resolve-workspace) · Maps the repos a work item spans from a factory repo or a single repo: each repo's role with evidence, local checkout, availability, instructions, standards, ADRs and commands.
- **[`survey-area`](./src/skills/sdlc/atomic/survey-area)** <!-- stamp: ef00978b9d5c --> [Atomic](./docs/atomic-skills.md#survey-area) · Finds relevant code, tests, past decisions and mapped verification features, across linked repos when given a workspace, and returns reusable notes with each repo's role and, when the item cites a model, what that reference does at its primary source.
- **[`triage-request`](./src/skills/sdlc/atomic/triage-request)** <!-- stamp: edaafdbedd45 --> [Atomic](./docs/atomic-skills.md#triage-request) · Compares the request with code and possible duplicates and returns a route with evidence.
- **[`bug-intake`](./src/skills/sdlc/flows/bug-intake)** <!-- stamp: f984c3183bb8 --> Flow · Publishes a reproduced or go-ahead bug issue, or collects missing facts in one inquiry.
  Needs `survey-area`, `reproduce-bug`, `draft-spec`, `draft-design`, `wsjf`, `check-ready` and `issue-tracker`, and `resolve-workspace` in a factory repo. Can hand ideas to `build-up-spec`. Adapted from `mattpocock/skills` (MIT), with the shared interview guide.
- **[`reproduce-bug`](./src/skills/sdlc/atomic/reproduce-bug)** <!-- stamp: f497845c5ad8 --> [Atomic](./docs/atomic-skills.md#reproduce-bug) · Runs the reported steps in the repo where they start, through the mapped journey when a verification pack is passed, and returns evidence, an unreachable-environment or exact-blocker report, or gaps for the reporter.

### Specify and prioritize

- **[`build-up-spec`](./src/skills/sdlc/flows/build-up-spec)** <!-- stamp: ee6b95d2ebef --> Flow · Turns an idea into an approved issue or an epic with a product requirements document (PRD).
  Needs `survey-area`, `triage-tech-design`, `draft-spec`, `draft-design`, `outcome-framing`, `wsjf`, `slice-spec` and `issue-tracker`, and `resolve-workspace` in a factory repo. Offers `tech-design` for deferred work. Can hand bugs to `bug-intake`. Installs `grilling` from `mattpocock/skills` at `^1.3.2`. Adapted from `triage` and `grilling` in `mattpocock/skills` (MIT).
- **[`draft-spec`](./src/skills/sdlc/atomic/draft-spec)** <!-- stamp: 1cbd910a3061 --> [Atomic](./docs/atomic-skills.md#draft-spec) · Writes an issue or epic from decisions, keeps its repository scope, flags missing facts and proposes labels.
- **[`tech-design`](./src/skills/sdlc/flows/tech-design)** <!-- stamp: cf78b0dd6b24 --> Flow · Previews and saves an Engineer-approved technical design for an existing issue or epic, then stops. Each draft shown is a numbered revision; design and publication are approved separately.
  Needs `survey-area`, `triage-tech-design`, `draft-design` and `issue-tracker`, and `resolve-workspace` in a factory repo. Interview adapted from `mattpocock/skills` (MIT).
- **[`triage-tech-design`](./src/skills/sdlc/atomic/triage-tech-design)** <!-- stamp: 99fcb404aff5 --> [Atomic](./docs/atomic-skills.md#triage-tech-design) · Judges whether a change's open technical choices — including unsettled ordering, retry, interruption and concurrency interactions — are architecturally significant or routine, honoring repository rules while still naming affected operations and interaction risk. Returns the verdict, evidence, each significant decision with its rubric line and each routine choice with its reason.
- **[`draft-design`](./src/skills/sdlc/atomic/draft-design)** <!-- stamp: afdfda2e0875 --> [Atomic](./docs/atomic-skills.md#draft-design) · Drafts interfaces (qualified by repo across linked repos), coupling assessments, durable-artifact lifecycle tables, parallel design alternatives weighed against every caller, test boundaries, rollout and proposed ADRs for review.
- **[`outcome-framing`](./src/skills/sdlc/atomic/outcome-framing)** <!-- stamp: d600d2f94337 --> [Atomic](./docs/atomic-skills.md#outcome-framing) · Rewrites an epic around a beneficiary and a measurable outcome.
- **[`wsjf`](./src/skills/sdlc/atomic/wsjf)** <!-- stamp: babd31321f18 --> [Atomic](./docs/atomic-skills.md#wsjf) · Ranks comparable issues or epics by cost of delay divided by size.
- **[`slice-spec`](./src/skills/sdlc/flows/slice-spec)** <!-- stamp: 7fadf3510f98 --> Flow · Recommends a ticket count and granularity (`fine`, `balanced`, `coarse`) with an optional max-new cap before drafting, publishes child issues in dependency and WSJF execution order with `n/N ·` batch prefixes and column placement (or numbering fallback), reconciles existing children on partial reruns, and refreshes one `## Execution plan` Mermaid dependency diagram in the epic body.
  Needs `survey-area`, `draft-slices`, `draft-spec`, `draft-design`, `wsjf` and `issue-tracker`, and `resolve-workspace` in a factory repo. Suggests `tech-design` for deferred epics. Adapted from `mattpocock/skills` (MIT).
- **[`draft-slices`](./src/skills/sdlc/atomic/draft-slices)** <!-- stamp: c59a8595d023 --> [Atomic](./docs/atomic-skills.md#draft-slices) · Maps requirements and repos to proposed one-session issues under session-only granularity (`fine`, `balanced`, `coarse`) and an optional max-new cap, splitting independent lifecycles while keeping interacting operations together, flagging 11+ estimated acceptance criteria with advisory keep-or-split recommendations, keeping existing children unchanged and highlighting coverage or cap gaps.

### Build and verify

- **[`implement-issue`](./src/skills/sdlc/flows/implement-issue)** <!-- stamp: ca232740583e --> Flow · Revises an issue's repository scope at pickup, builds a clean commit, dispatches independent verification and opens a PR ready for review (a draft on evidence gaps) after at most three fix cycles. From a factory repo, it builds and checks each target repo in its own worktree, updates the product map in a map-only home branch when a feature changed, verifies the combined product at every handed-off revision, reviews each repo and the whole change, routes fixes to their owning repos within one shared budget of three cycles, and opens one linked PR per changed repo, plus a home PR only when the map changed, all under one ready-or-draft decision. It then hands every published URL, or the URLs known when publication stopped partway, to `repair-pr` for one bounded monitoring run.
  Needs `check-ready`, `triage-tech-design`, `draft-design`, `build-issue`, `check-change`, `verify-behavior`, `review-change`, `address-findings`, `open-pr`, `repair-pr` and `issue-tracker`, `resolve-workspace` in a factory repo and `visual-pr` on GitHub. Can use `bare-clone-workflow`. Adapted from `implement` and `grilling` in `mattpocock/skills` (MIT).
- **[`create-verification-map`](./src/skills/sdlc/flows/create-verification-map)** <!-- stamp: db50907f5c31 --> Flow · Drafts a repo's first verification pack from its code on a candidate revision, proves it live, and records it with its `Verification:` line only after you approve the diff, evidence and gaps. Run from a factory repo, it drafts one product map across the child repos, proves it at their pinned revisions and records it in the factory repo, changing no child.
  Needs `verify-behavior`, whose feature runs prove every case, and `resolve-workspace` in a factory repo. Adapted from `create-verification-skill` in `cursor/plugins` (MIT).
- **[`check-ready`](./src/skills/sdlc/atomic/check-ready)** <!-- stamp: 52a28a9dd273 --> [Atomic](./docs/atomic-skills.md#check-ready) · Identifies what can be built now or names the first blocker.
- **[`build-issue`](./src/skills/sdlc/atomic/build-issue)** <!-- stamp: 97be35928719 --> [Atomic](./docs/atomic-skills.md#build-issue) · Tests the criteria, decides routine seams the issue doesn't list, records significant choices and optional focused formal models with executable sequence tests, commits the implementation and any verification pack updates, and reports the checks, in any repo's worktree. When operations depend on earlier ones, it records each rule they must keep, with its source and sequence test. A map-only run updates a factory repo's product map once against several repos' code diffs.
- **[`check-change`](./src/skills/sdlc/atomic/check-change)** <!-- stamp: a566d5569df0 --> [Atomic](./docs/atomic-skills.md#check-change) · The implementer's step: runs the required checks, configured mutation testing and changed eval scenarios on one commit, reusing current results and failures, and reports what a clean handoff needs.
- **[`verify-behavior`](./src/skills/sdlc/atomic/verify-behavior)** <!-- stamp: 837d4f31c86f --> [Atomic](./docs/atomic-skills.md#verify-behavior) · The independent verifier's step: observes criteria, affected map journeys or selected map features in the running product at pinned revisions (a product map's at each code repo's), reusing the build's current scripted results and holding a change to the base map's expectations unless an approved source authorizes it. Its handoff script joins several repos' check reports and the product map's revisions, rejects any that prove no clean passing build, and resolves the handoff on another worker, where an integrated run verifies the combined product at exactly those revisions.
- **[`verify-change`](./src/skills/sdlc/atomic/verify-change)** <!-- stamp: 82359dd076dd --> [Atomic](./docs/atomic-skills.md#verify-change) · Keeps the single-call combined, end-to-end and feature-run modes for existing callers, running each through `check-change` or `verify-behavior`.
  Needs `check-change` and `verify-behavior`.
- **[`maintain-verification-map`](./src/skills/sdlc/atomic/maintain-verification-map)** <!-- stamp: ca892adbccf6 --> [Atomic](./docs/atomic-skills.md#maintain-verification-map) · Audits a verification pack, in this repo or a factory repo's product map at pinned child revisions, against the source and the running product on demand or on a schedule, reports drift, unmapped journeys and suspected regressions, and commits only proven pack repairs.

### Review and publish

- **[`review-change`](./src/skills/sdlc/atomic/review-change)** <!-- stamp: 66cc0126498d --> [Atomic](./docs/atomic-skills.md#review-change) · Reports what each review axis examined and where coverage is missing. Searches the reviewed diffs for related defects and records each independently confirmed occurrence in the ledger. Compares a build's state rules with the code to find omitted sequences and tests that reject valid behaviour.
- **[`address-findings`](./src/skills/sdlc/atomic/address-findings)** <!-- stamp: 47bb6acf062c --> [Atomic](./docs/atomic-skills.md#address-findings) · Runs each applicable supplied check command in full on uncommitted fixes before committing related fixes together in each owning repo, retries failed corrections within a 3-attempt per-class budget across retries and replacement IDs without blocking unrelated passing groups, reuses committed progress on retry, records significant-choice and optional focused formal-model trailers in fix commits, and writes a fix, answer or escalation for each open finding. A fix to a rule that spans operations must pass the rule's sequence test, failing before and passing after, so a fix that breaks another path fails before re-review.
- **[`open-pr`](./src/skills/sdlc/atomic/open-pr)** <!-- stamp: 7f552313d06d --> [Atomic](./docs/atomic-skills.md#open-pr) · Opens or updates a pull or merge request from any repo's worktree, linking a work item's sibling PRs, rendering verified `## Significant decisions` (including focused formal models) when relevant without duplicating on refresh, or writes just the description. A refresh keeps the PR's review status and writes only after confirming the PR, its open state, the expected head and the time left.
- **[`visual-pr`](./src/skills/sdlc/atomic/visual-pr)** <!-- stamp: c571667f5025 --> [Atomic](./docs/atomic-skills.md#visual-pr) · Adds a visual summary stamped with the branch head to a GitHub PR or a local file, from any repo's worktree.
- **[`repair-pr`](./src/skills/sdlc/flows/repair-pr)** <!-- stamp: 42cee0ec11d6 --> Flow · Monitors a PR or merge request and its linked PRs for one bounded run. `implement-issue` starts it right after publication, and you can start it with `/repair-pr <URL>`, a PR number or the current branch. A run lasts 30 minutes and allows three repair cycles, which observation never uses. It reports success only from an assessment taken after two quiet minutes. It retires merged and closed PRs, pauses on someone else's push, and resumes or joins an interrupted run with a single writer. On request it takes up a head someone else pushed, keeping their commits and setting its own saved repair aside, and verifies that head independently before claiming success. It checks an interrupted or uncertain push against the host before any other write, so a push that landed is never repeated. It reconstructs the change's scope when Katana did not open the PR. It repairs failing checks and bot findings the change caused, and conflicts or required base updates it can resolve mechanically, verifying and reviewing each repair before a guarded push to the same PR. It never force-pushes, rebases or changes a review status, and hands back each PR's outcome, attempts, evidence and the exact command to continue.
  Needs `assess-pr`, `build-issue`, `check-change`, `verify-behavior`, `review-change`, `open-pr` and `issue-tracker`, `resolve-workspace` in a factory repo and `visual-pr` on GitHub.
- **[`assess-pr`](./src/skills/sdlc/atomic/assess-pr)** <!-- stamp: c30c7d1f92b3 --> [Atomic](./docs/atomic-skills.md#assess-pr) · Judges one PR snapshot at an expected revision as stopped, incomplete, repair, pending or clean, with reasons, actionable findings and deferred feedback, without waiting, editing or publishing.

### Manage local branches

- **[`bare-clone-workflow`](./src/skills/sdlc/utilities/bare-clone-workflow)** <!-- stamp: a269ee4f50d1 --> Utility · Creates or converts a clone and adds a separate worktree for each branch.
- **[`branch-shutdown`](./src/skills/sdlc/utilities/branch-shutdown)** <!-- stamp: 3532c5c0d06f --> Utility · Checks that the work survived on the default branch before asking to remove the branch and worktree.

### Scaffold infrastructure

- **[`paas-pulumi-infra-setup`](./src/skills/paas/paas-pulumi-infra-setup)** <!-- stamp: fcb68b4cdeec --> Infrastructure · Scaffolds a Pulumi TypeScript program, tests and runbook in a Node.js repo. You deploy it.
  Installs `pulumi-overview`, `pulumi-best-practices` and `pulumi-component` from `pulumi/agent-skills` at `^2.0.0`.

<!-- catalog:end -->

## Validation

<!-- stats:start -->

**36** published skills, including **21** atomic skills, **8** flows and **1** adapter.

**Evaluation inventory** · **134** mandatory scenarios (**115** across **21** atomic skills + **1** across **1** adapter + **18** workflow journeys; **1** separate diagnostic). Listing or planning scenarios runs no model.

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
  `npm run docs:check` combines the documentation checks with that full suite, reports the offline
  test result and verifies the published skill and evaluation inventory (adding or removing an
  offline test requires no README edit). No model or live tracker participates.

### Model evaluations

Behavioral evaluations live in the dependency-free Node.js harness under [`eval/`](./eval/cli.js) and stay
strictly outside `npm test` and CI (which remain deterministic, offline and free of model calls). Nightly
model runs stay off.

#### Local commands

```bash
# Inspect inventory or generate a model-free execution plan (zero model calls)
npm run eval -- --list
npm run eval -- --changed-since origin/main --plan

# Run required pre-PR evaluations for changed skills and shared dependencies
npm run eval -- --changed-since origin/main

# Run the 5-category calibration pilot on both models ($5 ceiling)
npm run eval -- --pilot

# Run a fresh comprehensive audit across all 19 atomic skills and 4 journeys ($15 ceiling)
npm run eval -- --comprehensive
```

#### Required PR checks and selection

Before opening or refreshing a PR, run `npm run eval -- --changed-since origin/main` (or
`--changed-since <last-evaluated-sha>`). Each scenario declares its suite (`mandatory` or `diagnostic`),
risk level and explicit file dependencies (skill instructions, scripts, shared references, upstream
dependencies, fixtures, setup and graders):

- **Skipped automatically:** version-only `package.json` / `apm.yml` bumps, unrelated docs, changelogs
  and generated assets trigger zero model calls. Dependency resolution or behavior edits still trigger
  evaluation.
- **Shared dependencies:** editing a shared file (such as `draft-spec/ears.md`, `draft-design`, or
  `test/helpers/verification-fixture.js`) selects every dependent scenario automatically.
- **Grader and harness changes:** grader edits require offline grader tests plus affected scenarios;
  shared harness edits run a representative smoke suite; execution-semantics edits (`eval/runner.js`,
  `eval/workspace.js`) trigger broader validation.
- **Releases and comprehensive runs:** ordinary version-only releases inherit valid PR evidence.
  Reserve `--comprehensive` for model upgrades, significant harness or architecture changes and explicit
  audits.

#### Model selection, trials and costs

Evaluations use local CLI subscriptions first with pinned, non-flagship models — Claude Code pinned to
`claude-sonnet-5-5` by default and Codex CLI pinned to `gpt-6.1-terra` for critical and compatibility
checks — recording resolved model and CLI versions on every trial. Flagship models and automatic model
upgrades are rejected.

| Scenario risk | Fresh trials when required | Examples |
| --- | --- | --- |
| Standard | `claude-sonnet-5-5` × 1 | Formatting, routine classification |
| High | `claude-sonnet-5-5` × 3 | Readiness gates, architectural decisions, journeys |
| Critical | `claude-sonnet-5-5` × 3 and `gpt-6.1-terra` × 1 | Publishing, mutations, false verification |

Mandatory regression scenarios stay separate from targeted diagnostics (`--suite diagnostic`, up to 5
fresh attempts per variant, including selective instruction-removal checks). Comprehensive runs meet
the risk-based counts above with at least one trial on both models for every mandatory case.

| Scope | Target (API-equiv.) | Ceiling (API-equiv.) |
| --- | --- | --- |
| Routine PR | $0.25 | $1.00 |
| Significant change | $1.00 | $2.50 |
| Calibration pilot | $2.50 | $5.00 |
| Comprehensive evaluation | $8.00 | $15.00 |
| Monthly total | $15.00 | $25.00 |

Budgets track API-equivalent estimates separately from direct API charges and include retries and
diagnostics. `--plan` / `--dry-run` checks both scope and monthly ceilings before running with zero
model calls, and the runner enforces ceilings as trials execute. If required work cannot fit, the run
stops with `incomplete` and lists every outstanding case instead of silently dropping trials. Unknown
costs stay `null` (never counted as `$0`) and flag the budget as unverifiable.

#### Isolation, evidence reuse and failure handling

- **Isolation:** every trial starts in a fresh session with a fresh temporary Git repo, isolated
  `HOME`/`TMPDIR`/`XDG_*` and Git config, stripped personal tokens/config, hidden graders and simulated
  external writes (`gh`/`glab` shims and local bare Git remotes). Graders are 100% deterministic with no
  LLM judges and carry offline negative tests rejecting plausible wrong outcomes (including nonexistent
  evidence files, stale commits, contradictory routes and out-of-options recommendations).
- **Evidence reuse:** complete passing evidence can be reused across commits or branches only when a
  SHA-256 content fingerprint matches every dependency, harness file, isolation setting, risk policy,
  model, CLI version and runner configuration, recording original commit, timestamp and trial results.
  Any unknown or changed input invalidates reuse. Reliability experiments (`--fresh`), diagnostics,
  pilots and initial comprehensive audits always run fresh trials.
- **Failures, retries and usage limits:** contract violations block without retry. Timeouts or transient
  provider errors retry at most once within budget, preserving every attempt; persistent infrastructure
  failures report `inconclusive` separately from `pass` and `fail`. If a local subscription hits a
  usage/quota limit on one model, the runner short-circuits remaining trials for that model, records the
  skipped cases transparently without caching them, and treats the limit as non-blocking (available models
  continue and the run exits `0` when no failures or budget stops occurred; rerun when quota resets).
  Inconsistent multi-trial outcomes are flagged explicitly and a passing retry never erases a failure.
  Record evaluation evidence (revisions, models, scenario/trial counts, retries, estimated cost, findings
  and any quota-limited or outstanding cases) in the PR's `## Evidence` section.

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
  [follow a Warp build stage](./docs/orchestration.md#warp-build-and-verification-stages).
- [Schedule verification map maintenance](./docs/orchestration.md#scheduled-verification-map-maintenance)
  from CI, cron or a factory stage.

## Contributing

Use Node.js 22 and APM 0.39.x. See the [agent handbook](./AGENTS.md) for the core rules and
[docs/contributing](./docs/contributing/) for layout, dependency rules and release steps. After a
skill change, run `apm install`, review the catalog and atomic contracts against the source, and
update the diagrams. Run `npm run readme:stamp` only after that review.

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
