---
name: setup-katana-skills
description: "Pick the katana skills this repo uses, install them with apm, and wire each into the repo's agent instructions: its tracker, knowledge base and checks. Converts to the bare-clone layout when bare-clone-workflow is picked."
disable-model-invocation: true
---

# Setup katana skills

Install the katana skills the user picks and **wire** each one into this repo: the always-on rules an
agent must see every session, plus the repo-specific facts a skill defers to the host repo for. A skill
that is installed but not wired is dead weight; wiring is the point.

Keep the footprint minimal: setup writes `apm.yml` and one marker-delimited block in `AGENTS.md` (and
in `CLAUDE.md` when that file does not reference `AGENTS.md`), plus, each only when the user wants it:
one line in a PR workflow doc, one hook in `.claude/settings.json`, a local file holding the tracker
lines (and its `.gitignore` entry), and the host repo's own tracker adapter. It deletes only what the
user agreed to: a local skill a katana skill replaces, and apm's generated output. Whatever a skill's
own `SKILL.md` already says stays out of the block.

[skills.md](skills.md) lists the skills this setup manages, their paths, the wiring each needs, and the
skills a pick brings with it. Read it before step 1.

Some skills bring a branch of their own to every step. Read each file when its condition holds, and take
its part of each step with the step:

| File | Read when |
|---|---|
| [bare-clone.md](bare-clone.md) | `bare-clone-workflow` is picked |
| [visual-pr.md](visual-pr.md) | `visual-pr` is picked or installed |
| [tracker.md](tracker.md) | `issue-tracker` or `wsjf` is picked or installed |
| [upstream-pins.md](upstream-pins.md) | a picked skill declares an upstream, or a step 5 check fails |
| [migrations.md](migrations.md) | `apm.yml` pins a katana skill at an old path, or a local skill has a katana skill's name |

This is a prompt-driven skill. Explore, present, confirm, then write. Nothing is committed: the user
reviews and commits the result.

## 1. Explore

Read the repo's actual state; assume nothing.

- **Remote and default branch**: `git remote -v`, `git symbolic-ref --short refs/remotes/origin/HEAD`.
  A non-GitHub `origin` makes `visual-pr` unavailable.
- **apm**: `apm.yml` must exist; without it, stop and say this setup supports apm-managed repos only.
  `apm --version` must report 0.32.0 or later; older, ask the user to run `apm self-update`.
- **Setup's own pin**: its `apm.yml` entry, in any of the three entry forms in [skills.md](skills.md),
  and its ref. Every entry this run writes takes that ref. No such entry: ask for the ref.
- **Installed katana skills**: `apm.yml` entries for a katana `<path>`, in any of the three forms, and
  deployed copies in `.claude/skills/<name>/` or `.agents/skills/<name>/`. These arrive pre-selected.
- **Local skills**: `apm.yml` entries `./<path>` and directories under `.apm/skills/` whose name is a
  katana skill's ([migrations.md](migrations.md)).
- **Layout**: `git worktree list`. A first line ending in `(bare)` means the repo is already a bare
  clone, so there is nothing to convert.
- **Agent instructions**: `AGENTS.md`, `CLAUDE.md`, whether `CLAUDE.md` references `AGENTS.md` (an
  `@AGENTS.md` import or a plain mention), and an existing `<!-- katana-skills:start -->` block in
  either file from an earlier run. Without a `<!-- factory-repo:start -->` block in `AGENTS.md`, the repo
  is no factory repo, so `setup-factory-repo` and `clone-code-repos` are unavailable.
- **Knowledge base** (for `build-up-spec`, `slice-spec`, `bug-intake`, `intake` and `implement-issue`): an
  existing `Knowledge base` line in the block wins; else what `AGENTS.md` / `CLAUDE.md` says about
  where the repo's docs live (glossary, decision records, a definition of done); else a `docs/`
  directory.
- **Checks** (for `implement-issue`): whether `AGENTS.md` / `CLAUDE.md` already names the commands for
  the typecheck, a single test file and the full suite. If not, the manifests and tool configs that
  define them (package scripts, `Makefile` targets). An existing `Checks` line in the block wins.
  Existing `E2E`, `Mutation` and `Formal model` lines carry over as they are: `implement-issue` records
  the first two on its first run, and `Formal model` is only ever written by a user who wants a tool
  other than the TLA+ default, so setup leaves all three to them.
- What the branch files above ask for, for the skills installed or likely to be picked.

Done when every bullet has an answer.

## 2. Present and choose

Summarise what exploration found. Then take the questions in order, one answer each, leading with the
recommended answer so the user can accept it in a word. Skip a question exploration already settled.

