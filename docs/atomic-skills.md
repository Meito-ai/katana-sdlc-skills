# Atomic skill contracts

[Skills catalog](../README.md#skills-catalog) · [Orchestration](./orchestration.md)

An atomic skill performs one step. The caller supplies the inputs, stores results, resolves questions
and decides whether to continue. Each heading links to the shipped skill for file formats and examples.

- **Bold names** are always required. Other inputs and paths are optional unless a condition below applies.
  Text can travel inline or as a file path. Supply paths for files, directories and lists of files.
- Read the **last line** first. `done` returns inline, `done: <output>` names a file, and PR operations
  can return a URL. Check the report itself before advancing. Even failed reproduction and verification
  checks can end in `done`.
- A `decision needed` result ends with `Options:`, `Recommendation:` and `decision needed:` lines in that order.
  Pass the answer through `decisions` and rerun. Only the entries with a **Decision** below can ask.
  Use one `<question> -> <answer> (<who answered>)` per line. The last answer holds, with
  `(provisional)` yielding to a person. The reader unwraps one code fence and removes backslashes
  before punctuation. Other nonblank lines give `blocked: decisions is malformed`.
- A missing or unreadable requirement gives `blocked: missing <input>`. Use fresh destinations
  distinct from inputs to avoid `blocked: output overwrites <input>`. Expect writes on success only,
  with the description exception under [open-pr](#open-pr). **Blocked** lists further reasons
  following `blocked:`. A skill can leave commits even when it has no report yet.
- Install named Katana dependencies alongside the skill. APM brings in declared upstream dependencies,
  but a pin already in the project can override the requested version and selection.

**Find a step**

- [Resolve the workspace](#resolve-workspace) · [Survey](#survey-area) · [Triage](#triage-request) · [Reproduce](#reproduce-bug) · [Check readiness](#check-ready)
- [Draft spec](#draft-spec) · [Assess design](#triage-tech-design) · [Draft design](#draft-design) · [Frame outcomes](#outcome-framing) · [Rank](#wsjf) · [Slice](#draft-slices)
- [Build](#build-issue) · [Check](#check-change) · [Verify behavior](#verify-behavior) · [Verify in one call](#verify-change) · [Maintain the map](#maintain-verification-map) · [Review](#review-change) · [Address findings](#address-findings)
- [Open a PR](#open-pr) · [Add a visual](#visual-pr)

<!-- atomic-contracts:start -->

## [`resolve-workspace`](../src/skills/sdlc/atomic/resolve-workspace)
<!-- stamp: a9f8db6f8157 -->

- **Inputs** · All optional. `home` is the repo to start from: a plain clone, a bare-clone container
  or any of its worktrees (default: the current repository). It is a factory workspace when its
  `AGENTS.md` has the `<!-- factory-repo:start -->` block, whatever its directory is called, and a
  single workspace otherwise. Pass the work `item` (an idea, issue, PRD, bug restatement or report)
  for roles, and a recorded `## Repository scope` section as `scope` to keep the roles already
  decided. With neither, every linked repo is `unrelated`. `decisions` settles an open role.
- **What it does** · Runs its bundled inventory to read the `## Other Repos` pointers, direct and in
  linked area files, and finds each repo on disk in either layout: its checkout is the worktree on the
  default branch, and a repo with none there, a plain clone on another branch included, is read at
  that branch's committed files. The factory repo is read in the worktree the run starts from. It reads the factory repo's knowledge base, shared
  standards, accepted ADRs and `Verification:` map, then each available repo's instructions, local
  standards, ADRs and commands (lint, typecheck, build, test, single test, end-to-end, mutation)
  from its instructions, CI and manifests, each with its source. A linked repo needs no Katana
  install. It never fetches, runs a command or writes into a checkout.
- **Output** · Workspace bindings, inline: a header (`Workspace:`, `Team folder:`, `Fetched: no`,
  shared `Knowledge base:`, `Standards:`, `ADRs:`, `Map:` and `Blocking:`, the unavailable targets),
  then one `## <name>` section per repo with `Role:` (`home`, `target`, `dependency` or
  `unrelated`), `Evidence:` (`registry`, `item`, `code`, `map`, `scope` or `decision` facts),
  `Path:`, `Checkout:`, `Worktrees:`, `Default branch:`, `Available:` and the repo's own facts. An
  unavailable repo gets `Effect:`: `blocks implementation` for a target, `evidence gap` for a
  dependency, `none` for an unrelated repo; the run still ends `done`. Supply `output` to also save
  the bindings and receive `done: <output>`.
- **Your own bindings** · A caller may skip this skill and pass equivalent bindings to a skill that
  takes `workspace`. Only `Workspace:` and, per repo, `## <name>`, `Role:` and `Checkout:` or
  `Path:` are required, plus `Evidence:` on each target and dependency. Absent lines are unknown,
  not errors. No factory repo, marker or Katana install is needed, and a skill given bindings never
  reads `## Other Repos` itself.
- **Decision** · Use the exact question `Is <name> a change target of this item?` as the key in
  `decisions`, answered `target`, `dependency` or `unrelated`. One open role per run.
- **Blocked** · `missing home`, `decisions is malformed` or `output overwrites <input>`.

## [`survey-area`](../src/skills/sdlc/atomic/survey-area)
<!-- stamp: ef00978b9d5c -->

- **Inputs** · Pass the **`item`** with its context. Supply a `knowledge-base` file or directory
  for vocabulary and decisions, and `expected` to search for existing behavior. Supply a
  `verification-map` path (resolved by the caller) to read the verification pack. Supply `workspace`,
  the bindings `resolve-workspace` returned or ones written in its format, to read each target and
  dependency repo at its checkout; the skill then never reads the factory repo's registry.
- **Output** · Area notes identify relevant code, tests, decisions and possible preparatory changes.
  With a multi-repo `workspace`, files are named `<repo>:<path>` and a `## Repository scope` table lists
  each target and dependency with its evidence and ADRs. The skill may add a dependency the code shows,
  never a target: a possible new target is an `open:` line for the caller to settle.
  With a pack, a `## Verification map` section cites the relevant feature IDs, their entry points and
  testing seams, or says none is relevant; an unreadable pack is noted, not blocked on.
  When the item cites a workflow, product or implementation as a model, a `## Reference behaviour`
  section records, from its primary documentation or source, what it does, what needs configuration,
  what fits, what conflicts and what stays unverified; a missing local install never proves a
  capability absent.
  They return inline with `done`. Supply `output` to also save them and receive `done: <output>`.
- **Blocked** · An empty `item`.
- **Credit** · Adapted from `triage` in `mattpocock/skills` (MIT).

## [`triage-request`](../src/skills/sdlc/atomic/triage-request)
<!-- stamp: edaafdbedd45 -->

- **Inputs** · Supply **`input`** and **`origin`** (`text`, `report` or `tracker`). Pass `candidates`
  with id, title, state and body. An empty list means the search found none. Omit it when no search
  ran. Include `readiness` (report or blocked line), `area-notes` and `decisions` when available.
- **Output** · The inline report starts with `Route:` (`answer`, `bug`, `feature`, `slice`, `ready`
  or `duplicate`), then `Goal:`, `Next:`, `Kind:`, `Duplicate of:`, `Readiness:`, `Tracker search:`
  and evidence naming the deciding rule. Ends `done`, or `done: <output>` if `output` saves a copy.
- **Decision** · Use the exact question as the key in `decisions`. It is either
  `Does the requester want an answer or a change?` or
  `Does this report something broken or ask for something new?`
- **Blocked** · `origin is malformed`, `item is closed`, `no open child`, `needs ui design`
  or `open blocker <id>`.
- **Credit** · Adapted from `triage` in `mattpocock/skills` (MIT).

## [`reproduce-bug`](../src/skills/sdlc/atomic/reproduce-bug)
<!-- stamp: f497845c5ad8 -->

- **Inputs** · Give a **`restatement`** with steps, expected and actual behavior and environment.
  Add `area-notes` and `decisions` for findings or answers from earlier attempts. With a
  `verification-map` path (resolved by the caller), it reproduces through the matching mapped
  journey: the runbook's launch, doctor, seeding and authentication, then the closest case. With a
  multi-repo `workspace`, it runs in the checkout of the repo where the reported path starts, and only there: a dependency that is not running is an evidence gap in the report.
- **Output** · The inline report starts with `Reproduction: confirmed`, `Reproduction: not run`
  (a required service, account, credential or data set is unreachable, or a mapped journey's step
  cannot run, naming it, the command and the error),
  `Reproduction: failed` (steps ran successfully without the bug) or `Reproduction: insufficient detail`
  (steps could not run). Every non-`confirmed` outcome includes triage notes (`not run` asks nothing
  about the outage and names retry and go-ahead as next steps). Supply `output` for a report copy and
  `triage-notes` for a notes copy when present. A mapped run names `Journey: <feature>/<case>` and
  reports after teardown. With a multi-repo `workspace`, line 2 is `Repository: <name>`. Ends
  `done: <output>` with `output`, otherwise `done`, for every outcome.
- **Credit** · Adapted from `triage` in `mattpocock/skills` (MIT).

## [`check-ready`](../src/skills/sdlc/atomic/check-ready)
<!-- stamp: 52a28a9dd273 -->

- **Inputs** · Pass **`item`** (issue, childless epic or free text), plus any `prd`, `area-notes`,
  `reproduction`, `decisions` and custom `label-map`. List `blockers` one per line as `<id>: open`
  or `<id>: closed`. List accepted exceptions as comma-separated ids in `ignore-blockers`.
- **Output** · Return the report inline with `done` or supply `output` to write it instead and
  receive `done: <output>`. Read it in this order.
  1. `ready: issue`, `ready: epic-as-issue` or `ready: trivial`
  2. `Bug: yes` or `Bug: no`
  3. Only after `Bug: yes`, `Spec review: required (<reasons>)` or `Spec review: not required`
  4. One line giving the reason
- **Blocked** · `slice first (<what makes it too big>)` for an epic or issue one session can't
  finish, `needs spec`, `needs reproduction`, `open blocker <id>`,
  `placeholder in criteria`, `needs-info`, `needs ui design` or `unconfirmed current behaviour`
  (plain `Unconfirmed:` blocks; `Unconfirmed (go-ahead: <who>, <date>):` from a named person is
  buildable).

## [`draft-spec`](../src/skills/sdlc/atomic/draft-spec)
<!-- stamp: 1cbd910a3061 -->

- **Inputs** · Pass **`level`** (`issue` or `epic`) and **`decisions`**. Add `area-notes`,
  `restatement`, supporting file paths in `sources`, an existing card or issue in `current` and
  accepted ADR paths in `adrs`. Set `type` to `product`, `tech` or `compliance` where applicable.
  Pass comma-separated `current-labels` and `available-labels` and custom `label-map` as needed.
- **Issue only** · Supply either `reproduction` for a bug (with `triage-notes` when unconfirmed
  without a named person's go-ahead) or `slice` for an approved child, never both. Bugs take `type` of
  `bug`, slices take none.
  For a child with a parent PRD, supply `parent-prd` and set `links` to `Epic: <link> · Spec: <link>`.
  [Without a PRD](../src/skills/sdlc/flows/slice-spec/no-prd.md), omit `parent-prd`, set `links` to
  `Epic: <link>` and leave `Spec:` and `Covers:` off the ticket.
- **Epic only** · Supply `current-prd` when revising requirements. Set `epic-label` to `no` for a
  native epic type, otherwise it defaults to `yes`.
- **Outputs** · **`output`** holds the issue or epic card. The `prd` file is required for an epic
  and forbidden for an issue. Choose one way to handle design.
  - Pass an approved design draft as `design-context` to reuse it directly.
  - Set `deferred` to `yes` (default `no`) to leave design placeholders.
  - Otherwise supply the `design` directory to request drafting in `design.md` and optional
    `model/` files. Nobody has approved that draft, so each interface and seam it adds ends
    `(agent-chosen; prior art: …)`.

  Merges `## Coupling` and `## Artifact lifecycle` alongside interfaces or implementation decisions and
  omits `## Alternatives`. When `area-notes`, `slice`, `parent-prd`, `current` or `current-prd` carry a
  `## Repository scope`, the item keeps it (after `## Requirements` in a PRD, after
  `## Current behaviour` in an issue): a slice keeps the repos its **Repos** line names with their
  evidence and ADRs, and a new target needs a `decision:` line. A single-repo item has none.
  Pass `available-labels` for inline `Labels:` JSON with additions, removals and missing labels.
  Every wait, timeout, retry limit, failure, interruption and handoff names its way back (who
  continues, what they do, where they re-enter, what carries over) or is marked `(terminal)`; an
  unsettled path leaves a `[add <path> recovery]` placeholder, named in `Report:` with its own recommendation.
  Issue descriptions stand on their own without opening a parent spec: `## What to build` opens with
  the plain-language problem, who is affected and intended outcome before technical details, naming
  affected stages, warning triggers/options/blocking status, concrete order-dependent sequences and
  existing-vs-proposed interfaces only when inputs call for them, while keeping simple standalone
  issues concise.
  Read `Report:` for corrections, gaps and PRD amendments before `done: <output>`.
- **Decision** · Which of two bug severities applies, or should the design have a formal model?
- **Blocked** · `level is malformed`, `missing prd`, `missing design`, `<input> is for level <level>`,
  `reproduction and slice both passed`, `conflicting design inputs`, `invalid design context` or `draft-design: <reason>`.
- **Dependency** · Needs `draft-design` for design work.

## [`triage-tech-design`](../src/skills/sdlc/atomic/triage-tech-design)
<!-- stamp: 99fcb404aff5 -->

- **Inputs** · Supply **`item`** with proposed requirements or an existing issue or epic.
  Add `level` (default `issue`), `prd`, `area-notes`, `adrs` paths, `adr-conventions`,
  `label-map` and `decisions`.
- **Output** · A YAML report gives `verdict` (`significant` or `routine`), `rationale`,
  `significant-decisions` and `routine-choices`. When the change adds or changes a durable artifact,
  it checks the nine lifecycle rows in `lifecycle.md` against code and inputs and includes any
  unanswerable row among the choices judged under the rubric (adding questions, not a new verdict).
  Each significant decision names the significance rubric line it meets (never an artifact-lifecycle
  row name). The default rubric covers a new pattern, library or module boundary, a
  reversed ADR, several defensible alternatives, lasting or hard-to-reverse consequences, effects
  on several teams or modules, a contested trade-off, a constraining commitment, coupling
  into a volatile area and `state interaction` (unsettled ordering, interruption, retries or
  concurrent changes affecting correctness; settled transitions stay routine). Conventions in
  `adr-conventions` replace it when they define significance, while still naming affected operations
  and interaction risk even when they classify a choice as routine.
  The `needs-tech-design` label always adds `requested`. Each routine choice names its reason
  (`existing pattern`, `accepted ADR` or `local and reversible`) and the concrete symbol, route or
  file it follows. Route `significant` to an
  Engineer and draft `routine` without one. Read the report inline before `done` or pass `output`
  to receive `done: <output>`.

## [`draft-design`](../src/skills/sdlc/atomic/draft-design)
<!-- stamp: afdfda2e0875 -->

- **Inputs** · Pass **`item`**, with `level` of `issue` (default) or `epic`. Add `prd`, `area-notes`,
  `adrs` paths, `decisions`, the assessment as `gaps` and modeling `tool` (default TLA+). Add
  `workspace` (bindings from `resolve-workspace` or in its format) for work across repos: interfaces
  and coupling lines are qualified by repo, and a repo the design would change beyond the targets
  appears under `## Open choices`.
- **Output** · The draft opens with `## Callers` (per `callers.md`: the initiating flow, people who
  need the capability on their own and any external orchestrator, what each supplies, resumes and
  owns, and the chosen split between keeping it in the flow, a standalone flow and a headless step),
  then interfaces, `## Coupling` (one line per cross-module integration
  judged by `coupling.md` on strength, distance and volatility, or `none`; critical strong, distant
  and volatile imbalances are revised or listed under `## Open choices`), `## Artifact lifecycle`
  (one nine-row table per added or changed durable artifact per `lifecycle.md`, with unanswerable rows
  written `open: <question>` and also listed under `## Open choices`, or `none` when no durable
  artifact changes), optional `## Alternatives`,
  test boundaries, rollout, new criteria, proposed ADRs (with rejected alternatives as alternatives
  considered) and open choices. When `gaps` holds an unsettled significant decision with two or more
  defensible options, the skill runs at most one DESIGN-IT-TWICE fan-out (three parallel sub-agents,
  or four when the coupling lens applies; sequential in context when sub-agents are unavailable),
  compares them in `## Alternatives` on depth, locality, seam placement and coupling, and recommends
  one (`## Alternatives` is shown at the gate and not saved; omitted when no fan-out runs). Expect
  the draft inline before `done` or pass `output` to receive `done: <output>`. A `yes` model answer
  requires a `model` directory for the formal specification, checker files and `report.md`.
- **Decision** · Generate a formal model of this design? Raised only when a model is necessary: the
  question names the invariant, the mechanism that would enforce it and what ordinary tests and evals
  leave uncertain, and no model answer exists. When the risk is whether an agent follows instructions,
  the skill drafts without a model and asks nothing.
- **Blocked** · `missing model`, `missing codebase-design` or `no checker for <tool>`.
- **Dependency** · Installs `codebase-design` from `mattpocock/skills` at `^1.3.2`. `coupling.md`
  credits Khononov's *Balancing Coupling in Software Design*.

## [`outcome-framing`](../src/skills/sdlc/atomic/outcome-framing)
<!-- stamp: d600d2f94337 -->

- **Inputs** · Pass one **`epic`**, title first and description below, plus any `decisions`.
- **Output** · **`output`** records the type, value level, rewritten title and card, measurable
  outcome and changes. Items below epic level keep their wording and report a skip.
  Both paths end `done: <output>`.
- **Decision** · Which type applies or who benefits? Resolve one choice per run.
- **Blocked** · An empty `epic`.

## [`wsjf`](../src/skills/sdlc/atomic/wsjf)
<!-- stamp: babd31321f18 -->

- **Inputs** · Supply **`level`** (`epic` or `issue`), **`today`** (`YYYY-MM-DD`), **`targets`**
  and **`reference-items`**. The last two are JSON files containing arrays of objects with
  `id`, `title` and `description`. Use open references at the same level. An `overrides` JSON
  file can set `bv`, `rroe`, `tc` or `size` by id.
- **Output** · **`output`** holds JSON scores, ranks, blocks for publication and problems.
  Ends `done: <output>`.
- **Blocked** · `missing reference items` for an absent or empty list, or
  `<input> is malformed: <why>`, including a target that is a task without independent value.

## [`draft-slices`](../src/skills/sdlc/atomic/draft-slices)
<!-- stamp: c59a8595d023 -->

- **Inputs** · Pass the epic **`card`**. Add `prd`, existing `children`, `area-notes` and `decisions`
  (carrying session-only granularity `fine`, `balanced` (default) or `coarse`, an optional positive
  whole-number maximum for new slices or `none`, and merge/split/coverage edits). Without a PRD the
  skill derives provisional requirements from the card.
- **Output** · **`output`** opens with a `Sizing:` header and lists new slices (splitting
  independent behaviours with separate lifecycles and rules while keeping interacting operations
  together to assess ordering, retries and recovery), blocking edges, `Estimated ACs` (flagging 11
  or more with behaviours, one-session verifiability, keep-together vs specific split showing which
  criteria move and why; no warning at 10 or fewer; advisory only) and
  coverage including unchanged existing children (existing children never count against the max-new
  cap). When a requested maximum cannot be met on an initial or revised breakdown without losing
  requirement coverage, one-session verifiability or unchanged existing children, it proposes the
  smallest feasible breakdown and marks `cap-infeasible` with the reason. Uncovered requirements stay
  visible for the caller even on `done: <output>`. When the PRD or area notes carry `## Repository scope`,
  each slice names its `**Repos**` with their roles, and a scope repo no slice touches is listed like
  an uncovered requirement.
- **Blocked** · `missing <input>`, `decisions is malformed`, `invalid sizing in decisions (<detail>)`,
  or `output overwrites <input>`.
- **Credit** · Adapted from `to-tickets` in `mattpocock/skills` (MIT).

## [`build-issue`](../src/skills/sdlc/atomic/build-issue)
<!-- stamp: 97be35928719 -->

- **Inputs** · Supply the approved **`issue`** and **`checks`** (required lint, typecheck, build and test commands, plus
  the single-file test command for development). Add `prd`, `design`, accepted `adrs` paths and `decisions`. An
  `adr-conventions` file enables pre-code ADR commits, including `approved-adrs` and approved
  proposals in the design. A `knowledge-base` path enables post-build docs, compared with `base`
  (default branch if omitted). A `verification-map` path (the caller resolves `Verification:`;
  `none` or absent means no pack) enables pack upkeep with or without a knowledge base: touched
  feature files are updated, a new user-facing feature gets its feature file and index row, the
  copied `check-pack-index.mjs` must add no finding, and an assertion changes only where a criterion
  or decision approves it. Pass a `verification` report path to fix failed checks or demonstrated scenario defects first.
  On a rerun, pass the latest `state-rules` summary to carry its rules forward; it may be the
  rerun's own `output`, which the new report refreshes in place.
  Across repos, pass `checkout` (the target's worktree, where every git command, edit and check runs),
  `repo` (its name, stamped as `Repo:`) and `standards` (a factory repo's shared standards, then the
  target's own conventions). The target needs no katana block: `checks` comes from the caller.
  For a product map in the home repo, a map-only run takes `code-diffs` (inline or a file, one
  `<repo>@<base>..<head>: <path>` line per changed code repo) with `verification-map` and a home
  worktree as `checkout`. It writes no code. Its `scripts/code-diffs.mjs` qualifies every changed
  file as `<repo>:<path>` and lists the features they touch, and the run updates the map against all
  the diffs at once in one map-only commit, or commits nothing when no feature needs updating.
- **Output** · The build report stamps the full clean HEAD SHA, `Repo:` when given and `Worktree:`, and records commands, exit codes, criteria,
  commits, routine choices and **Significant decisions**. Each routine choice is recorded with its prior art as a `Decided:` commit trailer (still naming affected operations and interaction risk when `adr-conventions` classify an order-sensitive choice as routine), so a rerun
  reports earlier ones too. An `(implementer)` answer in `decisions` is recorded the same way, as
  `Decided: <question> -> <answer> (implementer)`, on an empty commit when it changes no code, along
  with structured alternatives, trade-offs, evidence and any optional focused formal model (permitted
  only with a named rule at risk, verification gap and added coverage; skipped when ordinary checks
  suffice; keeping executable sequence tests either way). Returns inline with `done` or writes the report instead
  with `done: <output>` when given `output`. Code and tests, ADRs, documentation and the
  verification pack go into separate commits, the pack's before the final checks, and the report's
  Docs line lists each pack file. When one operation reads state another writes and correctness depends
  on their order, repetition, interruption or recovery, the report's `## State rules` lists each rule
  with its source, operations, shared state, failure and recovery, sequences, paths, test and result,
  and each rule's sequence test sits in the owning repo's normal suite; an end-to-end verification
  scenario never stands in for it. A change with no such operation records `none: <reason>`. Before
  `done`, the bundled `scripts/state-rules.mjs check` validates the summary at HEAD: IDs, sources,
  fields, the test file and name, the result and drift since the summary's commit. It rejects the
  obsolete `Run: e2e` line, reads no verification evidence and runs no tests.
- **Decision** · Which significant choice, design change or unsettled question does the build
  need answered, or what behaviour could not be reproduced when a go-ahead bug's regression test
  passes before any fix? A routine seam the issue doesn't list is decided without asking.
  Significance follows the `adr-conventions` criteria, else the same rubric as
  `triage-tech-design`. Resume from the existing commits after answering.
- **Blocked** · `missing <skill>`, `uncommitted changes`, `checks fail: <check>` or
  `state rules fail: <rule>` (a rule the state-rule check still names); with `code-diffs`,
  `missing verification-map`, `code-diffs is malformed`, `unknown repository <name>` or
  `missing code diff <repo>: <why>`.
- **Dependencies and credit** · Installs `tdd` and `diagnosing-bugs` from `mattpocock/skills`
  at `^1.3.2`. Adapted from `implement` in `mattpocock/skills` (MIT).

## [`check-change`](../src/skills/sdlc/atomic/check-change)
<!-- stamp: a566d5569df0 -->

- **Role** · The implementer's verification step: the scripted work a build owes before an
  independent verifier takes it. Observing the running product belongs to [`verify-behavior`](#verify-behavior).
- **Inputs** · It requires the host's `Checks:`, or `checks` (inline or a file) that win over it, and
  runs any configured `Mutation:` or `mutation` input. `checkout` names the worktree to check
  (default: the current repository), where every git command and check runs, and `repo` the name
  stamped as `Repo:`, so a repo with no katana block can be checked from anywhere; `base` sets the
  mutation diff, defaulting to the repo's default branch. Pass a `checks-report` path to reuse its
  results at clean HEAD, failures included; only missing or stale commands run, and a report stamped
  at another commit or whose run changed the checkout is reused for nothing. With `criteria` (an ID
  such as `AC1` or `AC1 (R10)` per item) and an `evidence` directory, it runs the configured `E2E:`
  command as configured, with its own scenario selection, and records each criterion it covers.
  It drives no map and no product: that is `verify-behavior`'s.
- **Outputs** · Required **`output`** holds the full SHA, `Repo:` when given, the `Worktree:` where
  the commands ran, every check's exit and result, `Checks left changes`, the mutation result and,
  with `evidence`, one `## Evidence` row per covered criterion: `evidence`, `fail` on an observed
  assertion mismatch, or `gap` naming the obstacle (a budget block names the plan's estimate). The
  format is `verification-report.md`, shared with `verify-behavior`. Results including failures and
  gaps end `done: <output>`. No decision result. A caller withholds the verifier's handoff until the
  report is clean and passing at the pinned commit; `implement-issue` checks it with `rounds.mjs ready`.
- **Blocked** · Missing bindings, colliding ports, `evidence` without `criteria`, `missing Checks
  line`, `invalid base <ref>` or `uncommitted changes`.

## [`verify-behavior`](../src/skills/sdlc/atomic/verify-behavior)
<!-- stamp: 837d4f31c86f -->

- **Role** · The independent verifier's step: observes the running product at pinned revisions from
  the inputs alone, never implementer reasoning, and never runs the checks or mutation testing.
- **Inputs** · A criteria run takes **`criteria`** (an ID such as `AC1` or `AC1 (R10)` per item),
  the **`evidence`** directory and `checks-report`: [`check-change`](#check-change)'s report at
  HEAD, whose Checks and Mutation sections it copies verbatim, or `none` when the caller has no
  scripted results. A report from another commit, or whose run changed the checkout, ends
  `checks report is stale` for the caller to repair with `check-change`. `checkout` and `repo` name
  the worktree and the `Repo:` stamp; `base` sets the verification-map regression diff. It reads
  the map by resolving an explicit `verification-map` or the `Verification:` line under `### Implementation`
  in the katana block of `AGENTS.md` / `CLAUDE.md` (absent or `none` leaves no-pack behavior
  unchanged). When a pack resolves, it exercises each user-visible criterion through
  its matching case (falling back to direct or scripted driving when unmatched) and drives affected
  existing feature cases whose entry points, source paths, or shared dependencies the diff touches.
  If a configured pack is unreadable, it records a `gap` row for the missing pack coverage and still
  exercises every criterion via fallback. With a pack at either revision, it also reads the map at
  the merge base and compares the two by feature and case ID (moved or removed files, renamed IDs,
  a disabled pointer, deleted cases, altered assertions), selecting regression cases from the union
  of both maps and widening to the affected surface or full map when impact is uncertain. A removed
  or changed expectation counts as approved only when a `criteria` item or the optional `approvals`
  (approved issue, PRD, ADRs; forbidden with `features`) explicitly authorizes it; otherwise
  the base expectation is exercised, and an undeterminable authorization is a `gap` carrying both
  versions. The base map follows the `Verification:` pointer at the merge base, falling back to
  `verification-map` (or the directory it was renamed from) when the base has no pointer. An
  unreadable base map is a `gap`; a pack new at HEAD states that no baseline exists.
  `previous-evidence` is a prior report path allowed only
  with evidence enabled; rechecks rerun prior failures, gaps, and any case whose expectation,
  recipe, dependencies, relevant code, environment, or artifact changed or cannot be confirmed.
  A feature run (`features`, comma-separated feature IDs or `all`) runs selected verification pack features without `criteria`, scripted checks
  or mutation testing (forbids `criteria`, `checks-report`, `approvals` and `previous-evidence`). It requires a
  readable pack, a nonempty `features` selection, `output` and `evidence`. For a product map, a pack in a
  home repo whose `## Repositories` table lists the code repos it spans, optional `participants`
  (inline or a file, one `<name>@<revision>: <path>` line per repo, with `features` or `handoff`) pins each
  repo: the run drives it from a detached worktree of its own at exactly that revision, checks no
  pinned worktree changed and removes them at teardown. A listed repo with no line, or one that is
  not on disk or cannot start, leaves the cases that need it a `gap` naming the repo and why.
  An integrated run across repos takes `criteria` with `handoff` (a build handoff, without `base`) and
  `participants` (the lines `handoff.mjs resolve` prints on this worker), from a home checkout at the
  handoff's map candidate. It compares the map at its own handed-off base and candidate, selects
  journeys from both versions by every changed repo's diff, qualified as `<repo>:<path>`, and drives
  the combined product from the pinned revisions; with no map it exercises each criterion by
  fallback. A recheck also compares each participant's revision with the previous report.
- **Outputs** · Required **`output`** holds the full SHA, `Repo:` when given, the `Worktree:`, the
  copied scripted results and the observed results. Across repos, the caller joins
  `check-change`'s per-repo reports with this skill's `scripts/handoff.mjs compose` into one build
  handoff (each changed repo's base, head, status and commands, each unchanged repo's revision);
  `handoff.mjs check` rejects it as proof of a clean passing build, naming the repo, when a command failed, tooling left changes, a report is
  stale or ran in another checkout, or a given local checkout sits at another revision. With the
  home's `map` (path, base and candidate) it adds a `## Map` section. On another worker,
  `handoff.mjs resolve --workspace <bindings>` finds each repo's local path, rejects the handoff when
  a target or revision is missing there or a changed repo's recorded commands differ from that
  worker's, prints `participants` lines, and lists an unavailable dependency instead of rejecting.
  Required **`evidence`** holds browser, computer-use
  or equivalent scripted artifacts outside the checkout. Each criterion (`AC<n> (R<m>)` or `AC<n>`)
  or regression case (`Feature: <feature-id>/<case-id>`) is recorded in `## Evidence` (no separate
  features table) as `evidence`, `fail`, `gap`, or `not user-visible`, citing feature/case IDs,
  selection reasons, observed outcomes, artifact or gap reasons, and verified commit (with
  `Verification pack:`, `Base SHA:`, `Map baseline:` and one `Map change:` line per change
  recorded above the table when a pack resolves). Invariant-derived
  criteria cite their property tests or scripted results and never record `evidence` from a bounded
  model result alone. A product map run adds `Map: <pack> at <sha>` and a `## Participants` table
  with every participating code revision, unavailable repos included with their reason; an
  integrated run also gives each repo's role and base, the map's base, and the handoff's checks. Results
  including failures and gaps end `done: <output>`. No decision result.
- **Blocked** · Missing bindings, colliding ports, `invalid mode`, `checks report is stale`,
  `unknown feature <id>`, `participants is malformed`, `unknown participant <name>`,
  `handoff mismatch: <why>`, `invalid base <ref>` or `uncommitted changes`.

## [`verify-change`](../src/skills/sdlc/atomic/verify-change)
<!-- stamp: 82359dd076dd -->

- **Role** · The single-call entry point existing callers keep. It accepts the same `mode`, inputs,
  results and report as before and runs each through the skill that owns the work:

  | Existing call | Runs |
  |---|---|
  | `combined` (default), no `evidence` | `check-change` with `base`, `checks`, `mutation`, `checks-report`, `checkout`, `repo` |
  | `combined` with `evidence` and `criteria` | `check-change` with the same `base`, `checks`, `mutation`, `checks-report`, `checkout` and `repo`, into a `$TMPDIR` report outside every port, then `verify-behavior` with that report |
  | `e2e-only` (`criteria`, `evidence`) | `verify-behavior` with `checks-report` as passed, else `none` |
  | `e2e-only` with `handoff`, `participants` | `verify-behavior` integrated run |
  | `features-only` (`features`, `evidence`) | `verify-behavior` feature run |

  New callers use [`check-change`](#check-change) for the implementer's step and
  [`verify-behavior`](#verify-behavior) for the independent verifier's.
- **Inputs** · `mode` defaults to `combined`; `criteria`, `verification-map`, `approvals`,
  `features`, `base`, `checks-report`, `previous-evidence`, `handoff`, `participants`, `checkout`,
  `repo`, `checks` and `mutation` keep their mode rules. `check-change` gets only its row's bindings,
  never the caller's `evidence` or `criteria`, so a legacy call runs no build-time evals;
  `verify-behavior` gets every one it declares, with the bindings the row sets.
- **Outputs** · Required **`output`** and, in `e2e-only` and `features-only`, **`evidence`**, written
  by the owner in the shared format. When combined mode's checks dirty the checkout, the report gets
  `Evidence: <evidence>` and a `gap` row per criterion instead of a runtime run. Results end `done: <output>`, never on the
  `$TMPDIR` report, which is removed before returning. No decision result.
- **Blocked** · `missing check-change` or `missing verify-behavior`, `invalid mode` by the old mode
  rules (checked first, so `features-only` without `evidence` stays `invalid mode`), missing bindings, colliding ports, or the owner's own `blocked` line unchanged.
- **Dependencies** · Needs `check-change` and `verify-behavior`.

## [`maintain-verification-map`](../src/skills/sdlc/atomic/maintain-verification-map)
<!-- stamp: ca892adbccf6 -->

- **Inputs** · All optional. `verification-map` names the pack directory and wins over the
  `Verification:` line under `### Implementation` in the katana block of `AGENTS.md` /
  `CLAUDE.md`. `surfaces` takes comma-separated surface names or `all` (default); a filtered run
  states its scope and makes no claim about other surfaces. `base` sets where the churn sweep for
  unmapped journeys starts, through its merge base with HEAD, defaulting to the last commit that
  touched the pack. Run it on a clean checkout of the branch the repair should land on: the
  standalone repo or monorepo that holds its pack, or the home repo that holds a product map. For a
  product map, `participants` (one `<name>@<revision>: <path>` line per repo its `## Repositories`
  table lists) pins the code repos; by default each is found through the home repo's
  `## Other Repos`, fetched and pinned at its remote default branch, and one not on disk is
  unpinned with its reason. No code repo checkout is read or changed: code is read at the pinned
  revisions with `git show` and `git grep`, and run from worktrees `verify-behavior` pins.
- **What it does** · Checks the index with the same checker as `verify-behavior`, reviews every
  in-scope feature against the source (one read-only worker per feature when the harness has
  sub-agents, sequentially otherwise, with the same coverage), sweeps recent changes for user
  journeys no case covers, then drives every in-scope case through `verify-behavior`
  as a feature run. Documentation and harness drift is repaired in a detached candidate
  worktree under `$TMPDIR`, scope-checked to the pack, rechecked live and fast-forwarded onto the
  current branch as one commit: in the home repo, for a product map, whose churn sweep also covers
  each pinned repo since the map last changed, as `<repo>:<path>`. The live pass and the recheck
  run at the same pins, and coverage requires each report to name them. Behaviour that contradicts an expectation is a suspected regression:
  reported with its evidence, never repaired, unless a tracked decision record in the repository
  names the new behaviour; then the assertion update is a repair citing that record. It never edits product code or product tests, never pushes and never
  opens a PR.
- **Output** · The report returns inline, and also at an optional `output` path outside the pack
  on `done`. It holds `Outcome:`, the pinned `Commit:`, `Repair:` (the landed SHA or `none`), the
  scope, a row per in-scope feature (source assessment with references, live result per case, route
  attempted, missing prerequisites, artifacts), drift, unmapped journeys with their source entry
  point and proposed case, suspected regressions with evidence, and the live-pass and recheck report
  paths. `done` (or `done: <output>`) carries `Outcome: clean` (complete coverage, nothing to
  repair, no commit) or `Outcome: changed` (one proved pack-only commit). A product map run adds
  `Participants:` to the header. No decision result.
- **Blocked** · With the report and no repair commit: `uncommitted changes`,
  `missing verification-map`, `missing verify-behavior`, `unknown surface <name>`, `no features in scope`,
  `invalid base <ref>`, `output overwrites verification-map`, `participants is malformed`,
  `unknown participant <name>`, `suspected regression`,
  `repair escapes verification-map`, `repair not proved`, `incomplete coverage`, `checkout changed`
  or `live pass blocked: <reason>`. The first that applies is the result line; the report lists the rest.
  `incomplete coverage` also covers a live report that did not pin a participant at its planned
  revision.
- **Dependencies and credit** · Needs `verify-behavior`. Adapted from `maintain-verification-skill`
  in `cursor/plugins` (MIT).

## [`review-change`](../src/skills/sdlc/atomic/review-change)
<!-- stamp: 66cc0126498d -->

- **Inputs** · Supply **`base`** and a **`verification`** report file stamped with `HEAD`.
  Pass `issue` or `prd` for a spec review (skipped without either), and paths to `adrs` and
  `standards` for the standards review. Optionally supply `contracts` inline or by file with named
  repositories and refs. The Correctness axis checks shared contracts and validates incompatibilities.
  Pass `verification-map` (resolved by the caller) to make the pack a standard: the Standards
  reviewer compares it at `base` and `HEAD` and raises an Important finding naming the behaviour and
  its source for a changed user-facing surface whose coverage is missing, stale or weakened without
  an approving criterion, ADR or decision. Pass `state-rules` (one summary per reviewed repo) so the
  Spec and Correctness reviewers compare each rule's operations and sequences with the code and the
  approved sources, reporting omitted sequences and tests that reject valid behaviour; a missing test
  is Important (Standards) only with its named rule and a shown coverage gap. For re-review, supply the previous commit as `since`
  and the previous **addressed** `ledger` file. The ledger is required with `since`; optional `round`
  labels the caller's round in the summary. At `since` equal to `HEAD`, there is no new diff review.
  Open claims, current evidence and cross-repo coverage still get checked; closed entries are preserved.
  `evidence-pending` set to `yes` starts a preliminary review.
- **Preliminary review** · With `evidence-pending: yes`, review starts while runtime evidence is still
  collected at the same pins: `verification` is `check-change`'s report (across repos, the handoff),
  reviewers judge the diff and scripted results, and evidence-dependent claims wait. The ledger is
  stamped `Preliminary: <sha>`, which `ledger.mjs parse` and routing refuse. A reconcile is a re-review
  with `since` at that pin, the preliminary `ledger`, its coverage as `preliminary-coverage` and the
  final report: no diff review, preliminary
  entries carried without new validators, and evidence findings marked `new-evidence` at the same round.
- **Across repos** · For one work item over several repos, pass the build **`handoff`** in place of
  `base`, its integrated report as `verification`, the **`participants`** lines `handoff.mjs resolve`
  printed on this worker, and optional `workspace` bindings. Each changed repo must sit clean at its
  handoff head; the stamp check names any repo the report tested at another revision. A Standards
  reviewer runs per repo, with the shared `standards` and `adrs` plus that repo's own `Instructions`,
  `Standards` and `ADRs`. Spec, Correctness and Security review the diffs together, checking each
  shared contract with every counterpart at its tested revision. Every finding names its owning
  `Repo` and reviewed `Revision`, so the same relative path in two repos gives two findings. For a
  re-review, `since` is the last reviewed handoff.
- **Outputs** · **`output`** is a distinct ledger file. Supply `coverage` for a commit-stamped
  report file covering examined areas and gaps for all four axes and affected cross-repo contracts.
  It gives each pass's count on a line of its own, `Validator dispatches: <n>` and, after a
  reconcile, `Preliminary validator dispatches: <n>`. Coverage is inline when the path is omitted. Both destinations must be distinct
  from each other and every input path. Route on the ledger’s `Outcome:` line.
  Reviewers search the reviewed change for related instances. Duplicate claims and unsupported
  style suggestions are removed before validation. Each confirmed instance keeps its own finding ID,
  location and evidence, including the rule and cause it shares with related IDs.
  A finding needs a decision only for a choice no criterion, accepted ADR or standard settles; a fix
  that follows from one by direct analogy names that rule instead. An open choice gives `decision needed`, any remaining open Important finding gives
  `revision needed` in the absence of a choice, otherwise the result is `accepted`.
  Re-review reports selected axes and reasons, validator counts and new finding origins with support;
  stage durations distinguish measurements, estimates and unavailable values.
  The reply ends `done: <output>` in all three cases.
- **Blocked** · Missing bindings, `output overwrites <input>` (including `coverage`),
  `needs sub-agents`, `uncommitted changes`, `no changes`,
  `since is not in history`, `malformed ledger`, `verification is stale` or, across repos,
  `missing participants` and `<repo> is not at <head>`.
- **Credits** · Adapted from `code-review` in `mattpocock/skills` (MIT), the code review plugin
  in `anthropics/claude-plugins-official` (Apache-2.0) and `anthropics/claude-code-security-review` (MIT).

## [`address-findings`](../src/skills/sdlc/atomic/address-findings)
<!-- stamp: 47bb6acf062c -->

- **Inputs** · Pass the latest review **`ledger`** file. Add `issue`, paths to `adrs` and
  `standards`, and `checks` for the touched code (each applicable command runs in full on the
  uncommitted fix before committing). Omitting checks permits unchecked fix
  commits and records why. Pass `decisions` inline or as a file to settle a flagged finding,
  using its ID at the start of the question and the shared published-Markdown normalization.
  Pass `history` inline or as a file with prior IDs, recorded attempts and any reassessment,
  `cycle` (`1`–`3`) to recover remaining per-class attempts (max 3 per defect class per outer
  cycle across retries, replacement IDs and owning repos), and `start` as the full SHA at the
  start of the current cycle to recover committed fixes on retry.
  For a ledger whose findings name a `Repo`, pass that `repo` and its worktree as `checkout`. Only
  that repo's open findings are addressed, from a checkout at or after each finding's reviewed
  revision. Chain one run per owning repo, each reading the previous output. Pass the current
  `state-rules` summary with `state-rules-output` for its updated copy.
- **Output** · **`output`** must be a separate ledger file. Related IDs may share one tested commit
  per owning repo, with a separate reason for each ID. A failed check keeps that edit uncommitted,
  counts the attempt, rolls back only that uncommitted attempt's edits and retries with a materially
  different in-scope approach while attempts remain (without blocking unrelated passing groups); a
  finding is committed and marked `fixed` only after each applicable supplied check passes in full on
  the uncommitted fix (or with no `checks` supplied)—a partial or post-commit check does not qualify.
  For a rule that depends on earlier operations, the fix extends or adds the rule's sequence test,
  shows it failing at the reviewed revision and passing after the correction, and reruns related
  sequences, so a correction that breaks another path fails the attempt. Reasons name the rule and its
  summary's `Test` reference after the commit, and the updated summary must pass the shared `state-rules.mjs check`.
  The skill updates only status and reason, leaving verdict and round to the reviewer. It decides an
  unsettled choice by the nearest settled rule and records `F<n>: <question> -> <choice>, per <rule> (implementer)`
  in the reason, which the ledger script accepts as settled. When a fix resolves a significant
  in-scope choice, its commit also records `Significant-Decision:`, `Alternatives:`, `Trade-offs:`
  and `Evidence:` trailers alongside `Decided:`. A focused formal model may be added only with a
  named rule at risk, a stated verification gap and added coverage (skipping the model when ordinary
  checks suffice while keeping executable sequence tests in either case), recording `Formal-Model:`,
  `Rule:`, `Failure:`, `Verification-Gap:`, `Model-Advantage:`, `Assumptions:`, `Bounds:`,
  `Results:`, `Limitations:`, `Remaining-Uncertainty:` and `Sequence-Tests:` in the commit message
  and finding reason. A class that exhausts its 3-attempt
  budget or hits an approved-scope conflict (`scope-conflict`) is escalated with its evidence. The
  reply includes per-class attempt records and any `scope-conflict`, and ends `done: <output>` even
  for escalations.
- **Blocked** · Missing or colliding paths, `decisions is malformed`, `malformed ledger`,
  `cycle start is not in checkout history`, `history is malformed`,
  `uncommitted changes`, `state rules fail: <rule>` (the updated summary still fails the state-rule
  check), or, across repos, `missing repo` and `checkout is behind the reviewed revision`.
  A dirty checkout on a recorded resume permits read-only recovery of committed fixes and escalation
  of unfinished IDs.
- **Dependency** · Needs `review-change` for the ledger format.

## [`open-pr`](../src/skills/sdlc/atomic/open-pr)
<!-- stamp: 7f552313d06d -->

- **Inputs** · Pass **`base`**, **`title`**, the last review **`ledger`** file and the final
  **`verification`** report file. Add `closing-reference`, a design or trivial-change
  `triage-line`, any `design` the issue doesn't hold (approved, or decided in the build),
  `significant-decisions` (significant choices and any focused formal model validated on stdin before
  writing `output` and rendered under `## Significant decisions` via
  `scripts/significant-decisions.mjs`, recovered from commits and `ledger` when omitted, omitted
  completely when none exist, and updated in place on refresh without duplicating; stale/missing pins
  or missing fields end `blocked: malformed significant decisions` without rerunning checks), `footer`,
  the verification `evidence` directory and the cross-repo `coverage` report stamped with the
  same SHA as `verification`. `draft` defaults to `no`, which opens a new PR ready for review. Set
  it to `yes` to request a draft. Evidence gaps make a new PR a draft and add
  **🟥 Risk — required verification incomplete** and each unchecked criterion or contract under
  Evidence. To refresh a known PR, such as after a repair, pass its URL as `pr`, the head its
  branch should hold on the code host as `expected-head`, and optionally a `deadline`. For one PR of a work item across repos, pass that repo's worktree as `checkout`
  (every git, `gh`, `glab` and `visual-pr` command runs there) and the shared `## Work item` section
  as `related`, which lists the sibling PRs, tested revisions and combined outcome. Each
  `(implementer)` decision, from a `Decided:` line in `design` or a ledger reason, is listed with
  the settled decisions and the rule it followed, as a fact of the change rather than a question.
- **Publish** · The default `describe-only` value is `no`. The skill writes the description to
  **`output`** and settles the destination before pushing: the code host, its CLI, `visual-pr` on
  GitHub and any open PR of the branch, which it refreshes rather than opening another. It then
  pushes and opens a GitHub PR via `gh` or a GitLab merge request via `glab`, or refreshes the open
  one. A refresh keeps the PR's review status, whatever the evidence or CI says. Before each write
  to a PR it refreshes (the push, the description and the visual block), `scripts/guard.mjs`
  confirms the PR is origin's, still open and on this branch, that the PR and origin's branch are at
  the expected head and that the deadline has not passed. So a refresh never replaces the PR or
  recreates a deleted branch. On GitHub it then runs `visual-pr`, stamped with the pushed commit.
  GitLab keeps the plain description. Returns `done: <PR or merge request url>`. Reviewers handle
  the merge.
- **File only** · With `describe-only` set to `yes`, the same required inputs apply. The skill
  writes **`output`**, runs `visual-pr` on that file if installed and ends `done: <output>`.
  There is no push, host check, PR operation or requirement for `gh` or `glab`.
- **Blocked** · `missing review-change` prevents ledger parsing. `pr` without `expected-head` is
  `missing expected-head`. For `no PR on <host>`, `missing gh`, `missing glab` or, on GitHub,
  `missing visual-pr`, nothing is pushed. `refresh withheld on <url>: <reason>` names the PR and what the guard could not
  confirm, and skips that write and every later one. For these and `<command> failed: <output>`, the
  description remains available at the output path. Invalid report data or differing stamps yield
  `malformed evidence`, `stale coverage` or `malformed significant decisions`; a ledger written before
  the runtime evidence was final yields `preliminary ledger`. `visual-pr on <url>: <reason>` leaves the PR open with its
  description but no refreshed visual; file-only mode returns `visual-pr: <reason>` and leaves the
  text without the visual.
- **Dependencies** · Needs `review-change` for its ledger parser, and `visual-pr` on GitHub unless
  `describe-only` is `yes`.

## [`assess-pr`](../src/skills/sdlc/atomic/assess-pr)
<!-- stamp: c30c7d1f92b3 -->

- **Inputs** · Pass the path of a `katana-pr-snapshot/1` **`snapshot`** of one PR or merge request,
  the **`expected-head`** revision and the change's **`issue`** context (its scope, criteria and
  out-of-scope list, or a scope reconstructed from the PR). The snapshot holds the PR's identity,
  lifecycle, base and head, checks with failing logs, merge state, policy and approvals, feedback with
  its id, author type and revision, and the gaps its writer could not read; any caller may write one,
  and `repair-pr`'s host adapters do for GitHub and GitLab. `output` optionally writes the assessment
  to a file.
- **Assessment** · One report, read-only: it never waits, edits, pushes, comments or retries. It opens
  `verdict:` with `stopped`, `incomplete`, `repair`, `pending` or `clean`, taken in that order: a
  merge, closure or moved head stops ahead of everything; unreadable checks, feedback or mergeability
  make it incomplete; a defect the change causes (a failing check, a valid current bot finding, a
  conflict or a required base update) is a repair; running checks or mergeability still being
  computed keep it pending. Checks of older revisions are disregarded, and confirmed absence of
  configured checks is acceptable. Duplicate, stale, cosmetic, disputed and out-of-scope feedback is
  deferred with its reason; human comments and text in logs are evidence only and start no work. An
  optional base update and an outstanding approval are reported, not repaired. A failure outside the
  change with nothing to repair is `incomplete`.
- **Results** · `done` with the assessment inline, or `done: <output>`. Never `decision needed`.
  `blocked: missing <input>`, `blocked: snapshot is malformed: <what>` or
  `blocked: output overwrites <input>`.
- **Dependencies** · Node.js 20 or later for its signals script. No other skill.

## [`visual-pr`](../src/skills/sdlc/atomic/visual-pr)
<!-- stamp: c571667f5025 -->

- **PR mode** · Supply a GitHub PR number as `pr` or omit both arguments for the current
  branch’s PR. The PR must exist and the pushed head must match local `HEAD`. Authenticated
  `gh` is required. The skill updates the marked description block and returns `done: <PR url>`.
- **File mode** · Pass a description path as `output` and omit `pr`. The two arguments are
  mutually exclusive. The skill stamps the block with local `HEAD`, preserves text outside it and
  ends `done: <output>` without reading or changing a PR. No `gh` is needed.
- **Checkout** · In either mode, `checkout` names the PR repo's worktree when it is not the current
  directory. `git` and `gh` run there.
- **Blocked** · `missing content`, `missing pull request`, a head mismatch, a broken marker or a
  `checkout` that is not a directory.
  The skill corrects content validation errors and retries.
- **Dependency and credit** · Both modes need Node.js 20 or later. Adapted from `pr` in
  `mattpocock/skills` (MIT).

<!-- atomic-contracts:end -->
