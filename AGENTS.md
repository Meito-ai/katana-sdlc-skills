# AGENTS.md

Operating contract for agents working in `katana-sdlc-skills`.

## Choose the workflow

- **Factory orchestrators** should follow the [Open Factory Spec](https://www.warp.dev/open-source/open-factory-spec)
  when defining workers, skills and workflows.
- **Provisioned workers** use the assigned checkout, branch and supplied skills. Skip local
  setup, workspace registration, hooks and branch creation. Follow the
  [worker contract](docs/orchestration.md#bounded-worker-contract).
- **Local contributors** follow the steps below. Check `git rev-parse --git-common-dir` to
  distinguish a bare-clone container (`.bare`) from a regular clone (`.git`).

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

Asked to "create branch X": create and bootstrap the local worktree per
[New Branch Workflow](#new-branch-workflow), then report the path. Stay on `main`.

## Repository layout (bare-clone worktrees)

The container holds Git metadata in `.bare` and one sibling worktree per branch.
`main` is the long-lived worktree.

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

When starting local work, check the current branch and installed skills. Only bare-clone
containers use the shared VS Code workspace.

1. **Check the branch/worktree name:**
   ```bash
   git branch --show-current
   ```

2. **Bare clones only** — when present, `katana-sdlc-skills.code-workspace` in the container must contain the
   current branch:
   ```jsonc
   { "name": "branch-name", "path": "branch-name" }
   ```

   Add missing entries using the path relative to the workspace file.

3. **Both local layouts** — if either installed copy of `implement-issue` is missing, run
   `apm install --frozen` here before using skills.

## New Branch Workflow

A new branch is created **only** by adding a worktree — never with `git checkout -b` / `git switch -c`
in the current directory. In bare clones, follow `bare-clone-workflow` for the container and
workspace conventions. Regular clones need no conversion or workspace registration.

### Create and install

From a trusted local Katana checkout, replace `fix-example` with the new branch name.

```bash
git fetch origin && node scripts/add-worktree.js fix-example
```

The command creates a worktree from `origin/main` beside the main checkout. In a bare clone
it also registers the worktree in the container's workspace when present. In either layout it
runs `apm install --frozen` unless the optional hook already installed both targets. Pass a directory
as the second argument for a different location and an optional start point as the third.
For an untrusted revision, use `git worktree add --no-checkout` and review it before installing.

If another tool created a local worktree, check registration where applicable and run `apm install --frozen`
there if either copy below is missing. If setup failed after Git created the directory, finish
setup there without recreating the branch.

Antigravity can discover the source skills in a fresh checkout through `.agents/skills.json`.
Seeing `/implement-issue` in `agy` does not prove APM installed the dependencies. Use the
installed copies for cross-skill references. Run `/skills reload` in an existing session.

### Verify the new worktree

From the **new worktree root**, verify both installed copies and run the offline suite.

```bash
set -e
test -f .agents/skills/implement-issue/SKILL.md
test -f .claude/skills/implement-issue/SKILL.md
npm ci
npm test
```

Report the worktree as ready only when all steps pass. If setup fails, report the path and the
failed step. Setup ends at handoff. Leave implementation to the session in the new worktree.

### Optional hook for direct Git use

A merge cannot enable a local Git hook. To install skills on initial checkout with plain
`git worktree add`, run `sh scripts/post-checkout --install` once per trusted clone. The installer
copies the hook to the shared hooks directory and leaves existing hooks and custom
`core.hooksPath` settings alone. Ordinary checkouts skip installation. To disable or update
the hook, move the installed copy aside after checking it matches `scripts/post-checkout`.

## Branch Shutdown

Retiring a branch is the **`branch-shutdown`** skill (`.claude/skills/branch-shutdown/`). Run it from
the `main` worktree: it fetches from the remote, proves the work survives on `main` (including
squash-merges), and only then removes the worktree, the workspace entry, the local branch and the
remote branch.

**Deleting a branch without that gate orphans its commits** — it has already cost this project a
skill once. Do not hand-roll the sequence.

## Pull request descriptions

Write every PR description with the **`visual-pr`** skill, and refresh it after each push to a branch
with an open PR: its block carries the head sha it was derived from, so a stale one is visible.

The one exception is the release bot's **Version Packages** PR (see
[releasing](docs/contributing/releasing.md#releasing)): the action generates its description and
rewrites it on every push to `main`. Never edit that PR by hand.

## Repository map

This repo is both an APM **producer** (the skills under `src/skills/`, installed by consumers from the
`katana` marketplace at an exact tag) and an APM **consumer** (`devDependencies` in `apm.yml` are the
upstream skills agents use *while working here*).

- `src/skills/<category>/<name>/SKILL.md`: the published skills. SDLC skills sit under
  `src/skills/sdlc/{planning,design,delivery,workspace,tracker}/`; the folder states the purpose.
- `test/`: the offline suite (`npm test`), one folder per skill or tool; specs never live in a skill.
- `eval/`: the seven optional end-to-end evaluation scenarios (`npm run eval`), run on demand only.
- `scripts/`: repo tooling (validators, doc and version sync).
- `docs/`: the user guides, contributor references (`docs/contributing/`) and accepted design decisions
  (`docs/architecture/adr/`).

### Generated vs authored — do not confuse them

| Path | State | Why |
|---|---|---|
| `src/skills/` | **tracked** | authored source of what we publish |
| `apm.yml`, `apm.lock.yaml` | **tracked** | the manifest and its resolved pins |
| `.agents/skills.json` | **tracked** | Antigravity discovery roots for authored skills |
| `.agents/skills/`, `.claude/skills/` | **gitignored** | apm-generated; reproducible via `apm install --frozen` |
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

## Essential commands

```bash
apm --version                                  # must report 0.39.x (apm self-update)
apm install                                    # after any edit under src/skills/; commit apm.lock.yaml
apm install --frozen                           # the lockfile check CI runs; run it before pushing
npm run validate-skills                        # skill layout, frontmatter and word budgets
npm test                                       # offline suite; one file: node --test test/<path>.spec.js
npm run docs:check                             # read-only doc checks, full offline suite and README inventory
npm run docs:refresh                           # rebuild generated art, diagrams and README inventory
npm run readme:stamp                           # restamp catalog entries, after reviewing them
npm run eval -- --list                         # list the 7 optional scenarios (no model calls)
npm run eval -- <scenario> --runner claude     # run one optional scenario on demand
npm run changeset                              # or npx changeset --empty
```

## Mandatory gates

Before opening a PR:

1. **Lockfile.** After editing anything under `src/skills/`, run `apm install` and commit
   `apm.lock.yaml`, then run `apm install --frozen` as CI does; after a rebase that adds skill files,
   re-record it per [apm.md](docs/contributing/apm.md#re-recording-the-lockfile-after-a-rebase). A new
   skill needs its self-reference in the root `apm.yml` `devDependencies`.
2. **Validators.** `npm run validate-skills` and `npm run docs:check` pass.
3. **Changeset.** A PR that touches `src/skills/` carries a changeset; CI fails without one.
4. **Docs.** A changed skill description or dependency gets its `README.md` catalog entry reviewed,
   then `npm run readme:stamp`.
5. **Tests & script justification.** Every added or retained test needs an observable defect and
   must sit at the cheapest reliable layer (see [testing.md](docs/contributing/testing.md#review-criteria-for-tests)).
   Every shipped script must prevent a concrete harmful side effect or perform a mechanical operation
   an agent cannot reliably reproduce (see [skill-authoring.md](docs/contributing/skill-authoring.md#scripts-shipped-inside-a-skill)).
6. **Never** declare another katana skill in a skill's `apm.yml`, and never tag or move a `v*` tag by hand.

## References

Read the reference before the task it covers. Each keeps the full rules and their reasons.

| Read | Before |
|---|---|
| [skill-authoring.md](docs/contributing/skill-authoring.md) | adding, moving or editing a skill: layout, self-references, scripts, shared copies, purpose folders and invocation policy |
| [apm.md](docs/contributing/apm.md) | changing `apm.yml`, the lockfile, a skill's own `apm.yml`, an upstream pin, or how consumers install katana |
| [testing.md](docs/contributing/testing.md) | adding, editing, retiring or reviewing any test or check: choosing the verification layer and review criteria |
| [evals.md](docs/contributing/evals.md) | running `npm run eval` or changing the optional scenarios under `eval/` |
| [docs-generation.md](docs/contributing/docs-generation.md) | changing `README.md`, a guide, the diagrams, or a skill's stamped catalog entry |
| [releasing.md](docs/contributing/releasing.md) | writing a changeset, or cutting or repairing a release |

## Re-creating this layout from scratch

```bash
.claude/skills/bare-clone-workflow/scripts/bare-clone-init.sh \
  git@github.com:Meito-ai/katana-sdlc-skills.git ~/projects/sdlc/katana-sdlc-skills
```

The `bare-clone-workflow` skill documents what the script does, the by-hand equivalent, and the
in-place conversion of an existing clone.