1. **Skills.** List the skills with their state (installed / not installed / unavailable, with the
   reason). Installed skills are pre-selected. The user picks any subset; unselecting an installed
   skill removes it. A pick brings the skills it needs, as [skills.md](skills.md) says.
2. **The branch files' questions**, for the skills now picked.
3. **Knowledge base** (`build-up-spec`, `slice-spec`, `bug-intake`, `intake` or `implement-issue` picked, and no
   `Knowledge base` line yet). Propose what `AGENTS.md` / `CLAUDE.md` says, else the `docs/` directory
   exploration found. With neither, there is no line: the skills carry on without a knowledge base and
   say so.
4. **Backlog** (`build-up-spec`, `bug-intake` or `intake` picked). Propose where new epics and issues are
   filed: a target in the tracker. The user may leave it unset; each skill then asks on its first run
   and records the line itself.
5. **Checks** (`implement-issue` picked, and `AGENTS.md` / `CLAUDE.md` does not already name them).
   Propose the typecheck, single-test-file and full-suite commands exploration found. The user may
   leave them unset; `implement-issue` then asks on its first run and writes the line itself.

## 3. Draft

Show the user, and let them edit before anything is written:

- the `apm.yml` entries to add, upgrade and remove, including each per-path conversion and each local
  skill to remove (with its directory);
- the `## Katana skills` block, from [agents-block.md](agents-block.md), keeping only the subsections
  of the chosen skills, placeholders filled;
- what the branch files add to the draft.

## 4. Convert

Only when the user said yes to the conversion: follow [bare-clone.md](bare-clone.md).

## 5. Install

1. Write the katana entries under `dependencies.apm` as [skills.md](skills.md) says: add each newly
   chosen skill, move every installed katana entry to setup's ref, and remove each unselected skill.
2. Confirm `apm.yml` holds no entry for a removed skill.
3. Take the branch files' install steps: local skills, moved paths, merged and retired skills, and upstream pins.
4. Run `apm install`.
5. **Verify**: `apm install --frozen` exits 0, and `apm.lock.yaml` holds exactly one package per
   upstream (one `repo_url:` each), and no entry under `dependencies:` or `local_deployed_files:` for
   a skill this run removed or replaced with a katana one. A failing check regenerates the lock as
   [upstream-pins.md](upstream-pins.md) says.

Done when every chosen skill has a `SKILL.md` under `.claude/skills/<name>/` or `.agents/skills/<name>/`
(and so does every upstream skill they declare), no unselected one does, each replaced local
skill's name holds the katana copy, and both verify checks pass.

## 6. Wire

**Pick the files.** `AGENTS.md` always carries the block; create it when missing. `CLAUDE.md` carries it
too only when the file exists and never references `AGENTS.md`: Claude Code reads `CLAUDE.md` alone, and
other agents read `AGENTS.md` alone. A `CLAUDE.md` that references `AGENTS.md` (an `@AGENTS.md` import or
a plain mention) already leads the agent to the block, so leave it untouched, except to delete a block an
earlier run left in it. A missing `CLAUDE.md` stays missing.

**Write the block** into each picked file, between the `<!-- katana-skills:start -->` and
`<!-- katana-skills:end -->` markers: replace an existing block in place, or append a new one at the
end of the file. Both files get the identical block. Everything outside the markers is the user's;
leave it byte-for-byte.

Then take the branch files' wiring: the tracker lines' local file and adapter, the PR workflow line and
the refresh hook.

Done when `AGENTS.md` has the block, `CLAUDE.md` has an identical one exactly when it exists and never
references `AGENTS.md`, the block has a subsection for exactly the chosen skills that have one in
[agents-block.md](agents-block.md), no `{{` is left in it, and each branch file's wiring is done.

## 7. Report

- The skills installed, removed and wired, and the files changed (`git status --short`).
- The step 5 verification: whether `apm install --frozen` passed, the package count per upstream, and
  whether the lock was regenerated.
- Nothing is committed; the user reviews and commits.
- `paas-pulumi-infra-setup` installed: run `/paas-pulumi-infra-setup` to scaffold the infrastructure.
- `clone-code-repos` installed: run `/clone-code-repos` to place every repo beside the factory repo.
- `build-up-spec` installed: run `/build-up-spec` to shape an epic or an issue.
- `bug-intake` installed: run `/bug-intake` to turn a bug report into an issue.
- `intake` installed: run `/intake <request>` to have any request routed to the right flow.
- `implement-issue` installed: run `/implement-issue <issue>`, or ask the agent to pick an issue up.
- What the branch files add to the report: the tracker, the labels the chosen skills apply that the
  tracker lacks, and after a conversion the new worktree path.
- Re-running `/setup-katana-skills` adds or removes skills, moves every katana entry to setup's ref,
  and rewrites the block in place, so edits belong outside the markers.
