# katana-sdlc-skills

Skills to power up your repo with AI-driven SDLC.

Agent skills, distributed with [APM](https://github.com/microsoft/apm) so consuming repos get
**pinned, reproducible, reviewable** versions instead of copy-pasted markdown.

## Install

Each skill is installed on its own by its subpath, so you cherry-pick what you want. Most skills also
need **wiring** into your repo's `AGENTS.md` / `CLAUDE.md` before agents use them; `setup-katana-skills`
does both.

### Recommended: let setup pick, install and wire

Add the setup skill to your `apm.yml`, install, then run it:

```yaml
dependencies:
  apm:
    - git: Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills
      ref: v0.4.0        # or "^0.4.0" on apm >= 0.16.0
```

```bash
apm install
# then, in Claude Code:  /setup-katana-skills
```

It detects the katana skills you already have, offers the rest, installs your picks at the same `ref`,
and writes one `## Katana skills` block into `AGENTS.md`, and into `CLAUDE.md` unless it references
`AGENTS.md` — nothing else. Picking
`bare-clone-workflow` also converts your clone to the bare-clone layout (after asking). Nothing is
committed. Re-run it to add or remove skills.

### By hand

Reference each skill you want by its subpath:

```yaml
dependencies:
  apm:
    - git: Meito-ai/katana-sdlc-skills/src/skills/sdlc/flows/bare-clone-workflow
      ref: v0.4.0
    - git: Meito-ai/katana-sdlc-skills/src/skills/sdlc/flows/branch-shutdown
      ref: v0.4.0
```

```bash
apm install
```

Then run `/setup-katana-skills` to wire them, or write the wiring yourself.

Skills deploy to `.agents/skills/` and, if you target `claude`, `.claude/skills/`.

A bare repo-root reference (`- git: Meito-ai/katana-sdlc-skills`) installs **nothing** — pick the
skills you want explicitly.

### Requirements

- **apm >= 0.16.0** to use a semver `ref:` range; **0.32.x** recommended and what CI verifies.
- Commit your `apm.lock.yaml` and run `apm install --frozen` in CI, so a new upstream tag can never
  enter a build without a visible lockfile diff.

## Two ways to use katana

The skills under `src/skills/sdlc/` come in two kinds, and the folder says which: `flows/` and
`atomic/`. Which you use depends on who holds the gates: you, in your agent session, or an orchestrator
of your own.

### Flows, run locally

The skills under `flows/` take an item from an idea or a bug report to a merged PR and a retired branch,
on your machine. Each one chains atomic skills with gates and loops, and stops at a gate to ask you
wherever a decision is yours. With your repo's own process doc on top, they make a lightweight local
factory.

- **[`build-up-spec`](./src/skills/sdlc/flows/build-up-spec)** turns an idea, a raw backlog item or
  nothing at all into an epic (a card and its PRD) or an issue one agent session can finish. 👤 You
  answer its questions on the scope and approve one preview before it publishes.
- **[`bug-intake`](./src/skills/sdlc/flows/bug-intake)** turns a bug report into a reproduced issue,
  or labels it `needs-info` with triage notes for the reporter. 👤 You accept the fix and approve the
  publish.
- **[`slice-spec`](./src/skills/sdlc/flows/slice-spec)** breaks an epic into issues one agent session
  can finish. 👤 You approve the breakdown, then the publish.
- **[`implement-issue`](./src/skills/sdlc/flows/implement-issue)** takes one ready issue to an open PR:
  it settles the design, builds test-first, updates the docs, verifies the change and reviews it in up
  to three rounds of fixes. 👤 You approve a design that was not settled, and any choice a review finding
  needs.
- **[`issue-tracker`](./src/skills/sdlc/flows/issue-tracker)** is how every flow reads and writes your
  tracker: Linear, GitHub, Jira, GitLab or one of your own.

```mermaid
flowchart TD
  idea([Idea, backlog item or nothing]) --> spec[build-up-spec]
  report([Bug report]) --> bug[bug-intake]
  spec -->|epic| slice[slice-spec]
  spec -->|issue| tracker[(Tracker, through issue-tracker)]
  slice -->|issues| tracker
  bug -->|issue| tracker
  tracker -->|ready-for-agent| impl[implement-issue]
  impl -.->|bare-clone layout| worktree[bare-clone-workflow]:::local
  impl -->|PR| merge{👤 Review and merge}:::human
  merge --> shutdown[branch-shutdown]:::local
  shutdown --> done([Worktree and branches removed])

  classDef human fill:#fde68a,stroke:#b45309,stroke-width:2px,color:#422006
  classDef local fill:#e5e7eb,stroke:#6b7280,color:#111827
```

Grey boxes are the [branch-management flows](#branch-management-for-local-work), for local work only.

Install them with `setup-katana-skills` ([Install](#install)): it also installs the atomic skills each
flow runs, and writes the wiring the flows read, such as your tracker and your checks. Then call a flow
in your agent, such as `/implement-issue <issue>`. [The whole picture](#the-whole-picture) draws every
step inside each flow, with the atomic skills it runs.

#### Branch management, for local work

Two flows look after the branches and worktrees on your machine rather than an item. You run them
yourself, and their confirmations guard against losing work. They work installed alone or as a pair.

- **[`bare-clone-workflow`](./src/skills/sdlc/flows/bare-clone-workflow)** keeps one worktree per
  branch in a bare-clone layout: it clones into the layout, converts an existing clone and adds
  worktrees. `implement-issue` uses it when your clone has that layout.
- **[`branch-shutdown`](./src/skills/sdlc/flows/branch-shutdown)** retires a branch after the merge,
  once it has proven the work survives on the default branch. 👤 You confirm the teardown.

### Atomic skills, in your own orchestrator

The skills under `atomic/` each do one step and run unattended: they never ask anyone anything, never
touch your tracker and never call a flow. Your orchestrator chains them, and keeps the gates, loops and
round limits in its own definition. Each one keeps the same contract:

- **Inputs** are explicit. A file is a path you choose, a scalar is a value, several files are a list of
  paths. Whatever your tracker holds (the issue, the PRD, the items `wsjf` ranks against) you fetch and
  pass as a file. A missing required input ends `blocked: missing <input>`.
- **Outputs** go through ports. You pass a path for each port, the main one named `output`, and the
  skill writes those paths and nothing else, apart from the side effect its job names: a commit, a push,
  a PR description. It writes its ports only when it ends `done`, and ends
  `blocked: output overwrites <input>` when a port is one of its inputs. So you decide what is kept and
  where, and you can put the ports outside the working tree.
- **Results**: its reply ends with exactly one of `done: <its output path or URL>`,
  `decision needed` (a question, its options and a recommendation: take it to a person, then run the
  skill again with the answer), or `blocked: <reason>`. Route on it.

`bare-clone-workflow` and `branch-shutdown` have no place here: an orchestrator creates and retires its
own branches and workspaces. `verify-change` reads its commands from your repo's katana block (`Checks:`, and `Mutation:` and
`E2E:` when present), which `setup-katana-skills` writes. A skill that runs another (its row in
[Skills](#skills) says `Needs`) expects that one installed too. Called directly in your agent, an atomic
skill still works: the agent shows you its `decision needed` and runs it again with your answer.

**Bold** inputs and ports are required, the rest optional. Every skill can also end
`blocked: missing <input>` and `blocked: output overwrites <input>`; the Results column gives its other
results.

<!-- atomic-contracts:start -->
| Skill | Inputs | Outputs | Results |
|---|---|---|---|
| [`restate-input`](./src/skills/sdlc/atomic/restate-input) | **`input`**, **`kind`** (`idea` or `bug`); `sources`, `area-notes` | **`output`**: the restatement | `done: <output>` · `blocked: not a feature`, `not a bug`, `kind is malformed` |
| [`survey-area`](./src/skills/sdlc/atomic/survey-area) | **`item`**; `knowledge-base`, `expected` | **`output`**: the area notes | `done: <output>` · `blocked`: an empty `item` |
| [`reproduce-bug`](./src/skills/sdlc/atomic/reproduce-bug) | **`restatement`**; `area-notes`, `decisions`, `reporter` | **`output`**: the report, its first line the outcome; **`triage-notes`**: written when the bug is not confirmed | `done: <output>`, whatever the outcome |
| [`draft-prd`](./src/skills/sdlc/atomic/draft-prd) | **`decisions`**; `area-notes`, `restatement`, `sources`, `current-card`, `current-prd`, `adrs`, `deferred`, `formal-model`, `type`, `epic-label`, `current-labels`, `available-labels`, `label-map` | **`output`**: the card; **`prd`**: the PRD; `design` (a directory), `labels`, `report` | `done: <output>` · `decision needed`: the formal-model question · `blocked: missing design`, `draft-design: <reason>` |
| [`draft-issue`](./src/skills/sdlc/atomic/draft-issue) | **`decisions`**; `area-notes`, `restatement`, `reproduction`, `triage-notes`, `slice`, `prd`, `links`, `current`, `sources`, `adrs`, `deferred`, `formal-model`, `type`, `current-labels`, `available-labels`, `label-map` | **`output`**: the issue; `design` (a directory), `labels`, `report` | `done: <output>` · `decision needed`: a bug between two severities, or the formal-model question · `blocked: missing design`, `reproduction and slice both passed`, `draft-design: <reason>` |
| [`draft-slices`](./src/skills/sdlc/atomic/draft-slices) | **`card`**; `prd`, `children`, `area-notes`, `decisions` | **`output`**: the breakdown and its coverage | `done: <output>` |
| [`draft-design`](./src/skills/sdlc/atomic/draft-design) | **`item`**; `level`, `prd`, `area-notes`, `adrs`, `formal-model`, `tool` | **`output`**: the design draft, open choices included; `model` (a directory) | `done: <output>` · `decision needed`: whether to generate a formal model · `blocked: missing model`, `missing codebase-design`, `missing formal-model`, `formal-model: <reason>` |
| [`formal-model`](./src/skills/sdlc/atomic/formal-model) | **`item`**; `area-notes`, `tool` | **`output`**: the report; **`model`** (a directory): the model's files | `done: <output>`, whether the check passes or not · `blocked: no checker for <tool>` |
| [`outcome-framing`](./src/skills/sdlc/atomic/outcome-framing) | **`epic`**; `answers` | **`output`**: the framed title and card, with what changed | `done: <output>` · `decision needed`: a type or a beneficiary the epic leaves open · `blocked`: an empty `epic` |
| [`wsjf`](./src/skills/sdlc/atomic/wsjf) | **`targets`**, **`level`**, **`reference-items`**, **`today`**; `overrides` | **`output`**: each target's scores, rank and block, and the problems found | `done: <output>` · `blocked: missing reference items`, `<input> is malformed: <why>` |
| [`check-ready`](./src/skills/sdlc/atomic/check-ready) | **`item`**; `prd`, `blockers`, `ignore-blockers`, `label-map` | **`output`**: the readiness report | `done: <output>`, its first line `ready: issue`, `ready: epic-as-issue` or `ready: trivial` · `blocked: slice first`, `needs spec`, `needs reproduction`, `open blocker <id>`, `placeholder in criteria`, `needs-info`, `unconfirmed current behaviour` |
| [`triage-design`](./src/skills/sdlc/atomic/triage-design) | **`issue`**; `prd`, `adrs`, `label-map` | **`output`**: `Design: settled` or `Design: needed`, with the reason | `done: <output>` |
| [`record-adrs`](./src/skills/sdlc/atomic/record-adrs) | **`conventions`**; `approved`, `issue`, `prd` | **`output`**: the ADRs committed, or `none` | `done: <output>` · `blocked: uncommitted changes` |
| [`build-issue`](./src/skills/sdlc/atomic/build-issue) | **`issue`**, **`checks`**; `prd`, `design`, `adrs`, `verification`, `decisions` | **`output`**: the build report, each criterion with its test | `done: <output>` · `decision needed`: a seam, a decision or a contradiction the design does not hold · `blocked: missing <skill>`, `uncommitted changes`, `checks fail: <check>` |
| [`update-docs`](./src/skills/sdlc/atomic/update-docs) | **`knowledge-base`**, **`base`**; `issue` | **`output`**: the docs updated, or `none` | `done: <output>` · `blocked: uncommitted changes` |
| [`verify-change`](./src/skills/sdlc/atomic/verify-change) | **`criteria`**; `base` | **`output`**: the report, stamped with its commit; `evidence` (a directory): passing it turns e2e evidence on | `done: <output>`, even when a check fails · `blocked: missing Checks line`, `uncommitted changes` |
| [`review-change`](./src/skills/sdlc/atomic/review-change) | **`base`**, **`verification`**; `since`, `ledger`, `issue`, `prd`, `adrs`, `standards` | **`output`**: the findings ledger | `done: <output>` · `blocked: needs sub-agents`, `verification is stale`, `since is not in history`, `uncommitted changes`, `no changes`, `malformed ledger` |
| [`address-findings`](./src/skills/sdlc/atomic/address-findings) | **`ledger`**; `issue`, `adrs`, `checks`, `standards` | **`output`**: the addressed ledger | `done: <output>` · `blocked: malformed ledger`, `uncommitted changes` |
| [`open-pr`](./src/skills/sdlc/atomic/open-pr) | **`base`**, **`title`**, **`ledger`**, **`verification`**; `closing-reference`, `triage-line`, `design`, `footer`, `evidence` | **`output`**: the description, written on `blocked` too when no PR could be opened | `done: <PR url>` · `blocked: no PR on <host>`, `missing gh`, `missing glab`, `<command> failed: <output>`, `missing review-change`, `visual-pr: <reason>` |
| [`visual-pr`](./src/skills/sdlc/atomic/visual-pr) | `pr` | None: its job is the block in the PR description | `done: <PR url>` · `blocked: missing content`, `missing pull request`, a head that is not the PR head, or a broken marker |
<!-- atomic-contracts:end -->

## The whole picture

The flow above, with every step inside each flow skill: the atomic skills it runs, its gates and its
loops, from an idea or a bug report to a merged PR and a retired branch. Each box is a skill, holding its
steps:

- **👤 Amber diamonds** are the human gates: the flow waits for your approval there.
- **Blue hexagons** are checks the skill makes itself; it routes the item or stops.
- **Green boxes** are what the skill records: the design, ADRs and docs.
- **Dashed boxes** are upstream skills the flow invokes.
- **A box inside a skill's box** is a loop: its steps repeat, up to the limit its label gives.
- **Edge labels** are the tracker labels an item carries along that edge.

<!-- sdlc-flow:start -->
```mermaid
flowchart TD
  idea([Idea, backlog item or nothing]) --> specSurvey
  report([Bug report]) --> bugRestate

  subgraph spec [build-up-spec]
    specSurvey[survey-area] --> specRestate[restate-input]
    specRestate --> grill[grilling]:::upstream
    grill -->|epic| draftPrd[draft-prd]
    draftPrd --> framing[outcome-framing]
    framing --> specWsjf[wsjf]
    grill -->|issue| specDraftIssue[draft-issue]
    specDraftIssue --> specWsjf
    specWsjf --> specPublish{👤 Publish? One preview: grounding fixes, framing, WSJF}:::human
  end

  subgraph bug [bug-intake]
    bugRestate[restate-input] --> bugSurvey[survey-area]
    bugSurvey --> reproduce[reproduce-bug]
    reproduce --> repro{{Reproduced?}}:::check
    repro -->|yes| bugDraft[draft-issue]
    bugDraft --> bugWsjf[wsjf]
    bugWsjf --> bugDraftOk{👤 Accept the fix and its WSJF?}:::human
    bugDraftOk --> bugPublish{👤 Publish?}:::human
    repro -->|no: triage notes for the reporter| bugUnconfirmed[draft-issue]
    bugUnconfirmed --> bugPublish
  end

  specPublish -->|needs-design| redesign([An engineer reruns build-up-spec on it])
  bugPublish -->|needs-info| reporter([bug-intake resumes once the reporter answers])

  subgraph slice [slice-spec]
    designed{{Design agreed?}}:::check -->|yes| sliceSurvey[survey-area]
    sliceSurvey --> draftSlices[draft-slices]
    draftSlices --> breakdown{👤 Approve the breakdown?}:::human
    breakdown --> sliceDraft[draft-issue]
    sliceDraft --> sliceWsjf[wsjf]
    sliceWsjf --> slicePublish{👤 Publish all? Preview shows the WSJF reasons}:::human
  end

  specPublish -->|epic: slice it now?| designed
  designed -->|needs-design| redesign

  trackerSkill[issue-tracker] --> backlog[(Tracker: Linear, GitHub, Jira, GitLab or your own)]
  specPublish -->|issue: ready-for-agent or needs-info| trackerSkill
  bugPublish -->|ready-for-agent| trackerSkill
  slicePublish -->|ready-for-agent or needs-info| trackerSkill

  subgraph impl [implement-issue]
    checkReady[check-ready] --> ready{{Ready to build?}}:::check
    ready -->|yes| triageDesign[triage-design]
    ready -.->|bare-clone layout| worktree[bare-clone-workflow]
    worktree -.->|new session there| triageDesign
    triageDesign --> triage{{Design settled?}}:::check
    triage -->|no| draftDesign[draft-design]
    draftDesign -.->|formal model wanted| formalModel[formal-model]
    draftDesign --> designOk{👤 Approve the design?}:::human
    designOk --> writeDesign(Design written to the issue and PRD):::record
    writeDesign --> adrs(record-adrs: ADRs committed before any code):::record
    triage -->|yes| adrs
    adrs --> build[build-issue]
    build -.-> buildUpstream[tdd, or diagnosing-bugs for a bug]:::upstream
    build --> docs(update-docs: knowledge-base docs brought up to date):::record
    docs --> verify[verify-change, with evidence]
    verify --> reviewChange[review-change]
    reviewChange --> important{{Important finding open?}}:::check
    important -->|no| openPr[open-pr]
    subgraph rounds [Fix round: repeats up to 3 times while an Important finding is open]
      addressFindings[address-findings] --> reverify[verify-change, without evidence]
      reverify --> rereview[review-change, since the last round]
    end
    important -->|yes| addressFindings
    rereview --> stillOpen{{Important finding still open?}}:::check
    stillOpen -->|no| finalVerify[verify-change, with evidence]
    finalVerify --> openPr
    stillOpen -->|yes, after round 3: reconsider the approach| regate([Back to implement-issue's 👤 design gate])
    reviewChange -->|a finding needs a choice, in any round| regate
    build -->|a decision the design does not hold| regate
    openPr --> pr[visual-pr]
  end

  backlog -->|ready-for-agent| checkReady
  ready -->|open blocker or needs-info| intake([Stops, naming the intake skill to rerun])

  pr --> merge{👤 Review and merge}:::human

  subgraph shutdown [branch-shutdown]
    proof{{Work survives on the default branch?}}:::check -->|yes| teardownOk{👤 Confirm the teardown?}:::human
  end

  merge --> proof
  teardownOk --> done([Worktree and branches removed])

  classDef upstream stroke-dasharray: 5 4
  classDef human fill:#fde68a,stroke:#b45309,stroke-width:2px,color:#422006
  classDef check fill:#dbeafe,stroke:#1d4ed8,color:#172554
  classDef record fill:#dcfce7,stroke:#15803d,color:#052e16
```
<!-- sdlc-flow:end -->

## Skills

Each skill lives at [`src/skills/`](./src/skills).

<!-- skills-table:start -->
| Skill | What it does |
|---|---|
| [`bare-clone-workflow`](./src/skills/sdlc/flows/bare-clone-workflow) <!-- stamp: a269ee4f50d1 --> | Git bare-clone worktree layouts: a container directory holding `.bare`, one sibling worktree per branch, no primary checkout. Clones into the layout, converts an existing clone, adds worktrees. |
| [`branch-shutdown`](./src/skills/sdlc/flows/branch-shutdown) <!-- stamp: 3532c5c0d06f --> | Retires a merged or abandoned branch. Fetches from the remote and proves the work survives on the default branch — including squash-merges — before deleting the worktree, the local branch or the remote branch. |
| [`visual-pr`](./src/skills/sdlc/atomic/visual-pr) <!-- stamp: 62af2a4cb5e3 --> | Atomic: takes an open PR and writes the description a reviewer reads first: a visual of the change, before/after evidence and merge danger, in one marked block stamped with the PR head sha. Ends `done` with the PR URL, or `blocked` with a reason such as a broken marker; text outside the block is left alone. A bundled Claude Code hook flags a description left stale by a push. Inspired by the [`pr` skill](https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/pr) in `mattpocock/skills`. GitHub only; needs `gh` and Node.js >= 20 on the machine, but not a Node repo. |
| [`outcome-framing`](./src/skills/sdlc/atomic/outcome-framing) <!-- stamp: 750f55cb680d --> | Atomic: never asks you anything. Takes an epic's text from a file and returns it refined into outcome framing: classified as product, tech or compliance and on the Input-to-Impact ladder, prescriptive language flagged, title and description rewritten around a measurable result (a KPI, a DORA metric, a fitness function, or a met obligation), with the list of what changed. When the epic leaves the type or its beneficiary open, it returns a `decision needed` for the caller to answer and run it again. |
| [`issue-tracker`](./src/skills/sdlc/flows/issue-tracker) <!-- stamp: 887a11b44b21 --> | The one way the SDLC skills read and write your tracker: eleven operations (fetch, search, create, update, comment, labels, the epic's PRD, close as duplicate, the frontier, the PR link), each with a text fallback such as `Blocked by:` lines or a `# Spec` section where the tracker lacks it. Ships adapters for Linear, GitHub, Jira Cloud and GitLab (Free and Premium); `setup-katana-skills` writes one for any other tracker. Keeps the tracker's coordinates out of a public repo's committed files. |
| [`wsjf`](./src/skills/sdlc/atomic/wsjf) <!-- stamp: fc5941e470c0 --> | Scores and ranks epics and issues (product, tech, compliance and bug fixes) by WSJF: cost of delay ((value + risk reduction/opportunity enablement) × time criticality) over job size, each a Fibonacci score relative to already-scored items. Atomic: takes the paths of the targets and of the reference items with their existing scores, their level and today's date, and the path to write its result to, and never reads or writes the backlog. Ends `done` with the result file: each target's inputs and rationales, rank and `## WSJF` block, the problems it found (malformed, stale or past-dated references) and proposed anchors on a cold start, or `blocked` with a reason such as `missing reference items`. Ranks with a bundled dependency-free script; `build-up-spec`, `slice-spec` and `bug-intake` fetch the references, show the score in their preview and write the blocks back after their gate. |
| [`verify-change`](./src/skills/sdlc/atomic/verify-change) <!-- stamp: a62ece622355 --> | Atomic: takes the issue's acceptance criteria and the path to write its report to, and runs the commands on the `Checks:` line of your katana block against a clean, committed tree. Runs the `Mutation:` command on the changed code when the block records one and lists the surviving mutants; given an evidence directory, collects e2e evidence there for each criterion a user can see, with the harness's browser or computer-use tool or else the `E2E:` command, and records a gap with its reason for any it cannot. Writes a report stamped with the commit it ran on. Ends `done` even when a check fails or evidence is missing, since the report is the record, or `blocked` with `missing Checks line` or `uncommitted changes`. |
| [`review-change`](./src/skills/sdlc/atomic/review-change) <!-- stamp: fa4556f29113 --> | Atomic: takes the base ref, the verification report, the path to write its ledger to and, when you have them, the issue, its PRD, the ADRs and the standards files, and reviews one round of a committed change on four axes: Spec, Standards, Correctness and Security. Each axis is a fresh-context sub-agent, each finding is confirmed by its own fresh-context validator, style-only findings are dropped, and every finding is labelled Important, Nit (five at most) or Pre-existing, with the ones whose fix needs a choice marked decision-needed. Writes a findings ledger with a bundled dependency-free script. With `since` and the implementer's answered ledger it re-reviews only what changed and closes only findings that hold up. Ends `done` with the ledger, or `blocked` with `needs sub-agents`, `since is not in history`, `verification is stale`, `uncommitted changes`, `no changes` or `missing <input>`. Adapted from `code-review` in `mattpocock/skills` (MIT) and the `code-review` plugin (Apache-2.0) and `security-review` (MIT) of Anthropic. |
| [`address-findings`](./src/skills/sdlc/atomic/address-findings) <!-- stamp: 0c50105e814e --> | Atomic: takes a review ledger, the path to write the addressed ledger to and, when you have them, the issue, the ADRs and the standards files, and gives each open finding a fix commit or an `answered` or `escalated` status with a reason. A finding marked decision-needed is always escalated, and no verdict is ever changed: only the reviewer closes a finding. Writes the addressed ledger with a bundled dependency-free script, and commits only the files each fix changed. Ends `done` with the ledger, or `blocked` with `missing ledger`, `malformed ledger` or `uncommitted changes`. Needs `review-change`. |
| [`check-ready`](./src/skills/sdlc/atomic/check-ready) <!-- stamp: ce46440962dc --> | Atomic: takes an item (an issue, an epic, or free text), its PRD and its blockers' states, and decides whether it can be built now. Ends `done` with a report whose first line is `ready: issue`, `ready: epic-as-issue` or `ready: trivial`, or `blocked` with where the item belongs instead (`slice first`, `needs spec`, `needs reproduction`) or what it is missing: an open blocker, a placeholder in the criteria, `needs-info`, or an unconfirmed current behaviour. Takes a list of blockers to ignore when you stack on one. |
| [`triage-design`](./src/skills/sdlc/atomic/triage-design) <!-- stamp: d8ff2fa40d15 --> | Atomic: takes an issue, its PRD and the ADRs, reads the code down to each testing seam, and ends `done` with one verdict, `Design: settled` or `Design: needed`, and its reason: a design placeholder, a seam that reaches no criterion, or a new decision of significant impact. |
| [`draft-design`](./src/skills/sdlc/atomic/draft-design) <!-- stamp: 98e8cbad6c8f --> | Atomic: takes an issue, a PRD, a slice or a decisions file, and drafts its design in deep-module vocabulary: the key interfaces (an epic's implementation decisions), the testing seams, any rollout steps, new criteria in EARS and the ADRs to propose, with every open choice listed with its options and a recommendation for your gate. Ends `done` with the draft; its one `decision needed` is whether to generate a formal model, asked only for concurrency, distributed state, a protocol or a state machine. Needs `formal-model`. Installs `codebase-design` from `mattpocock/skills` with it. |
| [`formal-model`](./src/skills/sdlc/atomic/formal-model) <!-- stamp: ab3c7314a38e --> | Atomic: drafts and checks a formal model of a design, in TLA+ unless your katana block's `Formal model:` line names another tool, and reports each invariant as one plain sentence with the harm it prevents, the check's scope, any counterexample as steps in the code's words, and an acceptance criterion per invariant for a property test. Ends `done` whether the check passes or not, or `blocked` when the tool's checker is not installed. |
| [`record-adrs`](./src/skills/sdlc/atomic/record-adrs) <!-- stamp: 4ef7e7590e5d --> | Atomic: takes the file naming your repo's ADR conventions and the approved ADR drafts, and commits them before any code, with an accepted ADR backfilled for each decision of significant impact the issue implements that no ADR records yet (Spotify's criteria when your repo has none). Ends `done` with the list. |
| [`build-issue`](./src/skills/sdlc/atomic/build-issue) <!-- stamp: ef74f9abe955 --> | Atomic: takes an issue and your checks, pins each guard criterion, then builds test-first at the issue's testing seams with `tdd` (with `diagnosing-bugs` first for a bug), answering their questions from the issue and its approved design, and commits in small steps. Ends `done` with a report mapping each criterion to its test, or `decision needed` when the build needs a seam the issue doesn't list, contradicts an approved decision, or needs a new one. Adapted from `implement` in `mattpocock/skills`. Installs `tdd` and `diagnosing-bugs` from `mattpocock/skills` with it. |
| [`update-docs`](./src/skills/sdlc/atomic/update-docs) <!-- stamp: a6074b37965d --> | Atomic: takes your knowledge base and the base ref, updates each existing doc whose contract, concept or procedure the change altered so it describes the built code, and commits them. Ends `done` with the list. |
| [`open-pr`](./src/skills/sdlc/atomic/open-pr) <!-- stamp: 9906965d2a20 --> | Atomic: pushes the branch and opens or refreshes its PR (a merge request on GitLab), with a description that fills your PR template and carries the closing reference, the triage line, every finding the last review ledger left open, and the final verification's evidence and gaps; runs `visual-pr` on a GitHub PR. Ends `done` with the URL, or `blocked` with the description written for you to paste when the code host is another one or its CLI is missing or fails. Needs `review-change`. |
| [`survey-area`](./src/skills/sdlc/atomic/survey-area) <!-- stamp: ca9cbf06ef15 --> | Atomic: takes an item and your knowledge base, and writes area notes: the glossary terms, recorded decisions, definition of done and release rules it touches, the code and tests read, the prefactoring that would make the change easy and, given an expected behaviour, the code or tests that already produce it. Adapted from `triage` in `mattpocock/skills`. |
| [`restate-input`](./src/skills/sdlc/atomic/restate-input) <!-- stamp: 3126a4cb04ca --> | Atomic: restates an idea as who has the problem, what happens today, why it matters and its type (product, tech or compliance), or a bug report as its steps, expected and actual behaviour and environment, every statement sourced or a placeholder. Ends `blocked: not a feature` or `blocked: not a bug` for input of the other kind. Adapted from `triage` in `mattpocock/skills`. |
| [`reproduce-bug`](./src/skills/sdlc/atomic/reproduce-bug) <!-- stamp: a510fc27216a --> | Atomic: follows a restated bug report the cheapest way that exercises the reported path, and writes a report whose first line is the outcome: confirmed (with the observed against the expected behaviour and the code path), insufficient detail, or failed. When not confirmed it also writes triage notes for the reporter: what was tried, what is established, and one question per missing fact. Leaves no scratch file behind. Adapted from `triage` in `mattpocock/skills`. |
| [`draft-prd`](./src/skills/sdlc/atomic/draft-prd) <!-- stamp: 9565170a9cfa --> | Atomic: drafts an epic's card and PRD from a decisions file, the area notes and the sources: EARS requirements, the design through `draft-design` (or the design placeholders when the design is deferred), and the labels to add, remove and offer, with every statement grounded against its source. Holds the card and PRD templates. Needs `draft-design`. |
| [`draft-issue`](./src/skills/sdlc/atomic/draft-issue) <!-- stamp: bef2093ad922 --> | Atomic: drafts one issue from a decisions file, a bug's reproduction report or one approved slice: EARS criteria citing the requirements they cover, the design sections through `draft-design` (or the design placeholders), a bug's severity, and the labels plan, with every statement grounded against its source. Returns `decision needed` when a bug fits two severity levels. Holds the issue template, the EARS rules and the severity table. Needs `draft-design`. |
| [`draft-slices`](./src/skills/sdlc/atomic/draft-slices) <!-- stamp: 3ed063c8ac26 --> | Atomic: breaks an epic into tracer-bullet vertical slices sized for one fresh agent session, each with its blocking edges, the requirements it covers, its seams and whether it passes the WSJF value test, then the coverage table and every requirement left uncovered. Sequences wide refactors as expand-migrate-contract. Adapted from `to-tickets` in `mattpocock/skills`. |
| [`build-up-spec`](./src/skills/sdlc/flows/build-up-spec) <!-- stamp: 1ff4dcfe468a --> | User-invoked (`/build-up-spec`). Turns an idea, a raw backlog item or nothing at all into an **epic** (an issue card plus an attached PRD) or an **issue** one agent session can finish. Surveys the repo, searches the tracker for duplicates, grills you on the scope, then drafts the item with EARS requirements (and a checked formal model, if you want one, for concurrent or stateful designs), frames the outcome and scores WSJF before one preview, each drafting step an atomic skill with its files in a temporary folder removed when the run ends. Every fact is sourced or left as a placeholder. A product owner can defer the design to the engineer: the item is then published `needs-design` until an engineer refines it. Installs `grilling` from `mattpocock/skills` with it, and needs `survey-area`, `restate-input`, `draft-prd`, `draft-issue`, `outcome-framing`, `wsjf`, `slice-spec` and `issue-tracker`. |
| [`slice-spec`](./src/skills/sdlc/flows/slice-spec) <!-- stamp: 7fadf3510f98 --> | Slices an epic into tracer-bullet issues sized for one fresh agent session, each covering requirements from the epic's PRD, with EARS acceptance criteria, blocking links, and WSJF for the slices that deliver value on their own. Quizzes you on the breakdown before any ticket is drafted, and refuses an epic still labelled `needs-design`. Adapted from `to-tickets` in `mattpocock/skills`. Needs `survey-area`, `draft-slices`, `draft-issue`, `wsjf` and `issue-tracker`. |
| [`bug-intake`](./src/skills/sdlc/flows/bug-intake) <!-- stamp: 0954423db081 --> | User-invoked (`/bug-intake`). Turns a bug report (free text, a tracker item or a URL) into an issue one agent session can fix: checks for duplicates and behaviour that already works, reproduces the bug, rates its severity, and publishes the confirmed reproduction, the fixed behaviour, the seam the failing test attaches at and EARS criteria, labelled `ready-for-agent`. When the report can't be reproduced it labels the issue `needs-info` and posts triage notes for the reporter, which a later run resumes from. Root-cause diagnosis stays with the implementer. Adapted from `triage` in `mattpocock/skills`. Needs `restate-input`, `survey-area`, `reproduce-bug`, `draft-issue`, `wsjf` and `issue-tracker`. |
| [`implement-issue`](./src/skills/sdlc/flows/implement-issue) <!-- stamp: ca232740583e --> | Takes one issue to an open PR, each step an atomic skill: `check-ready` stops it while a blocker is open or the criteria hold a placeholder, `triage-design` decides whether its design is settled, and when it is not, `draft-design` drafts the key interfaces, testing seams, ADRs and, for concurrency, distributed state, a protocol or a state machine, a checked formal model (TLA+ by default, after asking), and nothing is written until you approve. It records the repo's `Checks:`, `E2E:` and `Mutation:` commands, builds test-first with `build-issue`, updates the stale docs, then verifies the change with evidence and reviews it in up to three rounds of fixes, bringing a finding that needs a choice, or outlasts the third round, back to your gate. `open-pr` opens the PR (a merge request on GitLab) listing the findings left open and the evidence. It takes a trivial change described in text with the checks and one review round. Adapted from `implement` in `mattpocock/skills`. Needs `check-ready`, `triage-design`, `draft-design`, `record-adrs`, `build-issue`, `update-docs`, `verify-change`, `review-change`, `address-findings`, `open-pr` and `issue-tracker`; uses `bare-clone-workflow` and `visual-pr` when installed. |
| [`paas-pulumi-infra-setup`](./src/skills/paas/paas-pulumi-infra-setup) <!-- stamp: 21308088a679 --> | User-invoked (`/paas-pulumi-infra-setup`). Interviews you and scaffolds the infra layer of a home-grown PaaS with Pulumi in TypeScript: server groups, private network, firewalls and static IPs on one of ten providers, with stacks, unit tests, an optional CI workflow and a runbook. Node.js repos; never deploys. Installs `pulumi-overview`, `pulumi-best-practices` and `pulumi-component` from `pulumi/agent-skills` with it. |
| [`setup-katana-skills`](./src/skills/setup-katana-skills) <!-- stamp: 1a20eb2833f5 --> | User-invoked (`/setup-katana-skills`). Picks which of the above this repo uses, installs them with apm, and wires each into `AGENTS.md` / `CLAUDE.md`: the tracker (checked before it is recorded), the knowledge base and the checks. Picking `bare-clone-workflow` also converts the clone to the bare-clone layout, after asking. |
<!-- skills-table:end -->

`bare-clone-workflow` and `branch-shutdown` are designed as a pair but each works installed alone.
Both are repo-agnostic: they detect the default branch, detect the VS Code workspace file if the repo
uses one, and defer to the host repo's own `AGENTS.md` for its install command and untracked files.

> Some skills declare upstream dependencies (e.g. on
> [`mattpocock/skills`](https://github.com/mattpocock/skills)). APM installs those transitively, but
> **a pin you already have for the same upstream repo wins silently** — so each skill also states
> its requirement in prose at the top of its own `SKILL.md`. Read it if a skill misbehaves.

## Contributing

See [AGENTS.md](./AGENTS.md) — it documents the repo layout, the two non-obvious ways a skill can
silently fail to publish, and the release flow. In short:

```bash
mkdir -p src/skills/<category>/<name>
$EDITOR src/skills/<category>/<name>/SKILL.md
$EDITOR apm.yml             # add: - ./src/skills/<category>/<name>   (so it loads locally)
npm run validate-skills     # catches frontmatter + wiring mistakes CI would reject
apm install                 # deploy locally and try it
$EDITOR README.md           # its row, its contract row if atomic, its place in the flow
npm run readme:stamp        # the check CI and the Stop hook run
npm run changeset           # describe the change
```

## License

[MIT](./LICENSE)
