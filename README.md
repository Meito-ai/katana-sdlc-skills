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
      ref: v0.3.0        # or "^0.3.0" on apm >= 0.16.0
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
      ref: v0.3.0
    - git: Meito-ai/katana-sdlc-skills/src/skills/sdlc/flows/branch-shutdown
      ref: v0.3.0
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

## Atomic skills and flows

The skills under `src/skills/sdlc/` come in two kinds, and the folder says which:

- **`atomic/`** skills do one step. They never ask you anything, never touch your tracker and never
  call a flow. They take every input explicitly and end with exactly one result: `done` (with the
  paths or URL they produced), `decision needed` (a question, options and a recommendation) or
  `blocked` (a reason, such as `blocked: missing <input>`). Call one directly and the agent shows you
  its `decision needed` and runs it again with your answer. An orchestrator of your own can chain them
  unattended, keeping its gates and loops in its own definition. Today: `visual-pr`, `wsjf`, `verify-change`, `review-change` and `address-findings`.
- **`flows/`** skills combine steps with gates and loops, and ask you where a decision is yours.

## How the skills fit together

The skills under [`src/skills/sdlc/`](./src/skills/sdlc) form one flow, from an idea or a bug report to
a merged PR and a retired branch. Each box is a skill, holding its steps:

- **👤 Amber diamonds** are the human gates: the flow waits for your approval there.
- **Blue hexagons** are checks the skill makes itself; it routes the item or stops.
- **Green boxes** are what the skill records: the design, ADRs and docs.
- **Dashed boxes** are upstream skills the flow invokes.
- **Edge labels** are the tracker labels an item carries along that edge.

