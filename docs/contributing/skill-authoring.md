# Authoring skills

Read this before adding, moving or editing a skill under `src/skills/`. [AGENTS.md](../../AGENTS.md) holds the rules every session needs, and [testing.md](testing.md) states how to choose and review tests.

## Layout

Authored skills live at **`src/skills/<name>/SKILL.md`**. Nesting under a category directory is
allowed (`src/skills/<category>/<name>/SKILL.md`). A skill needs no `apm.yml` of its own — apm
synthesises the metadata — unless it declares upstream dependencies (see [apm.md](apm.md#upstream-dependencies--load-bearing)).

Consumers install each skill **by its subpath** at a tag (a marketplace entry names that subpath),
which is what allows the source to live in an obvious place rather than in apm's own `.apm/skills/`.

**Every skill needs a self-reference** under `devDependencies` in the root `apm.yml`:

```yaml
devDependencies:
  apm:
    - ./src/skills/sdlc/workspace/branch-shutdown
```

Without it the skill still publishes to consumers, but `apm install` does **not** deploy it into this
repo's `.claude/skills/` — so you cannot use or test your own skill while writing it, and nothing
tells you why.

The self-reference also puts a hash of **every file** of the skill into `apm.lock.yaml`. After editing
anything under `src/skills/`, run `apm install` and commit the lockfile change with it; otherwise CI's
`apm install --frozen` rewrites the lockfile and fails on the dirty tree.

`scripts/validate-skills.js` fails CI on a missing or stale self-reference, on a frontmatter `name:`
that does not match its directory, on non-ASCII frontmatter, on an SDLC skill outside
`sdlc/{planning,design,delivery,workspace,tracker}/`, on a missing `description:` or one over 35 words / 1,024 chars,
on a `SKILL.md` body over 1,500 words, on an active-path total (`SKILL.md` body + top-level `.md`
siblings + largest `.md` file per subdirectory) over 4,500 words for SDLC skills (7,000 for non-SDLC
skills), and on any sibling `.md` file or `.md`-holding subdirectory not disclosed from `SKILL.md`.
Use sibling files only for genuine branch-only disclosure (templates, adapters, rare branches), not to
hide core steps behind an unbounded overflow file. Run it locally with `npm run validate-skills`.

## SDLC skill organization

Skills under `src/skills/sdlc/` are organized by purpose:

- **`src/skills/sdlc/planning/<name>`** — intake, bug triage, spec building, EARS drafting, outcome
  framing, WSJF scoring, epic slicing, codebase survey, and readiness checks.
- **`src/skills/sdlc/design/<name>`** — technical design (`tech-design`) and optional UX critique
  and handoff (`ux-design`).
- **`src/skills/sdlc/delivery/<name>`** — implementation (`implement-issue`), targeted security
  review (`security-review`), PR publishing and monitoring (`open-pr`), post-merge checks
  (`check-merge`), and GitHub PR visual summaries (`visual-pr`).
- **`src/skills/sdlc/workspace/<name>`** — multi-repo workspace resolution (`resolve-workspace`) and
  local Git worktree utilities (`bare-clone-workflow`, `branch-shutdown`).
- **`src/skills/sdlc/tracker/<name>`** — shared issue-tracker adapter library (`issue-tracker`).

Skills stay short, prose-driven, and composable without mandatory `## Inputs`/`## Outputs`/`## Results`
schemas, last-line result tokens, run folders, ledgers, or scripted routing (one exception: the temporary
[verification ledger](../architecture/adr/0002-temporary-verification-ledger.md)). Keep reusable skills
independent of the orchestrator. Use the [Open Factory Spec](https://www.warp.dev/open-source/open-factory-spec)
for factory definitions. Keep implementation-specific examples in the
[orchestration guide](../orchestration.md).

### Invocation policy (`disable-model-invocation`)

- **Model-invoked skills omit `disable-model-invocation`.** Any skill another skill can call —
  including `tech-design`, `ux-design`, `implement-issue`, `security-review`, `open-pr`, `check-merge`, `visual-pr`,
  `draft-spec`, `outcome-framing`, `wsjf`, `slice-spec`, `survey-area`, `check-ready`,
  `resolve-workspace`, `bare-clone-workflow`, `branch-shutdown`, and `issue-tracker` — stays
  model-invoked so higher-level skills can invoke it via the `Skill` tool.
- **User-invoked entry points** that should never auto-trigger on casual conversation (`intake`,
  `build-up-spec`, `bug-intake`, `setup-katana-skills`, `setup-factory-repo`, `clone-code-repos`,
  `paas-pulumi-infra-setup`) set `disable-model-invocation: true`. (`intake` can still hand off to
  `build-up-spec` or `bug-intake` in the same session, or point the user to `/build-up-spec` /
  `/bug-intake`.)
- **The `## Katana skills` block never merely names a model-invoked skill**, since its description already
  triggers it. Setup's `agents-block.md` names one only inside a rule.

## Scripts shipped inside a skill

apm deploys a skill's whole directory, so its scripts run inside the **consumer's** tree (including
repos with no `package.json`). Rules:

- **Justify every script by a concrete error it prevents.** Keep shipped scripts only when they
  prevent a concrete harmful side effect or perform a mechanical operation an agent cannot reliably
  reproduce. Workflow decisions, routing, retries, timers, and prose validation belong in Markdown.
- **Node scripts in a skill are `.mjs` and dependency-free.** A `.js` file's module type comes from
  the nearest `package.json` — the consumer's, not ours — so an ESM `.js` breaks in a CommonJS repo.
  Repo tooling under `scripts/` stays `.js`.
- **One portable script, never a shell pair.** Scripts run on Windows, macOS and Linux: parse git's
  machine-readable output, and pass arguments without a shell
  ([ADR 0005](../architecture/adr/0005-portable-skill-scripts.md)).
- **One command for every shell.** A command in a skill runs as written in Bash, Zsh and PowerShell 7:
  single-quoted arguments, text passed in a file, no heredoc, `$(...)`, `NAME=value` prefix, `/tmp` or
  `mktemp`. Where the shells truly differ, as in setting a variable, show each one. Record how you checked a new skill in [platforms.md](../platforms.md#what-was-checked).
- **Specs live in `test/<skill>/`, never in the skill directory**, or they ship to every consumer.
  `npm test` runs them and CI runs `npm test`.

### Justified shipped scripts

| Script | Concrete error it prevents |
| --- | --- |
| `open-pr/scripts/guard.mjs` | Stateless host check before modifying an existing PR; stops accidental pushes/edits to the wrong repo, a merged/closed PR, another branch, or a PR whose head moved since last checked. |
| `check-merge/scripts/merged.mjs` | Read-only check that every required PR is merged into its intended base; prevents moving an issue on a partial, retargeted, reopened or unreadable PR set. |
| `visual-pr/scripts/{cli,contract,description,hook}.mjs` | Deterministic marker replacement and SHA stamping; prevents clobbering human-authored PR descriptions outside the managed block and detects stale summaries after a push. |
| `wsjf/scripts/wsjf.mjs` | Deterministic WSJF arithmetic, tie-breaking, and ranking; prevents arithmetic mistakes when ordering comparable backlog items. |
| `bare-clone-workflow/scripts/bare-clone-init.mjs` | Bare-clone setup that continues after an interruption: refspec, default branch, first worktree and workspace file; prevents malformed `.bare`/`.git` layouts. |
| `bare-clone-workflow/scripts/convert.mjs` | In-place conversion with a journal and a backup; prevents losing files git does not have when a move is refused, interrupted or undone. |
| `branch-shutdown/scripts/gate.mjs` | Evidence that a branch's work survives; prevents a failed or empty check from counting as proof that deletion is safe. |
| `bare-clone-workflow`, `branch-shutdown` (`scripts/worktree.mjs`) | Worktree removal bound to the list of files the user agreed to lose, and workspace registration; prevents unlisted losses, half-deleted folders and duplicate entries. |
| `resolve-workspace`, `setup-factory-repo`, `clone-code-repos`, `setup-katana-skills` (`scripts/inventory.mjs`) | Mechanical Git worktree/remote/alias inspection across a team folder; prevents missed worktrees, broken `insteadOf` remote resolution, and wrong-repo targeting. |
| `visual-pr`, `open-pr`, `check-merge`, `paas-pulumi-infra-setup` (`scripts/program.mjs`) | Finds `git`, `gh`, `glab` and `pulumi` on `PATH` alone; prevents Windows from starting a `git.exe` that a repository ships. |
| `paas-pulumi-infra-setup/scripts/detect.mjs` | Deterministic Node.js/workspace package inspection for Pulumi scaffolding; prevents misreading monorepo workspaces or package managers. |

## Why skills carry shared copies (`moves.md`, `restate.md`, `inventory.mjs`, `worktree.mjs`, `program.mjs`)

Because APM installs each skill independently and a skill's `apm.yml` may never depend on another
Katana skill, a few small shared files are intentionally copied across the skills that need them and
kept byte-identical by `test/skills/copies-and-licenses.spec.js`:

- **`moves.md`** (`bug-intake`, `build-up-spec`, `slice-spec`): shared Katana state-move rules after
  labeling an item, kept out of `issue-tracker` so tracker operations stay mechanical.
- **`restate.md`** (`bug-intake`, `build-up-spec`): shared restatement and cross-handoff protocol
  when an input turns out to be a bug or feature of the other kind.
- **`scripts/inventory.mjs`** (`setup-factory-repo`, `clone-code-repos`, `setup-katana-skills`,
  `resolve-workspace`): shared team-folder and `## Other Repos` scanner.
- **`scripts/worktree.mjs`** (`bare-clone-workflow`, `branch-shutdown`): shared worktree removal and
  registration, with the git helpers the scripts beside it import.
- **`scripts/program.mjs`** (`visual-pr`, `open-pr`, `check-merge`, `paas-pulumi-infra-setup`): shared
  lookup of the programs a script starts.
- **`interview.md`** (`setup-factory-repo`, `clone-code-repos`, `setup-katana-skills`,
  `build-up-spec`, `bug-intake`, `tech-design`, `ux-design`): shared structured interview guide adapted from
  `grilling` (see [apm.md](apm.md#why-seven-skills-carry-a-copy-of-interviewmd)).

Edit one copy and copy it to its peers; `npm test` fails if any copy drifts.

## Adding a skill

```bash
mkdir -p src/skills/<category>/<name>
$EDITOR src/skills/<category>/<name>/SKILL.md   # frontmatter `name:` MUST equal <name>, ASCII only
$EDITOR apm.yml                                 # add: - ./src/skills/<category>/<name>
npm run validate-skills
apm install                                     # deploys it locally so you can use it
$EDITOR README.md                               # catalog and any affected examples
$EDITOR docs/diagrams/workflows.json             # SDLC map and affected views
npm run readme:stamp                            # only after reviewing each affected entry
npm run docs:refresh
npm run changeset                               # describe the change for the changelog (marketplace updates on release)
```

If the new skill delegates to an upstream skill, declare it under `dependencies:` in an `apm.yml`
in the skill's own directory (`name`, `version` equal to `package.json`, `description`, `license`)
**and** say so in the skill's own `SKILL.md`. If it calls another Katana skill, say so in its
`SKILL.md` and in `setup-katana-skills`, never in its `apm.yml` (see [apm.md](apm.md#upstream-dependencies--load-bearing)).

A skill adapted from another credits it in frontmatter `metadata` (`adapted-from`, the source URL;
`adapted-license`, the license and the `LICENSE-*` file beside the skill), and the `LICENSE-*` file
opens with what was adapted. Keep the body focused on behavior rather than repeating credits.
