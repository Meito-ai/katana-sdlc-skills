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

Some skills, and a factory repo, bring a branch of their own to every step. Read each file when its condition holds, and take
its part of each step with the step:

| File | Read when |
|---|---|
| [bare-clone.md](bare-clone.md) | `bare-clone-workflow` is picked |
| [visual-pr.md](visual-pr.md) | `visual-pr` is picked or installed |
| [tracker.md](tracker.md) | `issue-tracker` or `wsjf` is picked or installed |
| [upstream-pins.md](upstream-pins.md) | a picked skill declares an upstream, or a step 5 check fails |
| [migrations.md](migrations.md) | `apm.yml` pins a katana skill at an old path, or a local skill has a katana skill's name |
| [factory-repo.md](factory-repo.md) | `AGENTS.md` has a `<!-- factory-repo:start -->` block |
| [reconfigure.md](reconfigure.md) | invoked as `/setup-katana-skills tracker` or the user asks to change tracker settings (it replaces steps 1-7), or Keep is declined in step 2 |

Explore, present, confirm, then write. Leave changes uncommitted.

## 1. Explore

Read the repo's actual state; assume nothing.

- **Remote and default branch**: `git remote -v`, `git symbolic-ref --short refs/remotes/origin/HEAD`.
  Off GitHub ([skills.md](skills.md)), `visual-pr` is unavailable.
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
  either file from an earlier run. Without a `<!-- factory-repo:start -->` block in `AGENTS.md`,
  `setup-factory-repo` and `clone-code-repos` are unavailable.
- **Knowledge base** (for `build-up-spec`, `tech-design`, `slice-spec`, `bug-intake`, `intake` and `implement-issue`): an
  existing `Knowledge base` line in the block wins; else what `AGENTS.md` / `CLAUDE.md` says about
  where the repo's docs live (glossary, decision records, a definition of done); else a `docs/`
  directory.
- **Checks** (for `implement-issue`): find required lint, typecheck, build, full-suite and single-test
  commands in `AGENTS.md` / `CLAUDE.md`, then find any missing commands in manifests and tool configs.
  Keep existing commands and account for checks they already cover. Preserve `E2E` and `Mutation`
  lines. `implement-issue` records missing lines on first use.
- **Verification pack**: an existing `Verification:` line, kept verbatim (a custom path or `none`), and
  whether the manifests show something to run. Setup never launches the product.
- **Formal model**: preserve the optional `Formal model:` override for `tech-design` or `implement-issue`.
- What the branch files above ask for, for the skills installed or likely to be picked.

Done when every bullet has an answer.

## 2. Present and choose

Summarise what exploration found. Then take the questions in order, one answer each, leading with the
recommended answer so the user can accept it in a word. Skip a question exploration already settled.

1. **Skills.** List the skills with their state (installed / not installed / unavailable, with the
   reason). Installed skills are pre-selected. The user picks any subset; unselecting an installed
   skill removes it. A pick brings the skills it needs, as [skills.md](skills.md) says.
   `create-verification-map` is optional: recommend it when [skills.md](skills.md) says.
2. **The branch files' questions**, for the skills now picked; ask tracker.md's Verify after question 4.
3. **Knowledge base** (`build-up-spec`, `tech-design`, `slice-spec`, `bug-intake`, `intake` or `implement-issue` picked, and no
   `Knowledge base` line yet). Propose what `AGENTS.md` / `CLAUDE.md` says, else the `docs/` directory
   exploration found. With neither, there is no line: the skills carry on without a knowledge base and
   say so.
4. **Backlog** (`build-up-spec`, `bug-intake` or `intake` picked). Propose where new epics and issues are
   filed: a target in the tracker. The user may leave it unset; each skill then asks on its first run
   and records the line itself.
5. **Checks** (`implement-issue` picked and any required commands are missing). Propose the commands
   exploration found to fill the gaps. The user may defer them until the first implementation run.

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
- Each installed entry point and what it is for: `/paas-pulumi-infra-setup` (scaffold infrastructure),
  `/clone-code-repos` (place every repo beside the factory repo), `/build-up-spec` (shape an epic or
  issue), `/tech-design <id>` (settle design independently), `/bug-intake` (bug report to issue),
  `/intake <request>` (route any request), `/implement-issue <issue>` (or ask the agent to pick one up)
  and `/repair-pr <PR URL>` (diagnose a published PR).
- No pack yet ([agents-block.md](agents-block.md)): run `/create-verification-map` when installed; else, with
  `verify-change` installed, show the `apm.yml` entry that adds it. Setup never runs it.
- What the branch files add to the report.
- Re-running `/setup-katana-skills` adds or removes skills, moves every katana entry to setup's ref,
  and rewrites the block in place, so edits belong outside the markers; `/setup-katana-skills tracker`
  changes the tracker settings alone.