<!-- sdlc-flow:start -->
```mermaid
flowchart TD
  idea([Idea, backlog item or nothing]) --> grill
  report([Bug report]) --> repro

  subgraph spec [build-up-spec]
    grill[grilling]:::upstream -->|epic| framing[outcome-framing]
    framing --> specWsjf[wsjf]
    grill -->|issue| specWsjf
    specWsjf --> specPublish{👤 Publish? One preview: grounding fixes, framing, WSJF}:::human
  end

  subgraph bug [bug-intake]
    repro{{Reproduced?}}:::check -->|yes| bugWsjf[wsjf]
    bugWsjf --> bugDraftOk{👤 Accept the fix and its WSJF?}:::human
    bugDraftOk --> bugPublish{👤 Publish?}:::human
    repro -->|no: triage notes for the reporter| bugPublish
  end

  specPublish -->|needs-design| redesign([An engineer reruns build-up-spec on it])
  bugPublish -->|needs-info| reporter([bug-intake resumes once the reporter answers])

  subgraph slice [slice-spec]
    designed{{Design agreed?}}:::check -->|yes| breakdown{👤 Approve the breakdown?}:::human
    breakdown --> sliceWsjf[wsjf]
    sliceWsjf --> slicePublish{👤 Publish all? Preview shows the WSJF reasons}:::human
  end

  specPublish -->|epic: slice it now?| designed
  designed -->|needs-design| redesign

  trackerSkill[issue-tracker] --> backlog[(Tracker: Linear, GitHub, Jira, GitLab or your own)]
  specPublish -->|issue: ready-for-agent or needs-info| trackerSkill
  bugPublish -->|ready-for-agent| trackerSkill
  slicePublish -->|ready-for-agent or needs-info| trackerSkill

  subgraph impl [implement-issue]
    ready{{Ready to build?}}:::check -->|yes| triage{{Design settled?}}:::check
    ready -.->|bare-clone layout| worktree[bare-clone-workflow]
    worktree -.->|new session there| triage
    triage -->|no| designOk{👤 Approve the design?}:::human
    designOk --> writeDesign(Design written to the issue and PRD):::record
    writeDesign --> adrs(ADRs committed before any code):::record
    triage -->|yes| adrs
    adrs --> build[tdd, or diagnosing-bugs for a bug]:::upstream
    build --> docs(Knowledge-base docs brought up to date):::record
    docs --> verify[verify-change]
    verify --> reviewChange[review-change]
    reviewChange -->|no Important finding open| pr[visual-pr]
    reviewChange -->|Important findings open: up to 3 rounds| addressFindings[address-findings]
    addressFindings -->|verified, reviewed since the last round, verified with evidence| pr
    addressFindings -->|still open after round 3, or a decision needed| regate([Back to the design gate])
  end

  backlog -->|ready-for-agent| ready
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
| [`bare-clone-workflow`](./src/skills/sdlc/flows/bare-clone-workflow) <!-- stamp: 1ba92cc3581b --> | Git bare-clone worktree layouts: a container directory holding `.bare`, one sibling worktree per branch, no primary checkout. Clones into the layout, converts an existing clone, adds worktrees. |
| [`branch-shutdown`](./src/skills/sdlc/flows/branch-shutdown) <!-- stamp: f122a7c7da68 --> | Retires a merged or abandoned branch. Fetches from the remote and proves the work survives on the default branch — including squash-merges — before deleting the worktree, the local branch or the remote branch. |
| [`visual-pr`](./src/skills/sdlc/atomic/visual-pr) <!-- stamp: c4ca6cb6e6f3 --> | Atomic: takes an open PR and writes the description a reviewer reads first: a visual of the change, before/after evidence and merge danger, in one marked block stamped with the PR head sha. Ends `done` with the PR URL, or `blocked` with a reason such as a broken marker; text outside the block is left alone. A bundled Claude Code hook flags a description left stale by a push. Inspired by the [`pr` skill](https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/pr) in `mattpocock/skills`. GitHub only; needs `gh` and Node.js >= 20 on the machine, but not a Node repo. |
| [`outcome-framing`](./src/skills/sdlc/atomic/outcome-framing) <!-- stamp: 507fcaca8fc9 --> | Atomic: never asks you anything. Takes an epic's text from a file and returns it refined into outcome framing: classified as product, tech or compliance and on the Input-to-Impact ladder, prescriptive language flagged, title and description rewritten around a measurable result (a KPI, a DORA metric, a fitness function, or a met obligation), with the list of what changed. When the epic leaves the type or its beneficiary open, it returns a `decision needed` for the caller to answer and run it again. |
| [`issue-tracker`](./src/skills/sdlc/flows/issue-tracker) <!-- stamp: 43f49f896fab --> | The one way the SDLC skills read and write your tracker: eleven operations (fetch, search, create, update, comment, labels, the epic's PRD, close as duplicate, the frontier, the PR link), each with a text fallback such as `Blocked by:` lines or a `# Spec` section where the tracker lacks it. Ships adapters for Linear, GitHub, Jira Cloud and GitLab (Free and Premium); `setup-katana-skills` writes one for any other tracker. Keeps the tracker's coordinates out of a public repo's committed files. |
| [`wsjf`](./src/skills/sdlc/atomic/wsjf) <!-- stamp: 0fa33a992c4c --> | Scores and ranks epics and issues (product, tech, compliance and bug fixes) by WSJF: cost of delay ((value + risk reduction/opportunity enablement) × time criticality) over job size, each a Fibonacci score relative to already-scored items. Atomic: takes the paths of the targets and of the reference items with their existing scores, their level and today's date, and the path to write its result to, and never reads or writes the backlog. Ends `done` with the result file: each target's inputs and rationales, rank and `## WSJF` block, the problems it found (malformed, stale or past-dated references) and proposed anchors on a cold start, or `blocked` with a reason such as `missing reference items`. Ranks with a bundled dependency-free script; `build-up-spec`, `slice-spec` and `bug-intake` fetch the references, show the score in their preview and write the blocks back after their gate. |
| [`verify-change`](./src/skills/sdlc/atomic/verify-change) <!-- stamp: ba0e1fbd74f0 --> | Atomic: takes the issue's acceptance criteria and the path to write its report to, and runs the commands on the `Checks:` line of your katana block against a clean, committed tree. Runs the `Mutation:` command on the changed code when the block records one and lists the surviving mutants; given an evidence directory, collects e2e evidence there for each criterion a user can see, with the harness's browser or computer-use tool or else the `E2E:` command, and records a gap with its reason for any it cannot. Writes a report stamped with the commit it ran on. Ends `done` even when a check fails or evidence is missing, since the report is the record, or `blocked` with `missing Checks line` or `uncommitted changes`. |
| [`review-change`](./src/skills/sdlc/atomic/review-change) <!-- stamp: feae4709fda3 --> | Atomic: takes the base ref, the verification report, the path to write its ledger to and, when you have them, the issue, its PRD, the ADRs and the standards files, and reviews one round of a committed change on four axes: Spec, Standards, Correctness and Security. Each axis is a fresh-context sub-agent, each finding is confirmed by its own fresh-context validator, style-only findings are dropped, and every finding is labelled Important, Nit (five at most) or Pre-existing, with the ones whose fix needs a choice marked decision-needed. Writes a findings ledger with a bundled dependency-free script. With `since` and the implementer's answered ledger it re-reviews only what changed and closes only findings that hold up. Ends `done` with the ledger, or `blocked` with `needs sub-agents`, `since is not in history`, `verification is stale`, `uncommitted changes`, `no changes` or `missing <input>`. Adapted from `code-review` in `mattpocock/skills` (MIT) and the `code-review` plugin (Apache-2.0) and `security-review` (MIT) of Anthropic. |
| [`address-findings`](./src/skills/sdlc/atomic/address-findings) <!-- stamp: 4dfba340daff --> | Atomic: takes a review ledger, the path to write the addressed ledger to and, when you have them, the issue, the ADRs and the standards files, and gives each open finding a fix commit or an `answered` or `escalated` status with a reason. A finding marked decision-needed is always escalated, and no verdict is ever changed: only the reviewer closes a finding. Writes the addressed ledger with a bundled dependency-free script, and commits only the files each fix changed. Ends `done` with the ledger, or `blocked` with `missing ledger`, `malformed ledger` or `uncommitted changes`. Needs `review-change`. |
| [`build-up-spec`](./src/skills/sdlc/flows/build-up-spec) <!-- stamp: 5d9037239df5 --> | User-invoked (`/build-up-spec`). Turns an idea, a raw backlog item or nothing at all into an **epic** (an issue card plus an attached PRD) or an **issue** one agent session can finish. Explores the repo, searches the tracker for duplicates, grills you on the scope, writes EARS requirements (with a checked formal model, if you want one, for concurrent or stateful designs), then hands off to `outcome-framing` and `wsjf` before publishing. Every fact is sourced or left as a placeholder. A product owner can defer the design to the engineer: the item is then published `needs-design` until an engineer refines it. Installs `grilling` from `mattpocock/skills` with it, and needs `outcome-framing`, `wsjf`, `slice-spec` and `issue-tracker`. |
| [`slice-spec`](./src/skills/sdlc/flows/slice-spec) <!-- stamp: 155de9ae2c62 --> | Slices an epic into tracer-bullet issues sized for one fresh agent session, each covering requirements from the epic's PRD, with EARS acceptance criteria, blocking links, and WSJF for the slices that deliver value on their own. Refuses an epic still labelled `needs-design`. Adapted from `to-tickets` in `mattpocock/skills`. Needs `wsjf` and `issue-tracker`. |
| [`bug-intake`](./src/skills/sdlc/flows/bug-intake) <!-- stamp: 208ebb0f8397 --> | User-invoked (`/bug-intake`). Turns a bug report (free text, a tracker item or a URL) into an issue one agent session can fix: checks for duplicates and behaviour that already works, reproduces the bug, rates its severity, and publishes the confirmed reproduction, the fixed behaviour, the seam the failing test attaches at and EARS criteria, labelled `ready-for-agent`. When the report can't be reproduced it labels the issue `needs-info` and posts triage notes for the reporter, which a later run resumes from. Root-cause diagnosis stays with the implementer. Adapted from `triage` in `mattpocock/skills`. Needs `slice-spec`, `wsjf` and `issue-tracker`. |
| [`implement-issue`](./src/skills/sdlc/flows/implement-issue) <!-- stamp: 22612007fa2f --> | Takes one issue to an open PR. Stops while a blocker is open or the criteria hold a placeholder, then judges whether the design is settled; when it is not, drafts the key interfaces, testing seams and ADRs, and writes nothing until you approve them. Records the repo's `E2E:` and `Mutation:` commands beside `Checks:`. When a design involves concurrency, distributed state, a protocol or a state machine, asks whether to generate a formal model (TLA+ by default), checks it before the gate, and turns each invariant into a criterion covered by a property test. Builds test-first at the issue's testing seams (a bug starts from its reproduction), updates the docs the change made stale, then verifies the change with evidence and reviews it, with up to three rounds of fixes while Important findings stay open; a finding that needs a choice, or outlasts the third round, comes back to you at the design gate. Keeps the ledgers and reports in the git directory, never in the working tree. Opens the PR (a merge request on GitLab) listing the findings left open and the evidence. A trivial change described in text needs no issue, and gets the checks and one review round. Adapted from `implement` in `mattpocock/skills`. Needs `verify-change`, `review-change`, `address-findings` and `issue-tracker`. Installs `tdd`, `codebase-design` and `diagnosing-bugs` from `mattpocock/skills` with it; uses `bare-clone-workflow`, `visual-pr` and `slice-spec` when installed. |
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
$EDITOR README.md           # its row, and its place in the flow if under sdlc/
npm run readme:stamp        # the check CI and the Stop hook run
npm run changeset           # describe the change
```

## License

[MIT](./LICENSE)
