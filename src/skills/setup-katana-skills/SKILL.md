---
name: setup-katana-skills
description: "Pick the katana skills this repo uses, install them with apm, migrate moved or retired pins, and wire each into the repo's agent instructions. Converts to bare-clone layout when picked."
disable-model-invocation: true
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Setup katana skills

Install the katana skills the user picks, migrate or remove old pins and hooks, and **wire** each skill into
this repo: the always-on rules an
agent needs every session plus repo-specific facts (tracker, knowledge base, checks).

Keep the footprint minimal and **preserve user customizations**: write `apm.yml` and one
marker-delimited block in `AGENTS.md` (and `CLAUDE.md` only if it exists without referencing
`AGENTS.md`), plus — only when approved — one line in a PR workflow doc, the optional `visual-pr`
hook in `.claude/settings.json`, a local tracker-lines file (and its `.gitignore` entry), and any
custom tracker adapter. Never delete consumer-authored verification maps, ADRs, tests, runbooks,
custom hooks, or prose outside the managed markers.

[skills.md](skills.md) lists all managed skills, their paths, wiring, and dependencies. Read each
branch file below whenever its condition holds:

| File | Read when |
|---|---|
| [bare-clone.md](bare-clone.md) | `bare-clone-workflow` is picked |
| [visual-pr.md](visual-pr.md) | `visual-pr` is picked or installed |
| [tracker.md](tracker.md) | `issue-tracker` or `wsjf` is picked or installed, or a setup-managed `WSJF scope:` line exists |
| [upstream-pins.md](upstream-pins.md) | a picked skill declares an upstream, or step 5 check fails |
| [migrations.md](migrations.md) | `apm.yml` pins a moved, consolidated, or retired path, or a local skill collides |
| [factory-repo.md](factory-repo.md) | `AGENTS.md` has a `<!-- factory-repo:start -->` block |
| [reconfigure.md](reconfigure.md) | invoked as `/setup-katana-skills tracker`, or tracker Keep is declined in step 2 |
| [language.md](language.md) | invoked as `/setup-katana-skills language`, or when `### Language` is invalid or unavailable |
| [slicing.md](slicing.md) | `slice-spec` is picked or installed, or invoked as `/setup-katana-skills slicing` |

Explore, present, confirm, then write. Leave changes uncommitted.

## 1. Explore

Check the first four points first, in focused modes too. Where one fails, stop: name what is missing or
outdated, how to get it, and this command as the step to rerun.

- **Environment**: the operating system, and the shell your command tool uses: a POSIX shell or PowerShell
  (`$PSVersionTable.PSVersion` >= 7.4).
