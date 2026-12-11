<p align="center"><img src="docs/assets/banner.svg" width="640" alt="Pixel samurai slicing through AI slop"></p>

# katana-sdlc-skills

AI-driven SDLC skills that keep your codebase clean and free of AI slop.

Agent skills, distributed with [APM](https://github.com/microsoft/apm) so consuming repos get
**pinned, reproducible, reviewable** versions instead of copy-pasted markdown.

## Install

katana is an [apm marketplace](https://microsoft.github.io/apm/consumer/installing-from-marketplaces/):
you install each skill on its own, by name, so you cherry-pick what you want. Most skills also need
**wiring** into your repo's `AGENTS.md` / `CLAUDE.md` before agents use them; `setup-katana-skills`
does both.

### Starting a team: the factory repo

Setting up a **team's repos**? Start here. Setting up **one repo**? Skip to
[Recommended: let setup pick, install and wire](#recommended-let-setup-pick-install-and-wire).

A factory repo holds the skills, `AGENTS.md` and shared docs a team's agents need in every repo, with
a pointer to each of the team's repos. It lives in the **team folder**, the folder that holds those
repos. `setup-factory-repo` builds it, and `clone-code-repos` gets each teammate's machine into the
same shape.

**The lead, once:**

1. Install apm and register the katana marketplace, as in steps 1 and 2 of
   [Recommended](#recommended-let-setup-pick-install-and-wire), then install the setup skill
   user-wide:

   ```bash
   apm install -g setup-factory-repo@katana --target claude
   ```

   Never install it inside the team folder: that folder is no repo, and the install would leave
   `apm.yml`, `apm_modules/` and a lockfile in it.
2. Check that your `gh` account can see the org's repos (`gh auth status`). Otherwise the inventory
   shows every repo's visibility as `unknown`.
3. Optional: create an empty `<org>-factory` repo on GitHub and clone it into the team folder. The
   skill then takes over that repo and its remote instead of starting a new one.
4. From the team folder, run `/setup-factory-repo`. It inventories the repos, settles each decision
   with you and shows one plan. Nothing is written before you approve it.
5. It only commits locally: the factory repo, and one cleanup branch in each repo it removed copies
   from. Push the factory repo and each cleanup branch yourself. With no remote yet, it prints the
   `gh repo create` command to run first.

**Each teammate:**

1. Clone the factory repo into the team folder, plainly or in the bare-clone layout. Either gives
   the same result.
2. Inside it, run `apm install`.
3. Run `/clone-code-repos`. It clones every repo the factory repo points at into the team folder, in
   the bare-clone layout where the pointer says so, and offers to move a copy you already have
   elsewhere.

**Later changes:** rerun `/setup-factory-repo` from inside the factory repo, from any clone or
worktree of it. Its own `apm.yml` declares the skill, so there is nothing to reinstall user-wide. The
rerun refreshes the pointers and moves in anything newly shared.

### Recommended: let setup pick, install and wire

1. Install apm: see its [Get started](https://github.com/microsoft/apm#get-started).
2. Register the katana marketplace:

   ```bash
   apm marketplace add Meito-ai/katana-sdlc-skills --name katana
   ```

3. Install the setup skill. This creates `apm.yml` if your repo has none:

   ```bash
   apm install setup-katana-skills@katana
   ```

   In a repo with no harness folder yet (no `.claude/`, …), apm stops with "No harness detected":
   add `--target claude`, or your harness.

4. In Claude Code, run `/setup-katana-skills`.

It detects the katana skills you already have, offers the rest, installs your picks at the same `ref`,
and writes one `## Katana skills` block into `AGENTS.md`, and into `CLAUDE.md` unless it references
`AGENTS.md` — nothing else. Picking
`bare-clone-workflow` also converts your clone to the bare-clone layout (after asking). Nothing is
committed. Re-run it to add or remove skills.

Without registering the marketplace, one line installs the setup skill at a release tag:

```bash
apm install "Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills#v0.12.1"
```

### By hand

Install each skill you want by name:

```bash
apm install bare-clone-workflow@katana
apm install branch-shutdown@katana
```

`apm marketplace browse katana` lists every skill katana offers. Then run `/setup-katana-skills` to
wire them, or write the wiring yourself.

Skills deploy to `.agents/skills/` and, if you target `claude`, `.claude/skills/`.

To edit `apm.yml` yourself instead, reference each skill by its subpath at a release tag:

```yaml
dependencies:
  apm:
    - git: Meito-ai/katana-sdlc-skills/src/skills/sdlc/utilities/branch-shutdown
      ref: v0.12.1
```

A whole-repo install (`apm install Meito-ai/katana-sdlc-skills`) installs **nothing**: pick the
skills you want explicitly.

### Teammates

Every install pins an exact release tag in `apm.yml`. The marketplace registration lives on your
machine, not in `apm.yml`, so a teammate who clones your repo runs a plain `apm install` and needs
nothing else.

### Upgrade katana

1. Refresh the marketplace:

   ```bash
   apm marketplace update katana
   ```

   apm caches the marketplace file for up to an hour. Without this step the install below picks the
   tag it cached, or stops with "ref changed … may indicate a ref swap attack".

2. Install the newest setup skill:

   ```bash
   apm install setup-katana-skills@katana
   ```

3. Run `/setup-katana-skills` again: it moves every other katana skill to the same tag, keeping each
   `apm.yml` entry's form.
4. Review the diff, then commit `apm.yml` and `apm.lock.yaml` together, so teammates and CI get the
   same pins.

Still "ref changed" after the refresh: add `--accept-ref-change` to the install in step 2, which accepts
the new release once.

To upgrade one skill alone, `apm install <skill>@katana` rewrites its entry at the newest tag.

### Requirements

- **apm 0.39.x**, what CI verifies and what the marketplace install was verified with. The skills
  themselves ask for apm 0.32.0 or later.
- Commit your `apm.lock.yaml` and run `apm install --frozen` in CI, so a new upstream tag can never
  enter a build without a visible lockfile diff.

## Two ways to use katana

The skills under `src/skills/sdlc/` are split by role: multi-step `flows/`, headless `atomic/` skills,
shared tracker `adapters/`, and local git `utilities/`. Which layer you invoke depends on who holds the
gates: you, in your agent session, or an orchestrator of your own.

### Flows, run locally

The skills under `flows/` take an item from an idea or a bug report to a merged PR and a retired branch,
on your machine. Each one chains atomic skills with gates and loops, and stops at a gate to ask you
wherever a decision is yours. With your repo's own process doc on top, they make a lightweight local
factory.

<!-- flows:start -->
- **[`intake`](./src/skills/sdlc/flows/intake)** <!-- stamp: e9e67eccdf4c --> User-invoked (`/intake`). Takes any request, free text,
  an error report or a tracker item, and runs the flow that fits it, so nobody has to pick one: `bug-intake`
  for something broken, `build-up-spec` for an idea, `slice-spec` for an agreed epic, `implement-issue` for a
  ready issue. It answers a question itself, read-only and with citations, and a duplicate gets a comment on
  the original, with a tracker request closed as its duplicate. No gate of its own: a question a skill raises
  is answered with its recommendation, marked provisional, for the next flow's gate to show you.
  `bug-intake`, `build-up-spec` and `slice-spec` take its run folder and its area notes, so none surveys the
  area again.
  Adapted from the `research` stage of `warpdotdev/warp-factory-examples` (MIT). Needs `survey-area`, `check-ready`, `triage-request`, `bug-intake`, `build-up-spec`, `slice-spec`, `implement-issue` and `issue-tracker`.
- **[`build-up-spec`](./src/skills/sdlc/flows/build-up-spec)** <!-- stamp: ee6b95d2ebef --> User-invoked (`/build-up-spec`). Turns an idea, a raw backlog item or
  nothing at all into an epic (a card and its PRD) or an issue one agent session can finish. 👤 You
  answer its questions on the scope and approve one preview before it publishes. It closes a duplicate
  as `bug-intake` does, and takes a run folder from a caller, reusing only what the same inputs would give.
  A published epic that needs no design goes straight to `slice-spec`, without a question. 👤 A feature that needs a UI
  design is labelled `needs-ui-design`, which stops the build, not the slicing; if you decide the work will not be done,
  it posts your reason and closes the item as `wontfix`. Where your team gave a state a board column, it moves
  the item to the column its label names.
  Installs `grilling` from `mattpocock/skills` with it. Needs `survey-area`, `restate-input`, `draft-prd`, `draft-issue`, `outcome-framing`, `wsjf`, `slice-spec` and `issue-tracker`; uses `bug-intake` when installed.
- **[`bug-intake`](./src/skills/sdlc/flows/bug-intake)** <!-- stamp: f984c3183bb8 --> User-invoked (`/bug-intake`). Turns a bug report into a reproduced issue,
  or labels it `needs-info` with triage notes; a duplicate gets a comment on the original and a tracker
  report is closed. 👤 Every missing fact goes into one inquiry, asked of you in the conversation until
  you answer or tell it to proceed; with nobody there it is posted as a comment with `needs-info`. A
  confirmed bug ends with `/implement-issue <id>`, and it takes a run folder from a caller. An answer that confirms
  the behaviour is intended closes the item as `wontfix`, with the reason as a comment. Where your team gave a
  state a board column, it moves the item to the column its label names.
  Adapted from `triage` in `mattpocock/skills` (MIT). Needs `restate-input`, `survey-area`, `reproduce-bug`, `draft-issue`, `wsjf`, `check-ready` and `issue-tracker`; uses `build-up-spec` when installed.
- **[`slice-spec`](./src/skills/sdlc/flows/slice-spec)** <!-- stamp: 7fadf3510f98 --> breaks an epic into issues one agent session
  can finish. 👤 You approve the breakdown, and it publishes without asking again; a ticket that touches the UI of an
  epic that needs a design is labelled `needs-ui-design`. Where your team gave a state a board column, each
  ticket moves to the column its labels name, and the epic to `ready` once its tickets are published.
  Adapted from `to-tickets` in `mattpocock/skills` (MIT). Needs `survey-area`, `draft-slices`, `draft-issue`, `wsjf` and `issue-tracker`.
- **[`implement-issue`](./src/skills/sdlc/flows/implement-issue)** <!-- stamp: ca232740583e --> takes one ready issue to an open PR:
  it settles the design, builds test-first, updates the docs, verifies the change and reviews it in up
  to three rounds of fixes. 👤 You approve a design that was not settled, and any choice a review finding
  needs.
  Adapted from `implement` in `mattpocock/skills` (MIT). Needs `check-ready`, `triage-design`, `draft-design`, `record-adrs`, `build-issue`, `update-docs`, `verify-change`, `review-change`, `address-findings`, `open-pr` and `issue-tracker`; uses `bare-clone-workflow` and `visual-pr` when installed.
<!-- flows:end -->

```mermaid
flowchart TD
  request([Any request]) --> intake[intake]
  idea([Idea, backlog item or nothing]) --> spec[build-up-spec]
  report([Bug report]) --> bug[bug-intake]
  intake -->|bug| bug
  intake -->|feature| spec
  intake -->|slice| slice
  intake -->|ready| impl
  intake -->|answer or duplicate| answered([Answered, or linked to the original])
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

Grey boxes are the [branch-management utilities](#branch-management-for-local-work), for local work only.

Install them with `setup-katana-skills` ([Install](#install)): it also installs the atomic skills each
flow runs, and writes the wiring the flows read, such as your tracker and your checks. Then call a flow
in your agent, such as `/implement-issue <issue>`. [The whole picture](#the-whole-picture) draws every
step inside each flow, with the atomic skills it runs.

### Adapters and local utilities

Three non-flow skills under `src/skills/sdlc/` support local sessions without chaining atomic steps: a
shared tracker adapter library under `adapters/`, and two standalone local git utilities under `utilities/`.

<!-- sdlc-support:start -->
- **[`issue-tracker`](./src/skills/sdlc/adapters/issue-tracker)** <!-- stamp: 3f550ea84233 --> is how every flow reads and writes your
  tracker: Linear, GitHub, Jira, GitLab or one of your own.

#### Branch management, for local work

Two local git utilities look after the branches and worktrees on your machine rather than an item. You run
them yourself, and their confirmations guard against losing work. They work installed alone or as a pair,
and both are repo-agnostic: they detect the default branch and the VS Code workspace file if the repo uses
one, and defer to your `AGENTS.md` for its install command and untracked files.

- **[`bare-clone-workflow`](./src/skills/sdlc/utilities/bare-clone-workflow)** <!-- stamp: a269ee4f50d1 --> keeps one worktree per
  branch in a bare-clone layout: it clones into the layout, converts an existing clone and adds
  worktrees. `implement-issue` uses it when your clone has that layout.
- **[`branch-shutdown`](./src/skills/sdlc/utilities/branch-shutdown)** <!-- stamp: 3532c5c0d06f --> retires a branch after the merge,
  once it has proven the work survives on the default branch. 👤 You confirm the teardown.
<!-- sdlc-support:end -->

### Atomic skills, in your own orchestrator

The skills under `atomic/` each do one step and run unattended: they never ask anyone anything, never
touch your tracker and never call a flow. Your orchestrator chains them, and keeps the gates, loops and
round limits in its own definition. Each one keeps the same contract:

- **Inputs** are explicit. Short-text inputs may be passed inline or as a file path; large or multi-file
  inputs arrive as a path or list of paths. Whatever your tracker holds you fetch and pass directly. A
  missing required input ends `blocked: missing <input>`.
- **Outputs** are inline-first by default, with an optional `output` path when you want the result
  written to disk. Mandatory file or directory ports are reserved for four earned cases: binary/multi-file
  external-tool outputs, script-enforced state machines or CLI file handoffs, cross-session resume or
  parallel fan-out, and oversized payloads. Port-declaring skills write their ports only on `done` (or a
  declared exception) and end `blocked: output overwrites <input>` when a port matches an input path.
- **Results**: its reply ends on the last line with exactly one of `done` (or `done: <output path or URL>`),
  `decision needed` (the reply ends with an `Options:` line, a `Recommendation:` line and
  `decision needed: <question>`: take it to a person, add the answer to the skill's `decisions` input as a
  `<question> -> <answer> (<who answered>)` line, then run the skill again), or `blocked: <reason>`.
  Route on it.
- **Context load**: helper skills invoked only by flows or orchestrators set `disable-model-invocation: true`
  so they do not spend permanent always-on context window budget; standalone skills (`review-change`,
  `verify-change`, `visual-pr`, `wsjf`, `outcome-framing`) remain model-invoked.

The table below is the **factory set**: the skills an orchestrator may load. Every other skill stays
local-only, because it asks you something, talks to a tracker directly, or sets up your machine: the flows
(`intake`, `build-up-spec`, `bug-intake`, `slice-spec`, `implement-issue`), the tracker adapter
(`issue-tracker`), the local git utilities (`bare-clone-workflow`, `branch-shutdown`), the setup skills
(`setup-katana-skills`, `setup-factory-repo`, `clone-code-repos`) and `paas-pulumi-infra-setup`. `bare-clone-workflow` and
`branch-shutdown` have no place in an orchestrator: it creates and retires its own branches and
workspaces. [Calling atomic skills from another orchestrator](#calling-atomic-skills-from-another-orchestrator)
says how to bind them. `verify-change` reads its commands from your repo's katana block (`Checks:`, and `Mutation:` and
`E2E:` when present), which `setup-katana-skills` writes. A skill that runs another (its row below says `Needs`) expects that one installed too. Called directly in your agent, an atomic
skill still works: the agent shows you its `decision needed` and runs it again with your answer.

**Bold** inputs and ports are required, the rest optional. Every skill can also end
`blocked: missing <input>`, and skills with required file/directory ports can end
`blocked: output overwrites <input>`; the Results column gives its other results.

<!-- atomic-contracts:start -->
| Skill | Inputs | Outputs | Results | Needs, installs and credit |
|---|---|---|---|---|
| [`restate-input`](./src/skills/sdlc/atomic/restate-input) <!-- stamp: dec66a27364a --> | **`input`**, **`kind`** (`idea` or `bug`); `sources`, `area-notes` | **`output`**: the restatement | `done: <output>` · `blocked: not a feature`, `not a bug`, `kind is malformed` | Adapted from `triage` in `mattpocock/skills` (MIT) |
| [`survey-area`](./src/skills/sdlc/atomic/survey-area) <!-- stamp: 90f6b69207e1 --> | **`item`**; `knowledge-base`, `expected` | **`output`**: the area notes | `done: <output>` · `blocked`: an empty `item` | Adapted from `triage` in `mattpocock/skills` (MIT) |
| [`reproduce-bug`](./src/skills/sdlc/atomic/reproduce-bug) <!-- stamp: af893306a61a --> | **`restatement`**; `area-notes`, `decisions` | **`output`**: the report, its first line the outcome; **`triage-notes`**: written when the bug is not confirmed | `done: <output>`, whatever the outcome · `blocked: decisions is malformed` | Adapted from `triage` in `mattpocock/skills` (MIT) |
| [`draft-prd`](./src/skills/sdlc/atomic/draft-prd) <!-- stamp: 5406d1401391 --> | **`decisions`**; `area-notes`, `restatement`, `sources`, `current-card`, `current-prd`, `adrs`, `deferred`, `type`, `epic-label`, `current-labels`, `available-labels`, `label-map` | **`output`**: the card; **`prd`**: the PRD; `design` (a directory), `labels`, `report` | `done: <output>` · `decision needed`: the formal-model question · `blocked: missing design`, `decisions is malformed`, `draft-design: <reason>` | Needs `draft-design` |
| [`draft-issue`](./src/skills/sdlc/atomic/draft-issue) <!-- stamp: 1236a548d8ad --> | **`decisions`**; `area-notes`, `restatement`, `reproduction`, `triage-notes`, `slice`, `prd`, `links`, `current`, `sources`, `adrs`, `deferred`, `type`, `current-labels`, `available-labels`, `label-map` | **`output`**: the issue; `design` (a directory), `labels`, `report` | `done: <output>` · `decision needed`: a bug between two severities, or the formal-model question · `blocked: missing design`, `decisions is malformed`, `reproduction and slice both passed`, `draft-design: <reason>` | Needs `draft-design` |
| [`draft-slices`](./src/skills/sdlc/atomic/draft-slices) <!-- stamp: 2bc8a7c34a8a --> | **`card`**; `prd`, `children`, `area-notes`, `decisions` | **`output`**: the breakdown and its coverage | `done: <output>` · `blocked: decisions is malformed` | Adapted from `to-tickets` in `mattpocock/skills` (MIT) |
| [`draft-design`](./src/skills/sdlc/atomic/draft-design) <!-- stamp: 71208f8950f8 --> | **`item`**; `level`, `prd`, `area-notes`, `adrs`, `decisions`, `tool` | **`output`**: the design draft, open choices included; `model` (a directory) | `done: <output>` · `decision needed`: whether to generate a formal model · `blocked: missing model`, `decisions is malformed`, `missing codebase-design`, `missing formal-model`, `formal-model: <reason>` | Needs `formal-model`. Installs `codebase-design` from `mattpocock/skills` with it |
| [`formal-model`](./src/skills/sdlc/atomic/formal-model) <!-- stamp: 8205a0a7e755 --> | **`item`**; `area-notes`, `tool` | **`output`**: the report; **`model`** (a directory): the model's files | `done: <output>`, whether the check passes or not · `blocked: no checker for <tool>` | None |
| [`outcome-framing`](./src/skills/sdlc/atomic/outcome-framing) <!-- stamp: 11765b82f5c1 --> | **`epic`**; `decisions` | **`output`**: the framed title and card, with what changed | `done: <output>` · `decision needed`: a type or a beneficiary the epic leaves open · `blocked`: an empty `epic`, `decisions is malformed` | None |
| [`wsjf`](./src/skills/sdlc/atomic/wsjf) <!-- stamp: d7569421062c --> | **`targets`**, **`level`**, **`reference-items`**, **`today`**; `overrides` | **`output`**: each target's scores, rank and block, and the problems found | `done: <output>` · `blocked: missing reference items`, `<input> is malformed: <why>` | None |
| [`check-ready`](./src/skills/sdlc/atomic/check-ready) <!-- stamp: 57f44b3f2fe0 --> | **`item`**; `prd`, `blockers`, `ignore-blockers`, `label-map`, `decisions`, `area-notes`, `reproduction` | **`output`**: the readiness report | `done: <output>`, its first line `ready: issue`, `ready: epic-as-issue` or `ready: trivial`; for a bug, then `Spec review: required (<reasons>)` or `not required` · `blocked: slice first`, `needs spec`, `needs reproduction`, `open blocker <id>`, `placeholder in criteria`, `needs-info`, `needs ui design`, `unconfirmed current behaviour`, `decisions is malformed` | None |
| [`triage-design`](./src/skills/sdlc/atomic/triage-design) <!-- stamp: 114ccde88c11 --> | **`issue`**; `prd`, `adrs`, `label-map` | **`output`**: `Design: settled` or `Design: needed`, with the reason | `done: <output>` | None |
| [`triage-request`](./src/skills/sdlc/atomic/triage-request) <!-- stamp: 2292f32f4486 --> | **`input`**, **`origin`** (`text`, `report` or `tracker`); `candidates`, `readiness`, `area-notes`, `decisions` | **`output`**: the `Route:`, `Goal:`, `Next:`, `Kind:`, `Duplicate of:`, `Readiness:` and `Tracker search:` lines, then the evidence, naming the decision-table row that decided | `done: <output>`, its first line `Route: answer`, `bug`, `feature`, `slice`, `ready` or `duplicate` · `decision needed`: whether the requester wants an answer or a change, or whether the request is a bug or a feature · `blocked: origin is malformed`, `decisions is malformed`, `item is closed`, `no open child`, `needs ui design`, `open blocker <id>` | Adapted from `triage` in `mattpocock/skills` (MIT) |
| [`record-adrs`](./src/skills/sdlc/atomic/record-adrs) <!-- stamp: c8c88378ac9f --> | **`conventions`**; `approved`, `issue`, `prd` | **`output`**: the ADRs committed, or `none` | `done: <output>` · `blocked: uncommitted changes` | None |
| [`build-issue`](./src/skills/sdlc/atomic/build-issue) <!-- stamp: 4d6c07753a79 --> | **`issue`**, **`checks`**; `prd`, `design`, `adrs`, `verification`, `decisions` | **`output`**: the build report, each criterion with its test | `done: <output>` · `decision needed`: a seam, a decision or a contradiction the design does not hold · `blocked: missing <skill>`, `decisions is malformed`, `uncommitted changes`, `checks fail: <check>` | Adapted from `implement` in `mattpocock/skills` (MIT). Installs `tdd` and `diagnosing-bugs` from `mattpocock/skills` with it |
| [`update-docs`](./src/skills/sdlc/atomic/update-docs) <!-- stamp: 7a2d3862dfe7 --> | **`knowledge-base`**, **`base`**; `issue` | **`output`**: the docs updated, or `none` | `done: <output>` · `blocked: uncommitted changes` | None |
| [`verify-change`](./src/skills/sdlc/atomic/verify-change) <!-- stamp: 0f542584a0c3 --> | **`criteria`**; `base` | **`output`**: the report, stamped with its commit; `evidence` (a directory): passing it turns e2e evidence on | `done: <output>`, even when a check fails · `blocked: missing Checks line`, `uncommitted changes` | None |
| [`review-change`](./src/skills/sdlc/atomic/review-change) <!-- stamp: a0f73d43b4cf --> | **`base`**, **`verification`**; `since`, `ledger`, `issue`, `prd`, `adrs`, `standards` | **`output`**: the findings ledger, opening with an `Outcome:` line (`accepted`, `revision needed` or `decision needed`) a caller routes on | `done: <output>` · `blocked: needs sub-agents`, `verification is stale`, `since is not in history`, `uncommitted changes`, `no changes`, `malformed ledger` (a bad block, or an outcome that disagrees with the findings) | Adapted from `code-review` in `mattpocock/skills` (MIT), and from the `code-review` plugin (Apache-2.0) and `security-review` (MIT) of Anthropic |
| [`address-findings`](./src/skills/sdlc/atomic/address-findings) <!-- stamp: 6ee46a8b0636 --> | **`ledger`**; `issue`, `adrs`, `checks`, `standards` | **`output`**: the addressed ledger | `done: <output>` · `blocked: malformed ledger` (a bad block, or an outcome that disagrees with the findings), `uncommitted changes` | Needs `review-change` |
| [`open-pr`](./src/skills/sdlc/atomic/open-pr) <!-- stamp: 984c558198ac --> | **`base`**, **`title`**, **`ledger`**, **`verification`**; `closing-reference`, `triage-line`, `design`, `footer`, `evidence`, `describe-only` (`yes` writes the description and opens no PR) | **`output`**: the description, written on `blocked` too when no PR could be opened | `done: <PR url>` (`done: <output>` with `describe-only`) · `blocked: no PR on <host>`, `missing gh`, `missing glab` (not with `describe-only`), `<command> failed: <output>`, `missing review-change`, `visual-pr: <reason>` | Needs `review-change`; runs `visual-pr` on a GitHub PR |
| [`visual-pr`](./src/skills/sdlc/atomic/visual-pr) <!-- stamp: d144dead02ff --> | `pr` | `output`: a description file the block goes into, with no PR read or changed | `done: <PR url>` (`done: <output>` with `output`) · `blocked: missing content`, `missing pull request`, a head that is not the PR head, or a broken marker | Inspired by the [`pr` skill](https://github.com/mattpocock/skills/tree/v1.3.1/skills/engineering/pr) in `mattpocock/skills` (MIT). GitHub only; needs `gh` (not with `output`) and Node.js >= 20 on the machine, but not a Node repo. A bundled Claude Code hook flags a description left stale by a push |
<!-- atomic-contracts:end -->

### Calling atomic skills from another orchestrator

An orchestrator is whatever runs the skills and holds the gates: one of your own runners, or a pipeline of
stages. A **stage** here is a stretch of its chain between two gates. These rules bind the factory set
to any of them, and name none.

- **Binding.** Pick a run folder `<run>` outside the working tree, such as
  `$TMPDIR/katana/<work item key>/`. Unless you name another path, every input and port binds by name: a
  file to `<run>/<name>.md`, a directory to `<run>/<name>/`, and `output` to `<run>/<skill>.md`, ending
  `.json` for a JSON file. A skill run once per round or per ticket adds `-<n>` to each of its ports, as in
  `<run>/review-change-<n>.md`. Pass an optional input when its file exists, an optional port only when
  you want it, and every path explicitly. An input that reads another skill's output takes that skill's
  file: `area-notes` is `<run>/survey-area.md`. Fetch whatever your tracker holds and write it unchanged to
  its file.
- **Reading the result.** The last line of the reply, and nothing above it: exactly one of
  `done: <output path or URL>`, `decision needed: <question>` or `blocked: <reason>`. Report that line
  unchanged. On `decision needed`, the `Options:` and `Recommendation:` lines just above it are what a
  person needs to answer.
- **Routes.** `done` goes on to the next step. `decision needed` goes to a gate, where a person answers,
  and then the same skill runs again. `blocked` stops the run and reports its reason.
- **Answers.** Add each answer to the skill's `decisions` file as one
  `<question> -> <answer> (<who answered>)` line, naming the person who answered. The last line for a
  question holds, and a `(provisional)` line holds only until a person answers. No other input carries an
  answer. A line of another shape ends the skill `blocked: decisions is malformed`.
- **What crosses a stage.** A file left in a stage's run folder is not a saved result, so publish what
  people read and regenerate the rest. Routing values (the result line, `check-ready`'s first line,
  `triage-design`'s verdict) cross as your stage's outputs, not as files.
  - The issue, with its card, PRD and approved design: as the tracker stores it.
  - The decisions file: one fenced block, with or without a language tag, in one issue comment, edited in
    place.
  - A reproduction report: an issue comment.
  - The findings ledger: one PR comment, verbatim, edited each round.

  A tracker may escape Markdown, and the skills that read these accept a backslash before a punctuation
  mark. An output that comes back wrapped, cut or reformatted ends the skill `blocked: <input> is
  malformed`. The restatement, area notes, formal-model report, verification report and build report
  cross nowhere: re-entry regenerates them.
- **Re-entry.** After a gate, restart the stage's chain from the top. Fetch the inputs and the published
  decisions file again, skip each skill whose output is still in the run folder, and run the rest. A skill
  that ended `decision needed` wrote no port, so it runs again with the answer. Code comes back with the
  branch.
- **Also.** To describe a change without touching its PR, pass `describe-only: yes` to `open-pr` (or
  `output` to `visual-pr`): the description goes to its `output` port and the PR stays unchanged, with no
  `gh` or `glab` needed. Post it with your own forge tools. `review-change` ends `done` however the review
  went; route on the `Outcome:` line its ledger opens with: `accepted`, `revision needed` (run
  `address-findings`, verify, review again) or `decision needed` (a gate for the findings that need a
  choice).

#### Worked example: a Warp build stage

A Warp factory's blueprint stage builds an issue and verifies it. Katana ships no blueprint: the stage
prompt, its routes and the skill reference files live in the factory repo, which installs the factory set
with `setup-katana-skills`. Each run starts in a fresh container.

1. **Enter.** Set `<run>` to `$TMPDIR/katana/<work item key>/`. Through Warp's integration skills, fetch the
   issue into `<run>/issue.md` and the decisions comment into `<run>/decisions.md`, both unchanged.
2. **Chain.** Run `build-issue`, then `verify-change`, binding their files as above. `build-issue`
   commits to the branch, and the stage pushes it.
3. **Report.** The stage reports `result`, the result line of the skill that ended the chain, unchanged,
   and `detail`, the options and the recommendation of a `decision needed`.
4. **Route.** `done` goes to the next stage, review. `decision needed` goes to a gate: the foreman puts
   the question to a person, the stage appends the answer to `<run>/decisions.md` with their handle as
   who answered, publishes the file to the issue comment in place, and the same stage runs again.
   `blocked` goes to `end`, and the foreman reports the reason.
5. **Re-enter.** The stage restarts at step 1 and, in a fresh container, finds no run folder: it fetches
   the issue and the published decisions again, and `build-issue` resumes from its answer. Within the
   worker's idle window the folder may survive, and each skill whose output is still there is skipped.

The review stage after it posts the ledger as one PR comment and maps its `Outcome:` to Warp's review
verdict: `accepted`, `revision_needed` for `revision needed`, and `human_decision_needed` for
`decision needed`. The stage asks `open-pr` for the description only and opens or updates the PR with
Warp's GitHub tools.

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
  request([Any request]) --> triageSurvey

  subgraph intake [intake]
    triageSurvey[survey-area] --> triageCheck[check-ready]
    triageCheck --> triageRequest[triage-request]
    triageRequest --> route{{Route?}}:::check
    route -->|answer| answerStep[Answer step: read-only, cited]
    answerStep --> changeNeeded{{Change needed?}}:::check
    route -->|duplicate: comment on the original, close the input| duplicated([Run stops: the original and the closed input are linked])
  end

  changeNeeded -->|no| answered([Answered, nothing built])
  changeNeeded -->|yes: once, with the findings| retriage([triage-request runs again])
  route -->|bug| bugRestate
  route -->|feature| specSurvey
  route -->|slice| designed
  route -->|ready| checkReady

  subgraph spec [build-up-spec]
    specSurvey[survey-area] --> specRestate[restate-input]
    specSurvey -->|duplicate: comment on the original, close the input| specDuplicate([Run stops: the original and the closed input are linked])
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
    bugSurvey -->|duplicate: comment on the original, close the report| duplicate([Run stops: the original and the closed report are linked])
    repro -->|confirmed| bugDraft[draft-issue]
    bugDraft --> bugWsjf[wsjf]
    bugWsjf --> bugCheck[check-ready]
    bugCheck --> specReview{{Spec review?}}:::check
    specReview -->|required, placeholder or unconfirmed| bugInquiry{👤 Inquiry: asked of the caller, or posted as needs-info}:::human
    repro -->|insufficient detail| bugUnconfirmed[draft-issue]
    repro -->|failed| bugUnconfirmed
    bugUnconfirmed --> bugInquiry
  end

  specPublish -->|needs-tech-design| redesign([An engineer reruns build-up-spec on it])
  bugInquiry -->|posted: needs-info| awaitReply([bug-intake resumes once someone answers])
  bugInquiry -->|answered by the caller| rerun([bug-intake runs again from the reproduction])

  subgraph slice [slice-spec]
    designed{{Design agreed?}}:::check -->|yes| sliceSurvey[survey-area]
    sliceSurvey --> draftSlices[draft-slices]
    draftSlices --> breakdown{👤 Approve the breakdown?}:::human
    breakdown --> sliceDraft[draft-issue]
    sliceDraft --> sliceWsjf[wsjf]
    sliceWsjf --> slicePublish(Tickets published without a preview: the report lists needs-info tickets, grounding fixes and the WSJF ranking):::record
  end

  specPublish -->|epic, not needs-tech-design: sliced without asking| designed
  designed -->|needs-tech-design| redesign

  trackerSkill[issue-tracker] --> backlog[(Tracker: Linear, GitHub, Jira, GitLab or your own)]
  specPublish -->|issue: ready-for-agent or needs-info| trackerSkill
  specReview -->|not required: ready-for-agent| trackerSkill
  bugInquiry -->|posted: needs-info| trackerSkill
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

## Other skills

Four skills sit outside the SDLC flow.

<!-- other-skills:start -->
- **[`setup-katana-skills`](./src/skills/setup-katana-skills)** <!-- stamp: 1eb27868a408 --> User-invoked (`/setup-katana-skills`).
  Picks which katana skills this repo uses, installs them with apm and wires each into `AGENTS.md` /
  `CLAUDE.md`: the tracker (checked before it is recorded), which katana states get a board column, the
  knowledge base and the checks. Picking
  `bare-clone-workflow` also converts the clone to the bare-clone layout, after asking.
- **[`paas-pulumi-infra-setup`](./src/skills/paas/paas-pulumi-infra-setup)** <!-- stamp: fcb68b4cdeec --> User-invoked
  (`/paas-pulumi-infra-setup`). Interviews you and scaffolds the infra layer of a home-grown PaaS with
  Pulumi in TypeScript: server groups, private network, firewalls and static IPs on one of ten providers,
  with stacks, unit tests, an optional CI workflow and a runbook. Node.js repos; never deploys. Installs
  `pulumi-overview`, `pulumi-best-practices` and `pulumi-component` from `pulumi/agent-skills` with it.
- **[`setup-factory-repo`](./src/skills/setup-factory-repo)** <!-- stamp: c2f61493ae1a --> User-invoked
  (`/setup-factory-repo`). Run first from the folder holding a team's repos, then from inside the
  factory repo: inventories them, settles every decision with you in numbered rounds, then moves shared skills
  and docs into one factory repo, removing the copies from each child repo on its own branch and
  committing both locally. Never pushes. Implements
  the "Home Repo" pattern from [aihero.dev/the-home-repo-pattern](https://www.aihero.dev/the-home-repo-pattern),
  under this repo's own name for it. Its question rounds are adapted from `grilling` in
  [`mattpocock/skills`](https://github.com/mattpocock/skills) (MIT). Needs nothing else installed.
- **[`clone-code-repos`](./src/skills/clone-code-repos)** <!-- stamp: d71464e947ec --> User-invoked
  (`/clone-code-repos`). Run from a freshly cloned factory repo: reads its repo pointers and places
  every repo beside it, cloning the missing ones and offering to move or re-clone any found elsewhere.
  Never pulls, pushes or deletes. Implements the "Home Repo" pattern from
  [aihero.dev/the-home-repo-pattern](https://www.aihero.dev/the-home-repo-pattern), under this repo's
  own name for it. Its question rounds are adapted from `grilling` in
  [`mattpocock/skills`](https://github.com/mattpocock/skills) (MIT). Needs nothing else installed.
<!-- other-skills:end -->

> Some skills declare upstream dependencies (e.g. on
> [`mattpocock/skills`](https://github.com/mattpocock/skills)). APM installs those transitively, but
> **a pin you already have for the same upstream repo wins silently** — so each skill also states
> its requirement in prose at the top of its own `SKILL.md`. Read it if a skill misbehaves.

### Factory repo: one home for a team's repos

Moved to [Install](#starting-a-team-the-factory-repo).

## Contributing

See [AGENTS.md](./AGENTS.md) — it documents the repo layout, the two non-obvious ways a skill can
silently fail to publish, and the release flow. In short:

```bash
mkdir -p src/skills/<category>/<name>
$EDITOR src/skills/<category>/<name>/SKILL.md
$EDITOR apm.yml             # add: - ./src/skills/<category>/<name>   (so it loads locally)
npm run validate-skills     # catches frontmatter + wiring mistakes CI would reject
apm install                 # deploy locally and try it
$EDITOR README.md           # its entry, and its place in the flow
npm run readme:stamp        # the check CI and the Stop hook run
npm run changeset           # describe the change
```

## License

[MIT](./LICENSE)
