# AGENTS.md

Operating contract for agents working in `katana-sdlc-skills`.

## Agent scope: stay in your worktree

**An agent never switches the branch of the worktree it was started in.** One worktree = one branch, for
the whole session. `git checkout <branch>`, `git switch <branch>`, `git checkout -b` and `git switch -c`
are all off-limits inside a worktree — they hijack a directory another agent or editor window may be using.

In particular, an agent working in `main`:

- **Does** commit small in-place changes that belong to `main` itself: agent rules, `AGENTS.md`,
  `CLAUDE.md`, workspace registration.
- **Does** create a *worktree* for new work (see [New Branch Workflow](#new-branch-workflow)) and hand the
  directory over — it does not start working in it.
- **Does not** check out, create, or switch to any other branch in the `main` directory.

Asked to "create branch X": create the worktree + workspace entry, then report the path. Stay on `main`.

## Repository layout (bare-clone worktrees)

This repo uses a bare-clone worktree layout. The parent directory holds the git metadata; every branch
lives as a sibling worktree directory beside it. No worktree is "special" — `main` is simply the
long-lived one.

```
katana-sdlc-skills/                  ← parent directory (git root, .git → ./.bare)
├── .bare/                           ← bare repository (all git metadata)
├── .git                             ← file containing "gitdir: ./.bare"
├── katana-sdlc-skills.code-workspace
├── main/                            ← worktree for the main branch
└── <branch-name>/                   ← one worktree per active branch
```

Git commands work from the parent directory and from inside any worktree.

## Branch naming

Use a flat prefix with `-` (not `/`) so branch names work as worktree directory names:

- `feat-*` — feature branch (e.g. `feat-review-skill`)
- `fix-*` — bug fix / quick fix branch (e.g. `fix-skill-frontmatter`)
- `tech-*` — technical branch (e.g. `tech-bump-deps`)
- `doc-*` — documentation branch (e.g. `doc-worktree-workflow`)

**Why no `/`?** Each branch becomes a sibling directory via `git worktree add ../branch-name`. A `/` in
the name creates nested directories instead of flat siblings.

## Existing Worktree Session Setup

When starting work in an existing worktree, verify it is fully registered before making changes:

1. **Check the branch/worktree name:**
   ```bash
   git branch --show-current
   ```

2. **Verify VS Code workspace registration** — `../katana-sdlc-skills.code-workspace` must contain the
   current branch:
   ```jsonc
   { "name": "branch-name", "path": "branch-name" }
   ```

If workspace registration is missing, fix it before continuing.

## New Branch Workflow

A new branch is created **only** by adding a worktree — never with `git checkout -b` / `git switch -c`
in the current directory. The procedure, including the mandatory workspace registration, is the
**`bare-clone-workflow`** skill (`.claude/skills/bare-clone-workflow/`) — this repo installs its own
copy, so follow it here rather than improvising.

## Branch Shutdown

Retiring a branch is the **`branch-shutdown`** skill (`.claude/skills/branch-shutdown/`). Run it from
the `main` worktree: it fetches from the remote, proves the work survives on `main` (including
squash-merges), and only then removes the worktree, the workspace entry, the local branch and the
remote branch.

**Deleting a branch without that gate orphans its commits** — it has already cost this project a
skill once. Do not hand-roll the sequence.

## Pull request descriptions

Write every PR description with the **`visual-pr`** skill, and refresh it after each push to a branch
with an open PR: its block carries the head sha it was derived from, so a stale one is visible. When a PR
modifies an evaluated atomic skill, include its `npm run eval` result in `## Evidence` (see
[Pre-PR verification gate](#pre-pr-verification-gate)).

The one exception is the release bot's **Version Packages** PR (see [Releasing](#releasing)): the
action generates its description and rewrites it on every push to `main`.

## Skills and dependencies (APM)

This repo is both an APM **producer** and an APM **consumer**:

- **Producer** — the skills under `src/skills/` are what this repo ships. Consumers install them by
  name from the `katana` apm marketplace, each pinned to an exact git tag; the repo is public, so that
  install needs no credentials.
- **Consumer** — `devDependencies` in `apm.yml` are the upstream skills agents use *while working
  here*.

### Requires apm 0.39.x

`apm.yml` pins upstream by **semver range** (`ref: "^1.3.2"`). The range resolver does not exist
before apm **0.16.0**, so an older CLI fails outright. `apm.lock.yaml` is `lockfile_version "4"`,
written by 0.39.4: on 0.39.x, `apm install --frozen` rejects the older v2 lockfile ("has no locked
content hash" on every local skill), and apm says to commit a v4 lockfile only once CI runs 0.37 or
later. CI pins `v0.39.4` in `.github/actions/setup-apm/action.yml`, which the release workflow uses
too; keep them in step. With `CI` set and a lockfile present, a plain `apm install` on 0.39.x runs as
`--frozen`, so a CI step that must update the lockfile passes `--no-frozen`.

```bash
apm --version          # must report 0.39.x
apm self-update        # or: brew upgrade apm
```

> **Note on consumers:** consumers pin an exact tag, never a range: a marketplace install rejects
> one. The marketplace install is verified with apm 0.32.0 and again with 0.39.4, and the published
> skills still ask for apm >= 0.32.0. Old CLIs (verified with 0.14.2) also
> silently strip newer lockfile fields on write (the `deployments` ownership ledger,
> `declared_license`, `resolved_tag`, …), so `apm install` there churns the lockfile until the
> consumer moves to 0.32.x or later.

### Layout

Authored skills live at **`src/skills/<name>/SKILL.md`**. Nesting under a category directory is
allowed (`src/skills/<category>/<name>/SKILL.md`). A skill needs no `apm.yml` of its own — apm
synthesises the metadata — unless it declares upstream dependencies (see below).

Consumers install each skill **by its subpath** at a tag (a marketplace entry names that subpath),
which is what allows the source to live in an obvious place rather than in apm's own `.apm/skills/`.
The tradeoff is one install per skill instead of one for the whole repo: a repo-root reference only
auto-discovers `.apm/skills/<name>/` once `apm.yml` carries a dependencies key, and this repo's does.

**Every skill needs a self-reference** under `devDependencies` in the root `apm.yml`:

```yaml
devDependencies:
  apm:
    - ./src/skills/sdlc/utilities/branch-shutdown
```

Without it the skill still publishes to consumers, but `apm install` does **not** deploy it into this
repo's `.claude/skills/` — so you cannot use or test your own skill while writing it, and nothing
tells you why.

The self-reference also puts a hash of **every file** of the skill into `apm.lock.yaml`. After editing
anything under `src/skills/`, run `apm install` and commit the lockfile change with it; otherwise CI's
`apm install --frozen` rewrites the lockfile and fails on the dirty tree.

`scripts/validate-skills.js` fails CI on a missing or stale self-reference, on a frontmatter `name:`
that does not match its directory, on non-ASCII frontmatter, on an SDLC skill outside
`sdlc/{flows,atomic,adapters,utilities}/`, on a missing `description:` or one over 35 words / 1,024 chars,
on a `SKILL.md` body over 1,500 words, on an active-path total (`SKILL.md` body + top-level `.md`
siblings + largest `.md` file per subdirectory) over 4,500 words for SDLC skills (7,000 for non-SDLC
skills), and on any sibling `.md` file or `.md`-holding subdirectory not disclosed from `SKILL.md`.
Use sibling files only for genuine branch-only disclosure (templates, adapters, rare branches), not to
hide core steps behind an unbounded overflow file. Run it locally with `npm run validate-skills`.

### Scripts shipped inside a skill

apm deploys a skill's whole directory, so its scripts run inside the **consumer's** tree (verified:
including repos with no `package.json` at all). Two rules follow:

- **Node scripts in a skill are `.mjs` and dependency-free.** A `.js` file's module type comes from the
  nearest `package.json` — the consumer's, not ours — so an ESM `.js` breaks in a CommonJS repo. The
  repo's own tooling under `scripts/` stays `.js`.
- **Specs live in `test/<skill>/`, never in the skill directory**, or they ship to every consumer.
  `npm test` runs them and CI runs `npm test`.

### Upstream dependencies — load-bearing

| Where | Reaches consumers? | Use for |
|---|---|---|
| `dependencies:` in the **skill's own** `apm.yml` | **Yes**, with that skill | upstream skills **that skill invokes** |
| `devDependencies:` in the root `apm.yml` | No | authoring-time helpers and self-references |

Consumers install a skill **by its subpath**, and a subpath install reads the `apm.yml` in that
directory, never the root one: the root `dependencies:` do not reach them (verified with apm 0.32.0
and again with 0.39.4, on a local-path subpath install; a per-skill `apm.yml` did carry its
dependencies). So the moment a
published skill delegates to an upstream skill, give that skill its own `apm.yml` declaring it —
`src/skills/paas/paas-pulumi-infra-setup/apm.yml` is the example — or the consumer receives a skill
that cannot work. Its `version:` is kept equal to `package.json` by `scripts/sync-apm-version.js`,
which CI checks.

**Four traps:**

- **One upstream repo, one subset, on apm 0.32.** apm 0.32.0 dedupes by repo, so when an install
  graph declares the same upstream with different subsets (the root `devDependencies:` and each
  skill's `apm.yml` included), it keeps one and silently drops the rest — no error, no warning. A
  direct entry beats a transitive one (verified with apm 0.32.0), so the fix is a direct entry
  holding the union of every subset. apm 0.39.4 merges the subsets instead, direct or transitive
  (verified: the lockfile's `skill_subset` holds the union), but consumers may still run 0.32, so the
  union stays. Here, that is the root entry: it lists every `mattpocock/skills` path a published skill
  selects (`build-up-spec`'s, `build-issue`'s and `draft-design`'s), and a skill that selects a new
  path adds it there. In a consumer, `setup-katana-skills` writes that union entry, since those skills
  select different subsets of the same repo. A skill that declares an upstream skill **by folder
  path** (`git: mattpocock/skills/skills/productivity/grilling`) is a separate package, not a subset,
  and needs no path in the union (verified with apm 0.32.0 and 0.39.4, beside a union that omits it). Beside a selection of the same skill, apm deploys it twice and warns
  `1 skill replaced by a different package (last installed wins)`; when both resolve the same tag the
  two copies are identical (verified with apm 0.39.4).
- **A user-wide install parks a `skills:` selection on a native plugin.** With apm 0.39.4 and the
  `claude` target, `apm install -g` skips a dependency that selects skills from a repo Claude loads as
  a whole plugin, such as `mattpocock/skills` ("Parked native plugin mattpocock/skills: Claude loads
  whole plugins, so its skills: selection cannot be honored"), and installs the skill without it. A
  repo install is unaffected. So a skill meant to be installed user-wide declares its upstream skill
  by folder path, or inlines the part it needs: `setup-factory-repo` and `clone-code-repos` carry
  their own `interview.md`, adapted from `grilling`, because a user-wide `grilling` installed by
  another manager makes apm refuse the install ("conflicts with unmanaged file").
- **A consumer's own pin wins, silently.** If a consumer already depends on `mattpocock/skills` at
  an older ref, that ref is what gets installed; our `^1.3.2` is ignored with no diagnostic
  (verified again with apm 0.39.4: a consumer's `v1.3.0` beat `build-up-spec`'s `^1.3.2`). So
  every published skill must **also state its upstream requirement in prose in its own `SKILL.md`**
  (e.g. "Requires the `grilling` skill from `mattpocock/skills` >= v1.3.2"). The declaration
  automates the happy path; the prose is what makes the degraded path legible.
- **A skill's `apm.yml` never declares another katana skill.** In this repo, a git copy pulled in
  transitively replaces the local self-reference (`1 skill replaced by a different package (last
  installed wins)`, in either entry order; verified with apm 0.32.0 and again with 0.39.4). `apm install` would then deploy
  the *published* version over the one you are editing. A skill that calls a sibling says so in its
  `SKILL.md`, `setup-katana-skills` installs both, and `scripts/validate-skills.js` rejects the
  declaration.

### Why the factory skills carry a copy of `grilling`

`setup-factory-repo` and `clone-code-repos` each ship an `interview.md`: the rounds protocol of
`grilling` (`mattpocock/skills` v1.3.2, MIT), adapted and credited in their frontmatter and
`LICENSE-mattpocock-skills`. They used to declare `grilling` instead, and that failed where it matters
most: a lead installs `setup-factory-repo` **user-wide**, and when another skill manager (the `skills`
CLI) already linked `~/.claude/skills/grilling`, apm refuses the install ("conflicts with unmanaged
file"). apm 0.39.4 has no reuse-if-present or optional dependency, `--force` does not get past the
symlink, and the conflict happens before any katana skill can run. Dropping the declaration without a
copy would leave a skill that stops at its first decision.

The other options cost more. A shared katana `interview` skill is a dependency on a sibling, which an
`apm.yml` may not declare (see the trap above), so the lead would install two skills by hand. Telling
the user to delete their `grilling` edits a machine we do not own.

The price is two copies that must stay equal, which `test/skills/copies-and-licenses.spec.js`
enforces, and upstream changes to `grilling` no longer arrive on their own: to take one, edit both
`interview.md` files and bump the version in `adapted-from`. Skills installed per repo or declared by
`build-up-spec` still use upstream `grilling`; this applies only to the two user-wide skills.

### Why the spec flows carry a copy of `moves.md`

`bug-intake`, `build-up-spec` and `slice-spec` each ship the same `moves.md`: which katana state a
flow moves an item to after labelling it, and what it reports. The rule is the flows' own, not the
tracker's, so it stays out of `issue-tracker`, whose **Move an item** only moves; and each flow is
installed alone, so no shared katana file can reach all three. `test/skills/copies-and-licenses.spec.js`
keeps the copies identical: edit one, copy it to the other two.

`triage-tech-design` and `build-issue` each ship the same `significance.md`: the rubric that tells an
architecturally significant decision from a routine one. Triage applies it before design, and the build
applies it to a seam or choice the design left out, so both must judge alike. Each is installed on its
own, so no shared katana file can reach both; the same spec keeps the two copies identical.

`bug-intake` and `build-up-spec` also each ship the same `restate.md`: how a flow restates its input as
an idea or a bug, and hands a request of the other kind to the other flow. It was the `restate-input`
skill, whose only callers were these two flows; folded in, it costs no skill description in every
session and no file hand-off. The same spec keeps the two copies identical.

`draft-design` and `triage-tech-design` each ship the same `lifecycle.md`: the nine-row durable-artifact
lifecycle check. Triage applies the rows to find open design questions and `draft-design` emits the
`## Artifact lifecycle` table; each is installed on its own, and the same spec keeps both copies
identical.

`verify-change`, `build-issue` and `maintain-verification-map` each ship the same `pack-contract.md`
and `scripts/check-pack-index.mjs`: the verification pack's layout and its deterministic index checker.
The verifier reads and drives the pack, the build writes feature files and index rows into it, and the
audit repairs it, so all three must agree on one shape. Each is installed on its own, and the same spec
keeps the copies identical: edit the contract or checker in one, copy it to the other two.
`create-verification-map` carries no copy: it requires `verify-change`, so it links that skill's
contract and runs its checker in place. `maintain-verification-map` keeps its copy because its own
`audit-plan.mjs` imports the checker's parser.

`setup-factory-repo`, `clone-code-repos`, `setup-katana-skills` and `resolve-workspace` each ship the same
`scripts/inventory.mjs`: the team-folder scan and the factory repo's `## Other Repos` reader, in both
layouts. `setup-factory-repo` writes the registry from the scan, `clone-code-repos` clones what it lists,
`setup-katana-skills` lists the linked repos in step 1, before anything is installed, and
`resolve-workspace` maps them on every run. The first two are installed user-wide and the others per
repo, so no one copy can reach the rest. The same spec keeps all four identical: edit one, copy it to
the other three.

### Adding a skill

```bash
mkdir -p src/skills/<category>/<name>
$EDITOR src/skills/<category>/<name>/SKILL.md   # frontmatter `name:` MUST equal <name>, ASCII only
$EDITOR apm.yml                                 # add: - ./src/skills/<category>/<name>
npm run validate-skills
apm install                                     # deploys it locally so you can use it
node scripts/sync-apm-version.js                # adds it to .claude-plugin/marketplace.json
$EDITOR README.md                               # catalog and any affected examples
$EDITOR docs/atomic-skills.md                    # atomic contracts only
$EDITOR docs/diagrams/workflows.json             # SDLC map and affected views
npm run readme:stamp                            # only after reviewing each affected entry
npm run docs:refresh
npm run changeset                               # describe the change for the changelog
```

If the new skill delegates to an upstream skill, declare it under `dependencies:` in an `apm.yml`
in the skill's own directory (`name`, `version` equal to `package.json`, `description`, `license`)
**and** say so in the skill's own `SKILL.md`. (The self-reference above always stays in the root
`devDependencies:` — it exists only so the skill loads locally.) If it calls another katana skill,
say so in its `SKILL.md` and in `setup-katana-skills`, never in its `apm.yml` (see the traps above).

A skill adapted from another one credits it in frontmatter `metadata` (`adapted-from`, the source's URL;
`adapted-license`, the licence and the `LICENSE-*` file beside the skill), and the `LICENSE-*` file opens
with what was adapted. The body leaves credits out: the agent reads it on every run. The body states the
behaviour it wants. A "never" is kept for a hard guardrail only, paired with what to do instead.

### SDLC skill taxonomy and headless contract

Skills under `src/skills/sdlc/` are filed by role. The folder states the kind, so a skill carries no
kind metadata:

- **`src/skills/sdlc/atomic/<name>`** — headless, tracker-blind single-step capabilities that run
  unattended in an orchestrator or inside a local flow. A skill lives in `atomic/` only when it meets
  the headless contract below; `npm test` enforces it.
- **`src/skills/sdlc/flows/<name>`** — multi-step interactive flows that combine atomic skills with
  human gates and loops.
- **`src/skills/sdlc/adapters/<name>`** — shared external-system adapter libraries (`issue-tracker`).
- **`src/skills/sdlc/utilities/<name>`** — standalone local git utilities (`bare-clone-workflow`,
  `branch-shutdown`) with no atomic composition.

#### Invocation policy (`disable-model-invocation`)

- **Atomic skills remain model-invoked (omit `disable-model-invocation`).** Audited against Claude Code:
  setting `disable-model-invocation: true` blocks the model from invoking a skill via the `Skill` tool
  and instructs it not to replicate the workflow by other means, which breaks higher-order flows that
  call atomic helpers. Both standalone atomic skills (`review-change`, `verify-change`, `visual-pr`,
  `wsjf`, `outcome-framing`) and flow/orchestrator helpers therefore stay model-invoked, alongside the
  tracker adapter (`issue-tracker`) and local git utilities (`bare-clone-workflow`, `branch-shutdown`).
- **User-invoked entry points** that must never auto-trigger on casual conversation (`intake`,
  `build-up-spec`, `tech-design`, `bug-intake`, `create-verification-map`, `setup-katana-skills`,
  `setup-factory-repo`, `clone-code-repos`, `paas-pulumi-infra-setup`) keep `disable-model-invocation: true`.

#### Headless contract (`sdlc/atomic/`)

An atomic (headless) skill:

- **Takes every input explicitly**, in an `## Inputs` section: one list item per input, each marked
  **required** or **optional**. Short-text inputs (`readiness`, `blockers`, `decisions`, `expected`,
  `criteria`) accept either inline text or a file path rather than forcing callers to create one-line
  temp files or empty placeholders. Large or multi-file inputs arrive as a path or list of paths. It
  never infers a missing required input, never asks for it, and ends `blocked: missing <input>`.
- **Returns inline by default, with an optional `output` path.** In `## Outputs`, short-text headless
  skills return structured text inline by default and accept an optional `output` path when a caller
  wants the result written to disk.
- **Requires a file or directory port only when earned by the 4-condition rule.** Declare a **required**
  file or directory port in `## Outputs` only when at least one of these four conditions holds:
  1. **Binary or multi-file external-tool outputs** (e.g., `verify-change` E2E `evidence/` directory,
     formal `model/` files and checker outputs).
  2. **Script-enforced state machines or CLI file handoffs** (e.g., `review-change` / `address-findings`
     tamper-checked ledgers, `verify-change` commit-stamped report, `open-pr` / `visual-pr` PR body).
  3. **Cross-session resume or parallel multi-agent fan-out** (e.g., review round ledgers and reviewed
     commit SHAs surviving session restarts, shared exploration notes across parallel workers).
  4. **Oversized payloads** that would bloat chat context or shell arguments (e.g., full epic PRDs,
     multi-item WSJF reference JSON arrays).
- **Scopes port-safety rules to port-declaring skills.** When a skill declares any **required** file or
  directory port, its main port is named `output`, every port is marked **required** or **optional**, it
  writes its ports only on `done` (or its one declared `blocked` exception, such as `open-pr`),
  overwriting any file there and no other file, and it ends `blocked: output overwrites <input>` when a
  port path matches an input path. Inline-returning skills (no required ports, with or without an
  optional `output` path) do not need mandatory port-overwrite or verbatim port-write boilerplate. A
  skill leaves no scratch file: data between its own steps goes to its scripts on stdin, and a skill
  that checks the working tree ignores paths passed to it.
- **Ends with strict last-line termination**, specified in `## Results` as the last line of its reply:
  - `done` (inline return, optionally `done: <summary>`), `done: <output>` (when writing an `output`
    port), or `done: <URL>` (when producing a URL);
  - `decision needed`: ends with a three-line block in strict order: `Options: <A> | <B>`,
    `Recommendation: <option> - <why>`, `decision needed: <question>`. A skill that can never need a
    decision writes `decision needed: none` with the reason;
  - `blocked: <reason>`.
- **Takes every answer through `decisions`, with one shared published-Markdown normalization convention.**
  A skill that can end `decision needed` accepts a `decisions` input (inline text or file path) with one
  `<question> -> <answer> (<who answered>)` line per settled answer, last line for a question holding
  (`(provisional)` holds only until a person answers). No other input carries an answer.
  **Published-Markdown `decisions` normalization:** before parsing lines, strip at most one outer
  wrapping code fence (with or without a language tag) and ignore backslash escapes before punctuation
  marks (`\[`, `\]`, `\-`, `\>`, etc.); any remaining non-blank line not matching `<question> ->
  <answer> (<who answered>)` ends `blocked: decisions is malformed`. Skills may reference this
  convention concisely ("normalized published Markdown: unwrap one code fence, unescape `\` before
  punctuation") rather than repeating a long boilerplate paragraph.
- **Names no orchestrator.** It mentions neither Warp nor what only Warp has (`factory.yaml`, foreman,
  blueprint); katana's own term, "factory repo", is fine. It serves any orchestrator by its interface.
- **Never**: asks the user, waits for approval or asks for confirmation; names `issue-tracker`, the
  tracker or one of its operations (two tokens are allowed because a contract fixes them: `tracker` as a
  value of an `origin` input, and a `Tracker search:` output line); calls a flow or local utility; calls
  a skill by slash command; reads skills from one harness's directory only (`.claude/skills/…`,
  `.codex/…`). It may call other atomic skills. Gates, loops and round limits belong to the flow or
  orchestrator that calls it.

`test/skills/atomic-contract.spec.js` enforces these structural invariants dynamically across every
skill in `src/skills/sdlc/atomic/`: no human gates, no tracker coupling, no flow/utility calls, no slash
commands, no harness-only paths, no run directories, no orchestrator names, required `## Inputs` /
`## Outputs` / `## Results` sections, strict last-line termination, 3-line `decision needed` block
ordering with a single `decisions` channel, and port-write / `output overwrites` rules strictly on
skills declaring required file/directory ports (not inline-returning skills). Words that negate a banned
phrase ("never asks the user") pass, except for run directories and Warp names.

### Flow skills

`src/skills/sdlc/flows/` holds only multi-step interactive flows (`intake`, `build-up-spec`,
`bug-intake`, `tech-design`, `slice-spec`, `implement-issue`, `create-verification-map`, `repair-pr`). A flow delegates headless steps to atomic skills, holds
the human gates and tracker I/O (through `issue-tracker`), and hands every answer — including preset
ones — through the atomic skill's `decisions` input. Material reached only on specific branches lives in
a sibling file linked from `SKILL.md`, keeping both `SKILL.md` (<= 1,500 words) and the skill's
active-path total (<= 4,500 words) within budget. `test/skills/wiring.spec.js` dynamically verifies
every flow's declared requirements against `setup-katana-skills` transitive picks, documented script CLI
flags, upstream union pins, and flat-deployment relative links.

### Behavioral evals (`npm run eval`)

Testing splits into two seams:

- **`npm test`** (`test/**/*.spec.js`) is 100% deterministic, fast, and offline with zero LLM calls. It
  runs in CI and verifies repo validators, shipped CLI scripts, structural skill contracts, and the eval
  harness's selector, fingerprinting cache, budget policy, isolation, and negative grader tests
  (`test/eval/*.spec.js`).
- **`npm run eval`** (`eval/cli.js`) is an opt-in behavioral eval harness kept strictly outside
  `npm test` and CI (no nightly model runs). It covers **all 19 published atomic skills** plus **4
  end-to-end workflow journeys** (mandatory suite) and separate targeted diagnostics (`--suite
  diagnostic`) inside isolated temporary workspaces with deterministic graders and simulated external
  writes (`gh`/`glab` shims and local bare Git remotes).

#### Models, risk trials, budgets, and isolation

- **Local subscriptions first, pinned models only:** default policy runs Claude Code pinned to
  `claude-sonnet-5-5` (primary) and Codex CLI pinned to `gpt-6.1-terra` (critical/compatibility),
  recording resolved CLI and model versions. Flagship models and automatic upgrade aliases (`latest`,
  `auto`, `opus`, bare `sonnet`) are rejected.
- **Risk-based trial counts:** Standard = Sonnet × 1; High = Sonnet × 3; Critical = Sonnet × 3 and Terra
  × 1. `--comprehensive` meets these counts with at least 1 trial on both models for every mandatory
  case. Diagnostics (`--suite diagnostic`) allow up to 5 fresh attempts per variant.
- **Budgets (API-equivalent estimates, tracked separately from direct API charges):**
  - Routine PR: $0.25 target / $1.00 ceiling
  - Significant change: $1.00 target / $2.50 ceiling
  - Calibration pilot (`--pilot`): $2.50 target / $5.00 ceiling
  - Comprehensive evaluation (`--comprehensive`): $8.00 target / $15.00 ceiling
  - Monthly total (`.eval-cache/monthly-spend.json`, gitignored): $15.00 target / $25.00 ceiling
  - Pre-run (`--plan` / `--dry-run`) and live ceiling checks stop with `incomplete` and list all
    outstanding cases rather than silently dropping trials. Unknown costs stay `null` (never `$0`) and
    flag the budget as unverifiable.
- **Isolation:** every trial runs in a fresh session and fresh temp Git repo with isolated `HOME` (or
  Claude `--safe-mode --setting-sources project --strict-mcp-config`), `TMPDIR`, `XDG_*`,
  `GIT_CONFIG_GLOBAL=/dev/null`, stripped personal env vars, hidden graders, and simulated external
  writes. A trial's zsh reads its own startup files (`ZDOTDIR`), never the personal `~/.zprofile` or
  `~/.zshrc`, so a login shell keeps the simulated `gh` and `glab` ahead of any real, signed-out
  ones. A scenario declares any environment its fixture needs (`env`, such as the fixture service's
  `ORDERS_API_TOKEN`) and a longer `timeoutMs` when it fans out many sub-agents; a larger
  `--timeout` still wins. Workspace cleanup stops any process still running inside the trial's
  directory, and the fixture service stops itself once its data directory is gone or after ten idle
  minutes, so no trial meets another's leftover service.
- **Optional environment variables / CLI flags:**
  - `--plan` / `--dry-run`: model-free execution plan (selection reasons, reused evidence, fresh trials
    by model, estimated cost, remaining budgets).
  - `--changed-since <ref>`: dependency-aware selection (skips version-only `package.json`/`apm.yml`
    bumps, docs, and generated assets; follows shared deps; smoke suite for shared harness changes;
    broader validation for execution-semantics edits).
  - `--runner <policy|codex|claude|command>` / `EVAL_RUNNER`, `--model <pinned>` / `EVAL_MODEL`,
    `--cmd <shell>` / `EVAL_CMD`, `--concurrency <1..8>`, `--timeout <ms>` / `EVAL_TIMEOUT_MS`,
    `--fresh`, `--cache-dir`, `--budget-ledger`, `--report <path>`, `--keep-temp`.

#### Pre-PR verification gate and PR evidence

1. Before opening a PR, preview the plan with `npm run eval -- --changed-since origin/main --plan` and
   run `npm run eval -- --changed-since origin/main`. When only version fields, docs, or generated
   assets changed, `--changed-since` exits `0` with zero model calls.
2. Exact SHA-256 content-fingerprint matches (covering all dependencies, harness files, isolation, risk
   policy, model, CLI version, and runner config) may reuse complete passing evidence with provenance
   (original commit, timestamp, trials). Unknown or changed inputs force fresh evaluation. Ordinary
   version-only releases inherit valid PR evidence.
3. Contract violations block without retry. Timeouts/provider errors retry at most once within budget,
   preserving every attempt and reporting `inconclusive` separately from `pass`/`fail`. Subscription
   usage/quota limits on a model short-circuit remaining trials for that model, record the skipped cases
   without caching them, and are **non-blocking** (available models continue and exit code stays `0` when
   no real failures or budget stops occurred; rerun when quota resets). Inconsistent outcomes must be
   investigated before merging; a passing retry never erases a failure.
4. Record the evaluation summary in the PR's `## Evidence` section via `visual-pr`: revisions, models
   and resolved CLI versions, scenario and trial counts (fresh vs. reused), retries, estimated
   consumption, any findings/fixes/reruns, and any quota-limited or outstanding cases.

#### Common commands

```bash
# List scenarios or inspect the model-free execution plan (zero model calls)
npm run eval -- --list
npm run eval -- --changed-since origin/main --plan

# Run dependency-selected pre-PR evals (exits 0 with zero model calls on version/docs-only changes)
npm run eval -- --changed-since origin/main

# Run the 5-category calibration pilot on both models ($5 ceiling)
npm run eval -- --pilot --report /tmp/eval-pilot.json

# Run a fresh comprehensive audit across all 19 atomic skills and 4 journeys ($15 ceiling)
npm run eval -- --comprehensive --concurrency 4 --report /tmp/eval-comprehensive.json

# Run a single scenario (keeping temp dirs for debugging)
npm run eval -- --scenario escaped-placeholder-blocked --keep-temp
```

### Keeping the README in step

Keep installation through first intake, the feature and bug walkthroughs, the catalog and the
validation methodology on the main page. Link to [setup](./docs/setup.md) for installation variants,
[atomic contracts](./docs/atomic-skills.md) for exact calls and [orchestration](./docs/orchestration.md)
for binding, persistence and re-entry. Keep agent operating instructions here.

#### README entries

1. Give each published skill exactly one bullet between `<!-- catalog:start -->` and
   `<!-- catalog:end -->`, grouped by development stage. Open it with
   ``- **[`name`](./src/skills/path)** <!-- stamp: HASH -->``. State its kind, purpose and outcome.
   For an atomic skill, link the word Atomic to its guide section. For other skills, name the
   Katana skills they call, conditional dependencies, upstream selections and credits here.
2. Give each atomic skill one heading between `<!-- atomic-contracts:start -->` and
   `<!-- atomic-contracts:end -->` in `docs/atomic-skills.md`. Open it with
   ``## [`name`](../src/skills/sdlc/atomic/name)``. Put `<!-- stamp: HASH -->` on the next
   line so GitHub generates the expected heading anchor.
   Read the shipped Inputs, Outputs, Results and procedure. Document every binding, required and
   conditional inputs, combinations a caller must avoid, outputs written on failure, and every
   possible result. Include called skills, upstream requirements and credits.
3. In the detailed entry, name upstream repositories, refs and selected skills from the skill's
   own `apm.yml` in backticks. Credit each adapted project by owner/repo and license from its
   frontmatter, pairing each source and license as `` `owner/repo` (MIT) ``. Name sibling skills
   from the Requirements section in backticks. Check the setup selection rules and workflow
   examples for the same change.
4. Review changed entries before running `npm run readme:stamp`. It writes stamps in both files.
   Each hashes the description, dependencies and any Inputs, Outputs and Results sections.
   A matching stamp cannot prove the prose is accurate. Review the body and sibling files too.

#### Workflow diagrams and validation

Edit `docs/diagrams/workflows.json` and the shared dependency-free renderer
`scripts/build-diagrams.js`. Keep the four embedded views readable at phone width. Link the
full map and show every SDLC skill there, including the adapter and optional local utilities.
Check each handoff against the flow source. Distinguish direct entry from reused context, human
gates from automatic checks, and conditional paths from required steps. Label retry limits,
outcomes and upstream calls. Keep text alternatives and non-color cues in both themes.

- Run `npm run docs:refresh` to rebuild pixel art and SVGs and refresh the README statistics
  after a successful full offline run. This leaves stamps and editorial prose alone. Commit
  the generated diff. Check the page and diagrams at desktop and phone widths in both themes.
- `npm run readme:check` and the Claude Stop hook use the same fast read-only checks for the
  catalog, contracts, artwork, diagrams, guide links and release pins. The hook watches branch
  changes including untracked docs. It runs neither tests nor model evaluations.
- `npm run docs:check` also runs the complete offline suite and checks the published counts.
  The evaluation inventory comes from `eval/scenarios.js`. Keep the separate pre-PR evaluation
  policy above. Never infer behavioral results from the inventory.

### Writing a changeset

Every PR that changes what consumers get carries a changeset: `npm run changeset`, or
`npx changeset --empty` for a PR that releases nothing. CI fails a PR that touches `src/skills/`
without one.

A changeset's text is copied verbatim into `CHANGELOG.md` and the GitHub Release, under a link to its
PR, so it is the release note. The `0.2.0` entries in `CHANGELOG.md` are the reference.

- Write for someone installing the skill, not for a reviewer of the diff.
- Lead with the skill name in backticks: `` `branch-shutdown` now … ``.
- Say what changes for them and what they must do, if anything.
- One changeset per change a user would notice; a PR may carry several.
- Leave out refactors, CI and repo tooling unless they change what a consumer gets.
- More than two points: use a list.

Choose the bump from what upgrading costs a consumer. Consumers pin an exact tag, so no release
reaches them until they reinstall; the bump tells them whether that reinstall asks anything of them.

| Bump | When |
|---|---|
| `minor` | A breaking change to a published skill: removed or renamed, a changed invocation or output contract, or new wiring required in the host repo |
| `patch` | Everything else, **including new skills** and new upstream requirements that `setup-katana-skills` handles itself |
| `major` | Reserved for a deliberate 1.0 |

### Releasing

`package.json` holds the source-of-truth version (changesets owns it); `scripts/sync-apm-version.js`
copies it into `apm.yml`, and CI fails on drift. Nothing is published to npm — `package.json` exists
only because apm mandates a semver `version:` and consumers pin the matching tag.

Releases are automated by `.github/workflows/release.yml` (`changesets/action`). Nobody runs
`npm run version` or tags by hand.

1. After each merge to `main`, the workflow opens or refreshes one **Version Packages** PR from
   `changeset-release/main`. Its commit is `npm run version`: bump `package.json` and every
   `apm.yml`, move the install examples' `ref:` and `#vX.Y.Z` pins (README, guides, AGENTS.md, the skills'
   Markdown) to the new tag, regenerate the marketplace file at the new tag, write `CHANGELOG.md`,
   and `apm install --no-frozen` so the self-references hash the new version. The flag matters: with
   `CI` set and a lockfile present, apm 0.39.x installs as `--frozen`, which refuses the bumped
   skills.
2. **Merge the Version PR when you want to release.** The workflow then tags the merge commit
   `vX.Y.Z` (annotated) and creates the GitHub Release, whose body is that version's
   `CHANGELOG.md` section.

Do not edit the Version PR by hand: the action force-pushes its branch on every push to `main`. To
change the notes, edit or add `.changeset/*.md` files in an ordinary PR.

The workflow authenticates as the `katana-release-bot` GitHub App (secrets `RELEASE_APP_CLIENT_ID`,
`RELEASE_APP_PRIVATE_KEY`; permissions Contents and Pull requests read/write). `GITHUB_TOKEN` will not
do: a PR it opens triggers no workflows, so the required checks never run on the Version PR.

`@changesets/changelog-github` is pinned to an exact version: the `template` in
`.changeset/config.json` that drops the commit and author from each line is experimental upstream
and may change in a patch.

**If the workflow is unavailable**, the same release by hand: on a branch worktree run
`GITHUB_TOKEN="$(gh auth token)" npm run version` (changelog-github looks up each changeset's PR),
commit, open and merge the PR, then in the `main` worktree `git pull --ff-only` and
`git tag -a vX.Y.Z -m vX.Y.Z && git push origin vX.Y.Z`. Tag `main` only **after** the merge: tagging
the branch commit orphans the tag the moment a squash merge rewrites that commit. Tag promptly: until
the tag exists, every marketplace install fails, because consumers read the marketplace file from
`main` and it already names the new tag.

A ruleset blocks updating or deleting any `v*` tag, admins included: consumers pin tags, so a moved
tag would silently change what they install. A wrong tag is fixed by releasing the next version, never
by re-tagging.

### How consumers install this repo

By name, from the `katana` marketplace; the registration is per machine, so `apm.yml` never records
it and a teammate's plain `apm install` needs none:

```bash
apm marketplace add Meito-ai/katana-sdlc-skills --name katana
apm install setup-katana-skills@katana
apm install branch-shutdown@katana
```

Each install writes an exact-tag pin to the consumer's `apm.yml`:

```yaml
- git: https://github.com/Meito-ai/katana-sdlc-skills
  path: src/skills/setup-katana-skills
  ref: vX.Y.Z
```

Without the marketplace, by subpath, in either form:

```bash
apm install "Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills#v0.18.0"
```

```yaml
# consumer apm.yml
dependencies:
  apm:
    - git: Meito-ai/katana-sdlc-skills/src/skills/sdlc/utilities/branch-shutdown
      ref: v0.18.0
```

`setup-katana-skills` recognises all three forms. The marketplace is the generated file
`.claude-plugin/marketplace.json`: one entry per skill under `src/skills/`, named by its frontmatter
`name:`, at `v<package.json version>`. `scripts/sync-apm-version.js` writes it, and its `--check` (CI's
`npm run check-version`) fails on a stale file or a skill with no entry.

A bare repo-root reference deploys **nothing**: apm only auto-discovers `.apm/skills/<name>/` for a
package whose `apm.yml` has dependencies, and this repo authors under `src/skills/` instead.

Installing is half the job: most skills also need **wiring** into the consumer's `AGENTS.md` /
`CLAUDE.md` (the always-on rules, the repo-specific commands a skill defers to). That is
**`setup-katana-skills`**, which detects the skills already installed, offers the rest, and writes one
marker-delimited `## Katana skills` block. **When a skill is added, removed, or changes what it needs
from its host repo, update `setup-katana-skills`** (its skill table and `agents-block.md`) —
otherwise consumers install a skill nothing tells their agents to use. Keep the block to what the skill
itself cannot say: always-on rules and facts about the host repo.

### Generated vs authored — do not confuse them

| Path | State | Why |
|---|---|---|
| `src/skills/` | **tracked** | authored source of what we publish |
| `apm.yml`, `apm.lock.yaml` | **tracked** | the manifest and its resolved pins |
| `.agents/`, `.claude/skills/` | **gitignored** | apm-generated; reproducible via `apm install --frozen` |
| `apm_modules/`, `node_modules/` | **gitignored** | caches |
| `docs/diagrams/*.svg` | **tracked, generated** | Edit `docs/diagrams/workflows.json`, then run `npm run docs:refresh`. |
| `docs/assets/src/` | **tracked** | authored pixel-art sources: a palette header, then one character per cell |
| `.claude-plugin/marketplace.json` | **tracked, generated** | `node scripts/sync-apm-version.js` writes it from `src/skills/` and `package.json`; CI's `check-version` fails a hand edit |
| `docs/assets/*.svg`, `*.png` | **tracked, generated** | `npm run art:build` writes them from `docs/assets/src/`; CI's `art:check` fails a hand edit. `social-preview.png` is uploaded by hand under Settings → General |

`AGENTS.md` and `CLAUDE.md` stay **hand-authored**. `apm install` never writes them (only
`apm compile` does, and this repo does not run it) — confirmed for both configured targets.

`targets: [agent-skills, claude]`: `agent-skills` writes the canonical `.agents/skills/` tree, and
`claude` is what populates `.claude/skills/`, which is where Claude Code actually reads from.
`agent-skills` **alone** creates no `.claude/` directory at all, so dropping `claude` would leave
agents here with none of the installed skills.

### Note on duplicate skills

Several of these skills are probably already installed **user-globally** on your machine by a
different manager (the `skills` CLI, via `~/.agents/.skill-lock.json`, symlinked into
`~/.claude/skills/`). Project scope is deliberately the source of truth *here*: a repo whose product
is skills cannot have its toolchain depend on an unpinned global installer. Expect to see the same
skill name in both places.

## Re-creating this layout from scratch

```bash
.claude/skills/bare-clone-workflow/scripts/bare-clone-init.sh \
  git@github.com:Meito-ai/katana-sdlc-skills.git ~/projects/sdlc/katana-sdlc-skills
```

The `bare-clone-workflow` skill documents what the script does, the by-hand equivalent, and the
in-place conversion of an existing clone.