- **Programs**: `git --version` (>= 2.31), `node --version` (>= 20, <https://nodejs.org>) and `apm --version`
  (>= 0.32.0, <https://github.com/microsoft/apm#get-started>).
- **Interrupted conversion**: settle a `.bare-conversion` folder in the repository root or the container by
  [bare-clone.md](bare-clone.md#step-4-convert).
- **`apm.yml`** in the root: setup supports apm-managed repos only.
- **Remote and default branch**: `git remote -v`, `git symbolic-ref --short refs/remotes/origin/HEAD`
  (unset: ask).
- **Setup's own pin**: its `apm.yml` entry and ref, which every katana entry gets
  ([skills.md](skills.md); ask if missing).
- **Installed, moved, consolidated, and retired katana skills**: `apm.yml` entries and deployed
  copies under `.claude/skills/` or `.agents/skills/` (check [migrations.md](migrations.md)).
- **Local skills**: `./<path>` entries or `.apm/skills/` directories colliding with a katana skill
  name ([migrations.md](migrations.md)).
- **Layout**: `git worktree list` (first line ending `(bare)` means already bare-clone).
- **Agent instructions & hooks**: `AGENTS.md`, `CLAUDE.md` (whether it references `AGENTS.md`),
  any existing `<!-- katana-skills:start -->` block (checking `### Language`, English when absent, by
  [language.md](language.md#validation-and-fallback), and `### Slicing` by
  [slicing.md](slicing.md#values)), and `.claude/settings.json` (noting any obsolete Katana hooks
  while preserving user hooks). Two blocks, or a marker without its pair: ask which text is setup's.
- **Knowledge base**: existing `Knowledge base:` line, else where `AGENTS.md`/`CLAUDE.md` points,
  else `docs/`.
- **Checks** (for `implement-issue`): find required lint, typecheck, build, full-suite, and
  single-test commands in `AGENTS.md`/`CLAUDE.md`, then manifests/tool configs; preserve any
  existing `E2E:` line.
- What each relevant branch file asks for.

## 2. Present and choose

Summarise findings and settle open choices per [interview.md](interview.md):

1. **Skills & migrations**: show installed, moved, consolidated, and retired pins first
   ([migrations.md](migrations.md)); installed and migrated skills start selected. Then ask what to
   install: **Plan work**, **Build an issue**, **Full workflow** (recommended on a first setup),
   individual skills from the table, or, on a rerun, nothing new (recommended). Show every Katana and
   upstream skill each goal adds ([skills.md](skills.md#goals)); before going on, list what individual
   picks bring. Offer `wsjf` and `ux-design` separately.
2. **Branch file questions** for the chosen skills (ask `tracker.md`'s Verify after question 4).
3. **Knowledge base** (when a planning/delivery skill is picked and no line exists yet).
4. **Backlog** (`build-up-spec`, `bug-intake`, or `intake` picked; optional — can be set on first
   run).
5. **Checks** (`implement-issue` picked and required commands are missing; optional to defer).
6. **Slicing** (`slice-spec` picked): the questions of [slicing.md](slicing.md).
7. **Language** (default English; omits `### Language`): if a valid `### Language` exists, recommend
   **Keep** and offer **Keep**, **Change**, or **Remove**; if invalid, offer **Replace** or
   **Remove**; if absent, recommend **English** (default) or any language the executing agent
   understands. Validate non-English input before step 3 (on invalid or unavailable input, read
   [language.md](language.md)). Existing backlog items are never translated.

## 3. Draft

Show for approval before writing:
- exact `apm.yml` additions, upgrades, path migrations, retired-pin removals, upstream union entries,
  and any local-skill removals;
- the `## Katana skills` block from [agents-block.md](agents-block.md) (chosen subsections and
  `### Language` when configured);
- any obsolete Katana hooks/settings to remove, plus branch-file drafts.

Teammates on Windows, macOS and Linux share what you write. Write each command so that Bash, Zsh and
PowerShell 7 all run it: programs with single-quoted arguments, joined by `&&`; no heredoc, `$(...)`,
`NAME=value` prefix or `cp`. Keep a project command that cannot be written so, and say in the draft where it
does not run.

## 4. Convert

Only if the user approved bare-clone conversion: follow [bare-clone.md](bare-clone.md).

## 5. Install

1. Update `dependencies.apm` per [skills.md](skills.md), [migrations.md](migrations.md), and
   [upstream-pins.md](upstream-pins.md): migrate moved/consolidated entries, uninstall retired or
   unselected skills, align all katana pins to setup's ref, and maintain upstream union pins.
2. Run `apm install`.
3. **Verify**: `apm install --frozen` exits 0, `apm.lock.yaml` holds expected upstream pins with
   each selected target receiving its declared capabilities, and no removed or retired skill
   remains in `apm.yml`, `apm.lock.yaml`, or deployed skill folders.

## 6. Wire

Write the approved `## Katana skills` block between `<!-- katana-skills:start -->` and
`<!-- katana-skills:end -->` in `AGENTS.md` (creating it if missing) and in `CLAUDE.md` only when
`CLAUDE.md` already exists without referencing `AGENTS.md` (if it references `AGENTS.md`, remove
any stale duplicate block there). Leave every line outside the markers untouched.

Apply the approved branch-file drafts (local tracker file, custom adapter, PR workflow line,
optional `visual-pr` hook) and remove any approved obsolete Katana hooks in `.claude/settings.json`.

Change every entry, line and block in place: a rerun with the same choices changes no file.

## 7. Report

- Skills installed, migrated, removed, and wired; configured language (or default English); changed
  files (`git status --short`), none committed yet; `apm install --frozen` result.
- Installed entry points: `/intake`, `/build-up-spec`, `/bug-intake`, `/slice-spec`, `/wsjf`,
  `/tech-design`, `/ux-design`, `/implement-issue`, `/open-pr`, `/check-merge`, `/security-review`,
  `/clone-code-repos`, `/paas-pulumi-infra-setup` (only those installed) plus branch-file notes.
- Rerunning `/setup-katana-skills` adds a goal or skill and updates pins and the block;
  `/setup-katana-skills tracker`, `slicing` or `language` updates those settings alone.
