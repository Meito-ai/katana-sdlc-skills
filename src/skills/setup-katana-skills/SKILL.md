---
name: setup-katana-skills
description: "Pick which katana skills this repo uses, install them with apm, and wire each one into the repo's agent instructions so it works in this repo's SDLC: its tracker, knowledge base and checks. Converts the clone to the bare-clone layout when bare-clone-workflow is picked."
disable-model-invocation: true
---

# Setup katana skills

Install the katana skills the user picks and **wire** each one into this repo: the always-on rules an
agent must see every session, plus the repo-specific facts a skill defers to the host repo for. A skill
that is installed but not wired is dead weight; wiring is the point.

Keep the footprint minimal: setup writes `apm.yml` and one marker-delimited block in `AGENTS.md` (and
in `CLAUDE.md` when that file does not reference `AGENTS.md`), plus, each only when the user wants it:
one line in a PR workflow doc, one hook in `.claude/settings.json`, a local file holding the tracker
lines (and its `.gitignore` entry), and the host repo's own tracker adapter. It deletes only what the user agreed to: a local
skill a katana skill replaces, and apm's generated output. Whatever a skill's own `SKILL.md` already
says stays out of the block.

The skills this setup manages, all from `Meito-ai/katana-sdlc-skills` at `src/skills/<path>`:

| Skill | `<path>` | Wiring it needs | Available when |
|---|---|---|---|
| `bare-clone-workflow` | `sdlc/flows/bare-clone-workflow` | worktree rules, bootstrap commands, the layout itself | always |
| `branch-shutdown` | `sdlc/flows/branch-shutdown` | one rule naming the default branch | always |
| `visual-pr` | `sdlc/atomic/visual-pr` | the PR description rule | `origin` is on GitHub |
| `outcome-framing` | `sdlc/atomic/outcome-framing` | none: invoked on demand or by `build-up-spec` | always |
| `issue-tracker` | `sdlc/flows/issue-tracker` | the tracker line, and where the tracker lines live | always |
| `wsjf` | `sdlc/atomic/wsjf` | the default comparison scope, which the flows that call it read; never touches the tracker itself | always |
| `verify-change` | `sdlc/atomic/verify-change` | the checks, e2e and mutation lines it reads from the block | always |
| `review-change` | `sdlc/atomic/review-change` | none: it takes the standards and ADR paths as inputs from its caller | always |
| `address-findings` | `sdlc/atomic/address-findings` | none: it takes the ledger, the checks and the standards and ADR paths as inputs from its caller; reads `review-change`'s ledger | always |
| `check-ready` | `sdlc/atomic/check-ready` | none: it takes the item, its PRD and its blockers as inputs from its caller | always |
| `triage-design` | `sdlc/atomic/triage-design` | none: it takes the issue, the PRD and the ADRs as inputs from its caller | always |
| `draft-design` | `sdlc/atomic/draft-design` | none: it takes the `Formal model:` line as an input from its caller; needs `formal-model`, and `codebase-design` from `mattpocock/skills` | always |
| `formal-model` | `sdlc/atomic/formal-model` | none: it takes the `Formal model:` line as an input from its caller | always |
| `record-adrs` | `sdlc/atomic/record-adrs` | none: it takes the file naming the repo's ADR conventions as an input from its caller | always |
| `build-issue` | `sdlc/atomic/build-issue` | none: it takes the checks as an input from its caller; needs `tdd` and `diagnosing-bugs` from `mattpocock/skills` | always |
| `update-docs` | `sdlc/atomic/update-docs` | none: it takes the knowledge base as an input from its caller | always |
| `open-pr` | `sdlc/atomic/open-pr` | none: it takes the ledger, the verification report and the closing reference as inputs from its caller; needs `review-change`, and uses `visual-pr` when installed | always |
| `survey-area` | `sdlc/atomic/survey-area` | none: it takes the knowledge base as an input from its caller | always |
| `restate-input` | `sdlc/atomic/restate-input` | none: invoked by `build-up-spec` and `bug-intake` | always |
| `reproduce-bug` | `sdlc/atomic/reproduce-bug` | none: invoked by `bug-intake` | always |
| `draft-prd` | `sdlc/atomic/draft-prd` | none: it takes the labels and the deferral as inputs from its caller; needs `draft-design` | always |
| `draft-issue` | `sdlc/atomic/draft-issue` | none: it takes the labels and the deferral as inputs from its caller; needs `draft-design` | always |
| `draft-slices` | `sdlc/atomic/draft-slices` | none: invoked by `slice-spec` | always |
| `build-up-spec` | `sdlc/flows/build-up-spec` | the knowledge base and backlog lines; needs `survey-area`, `restate-input`, `draft-prd`, `draft-issue`, `outcome-framing`, `wsjf`, `slice-spec`, `issue-tracker`, and `grilling` from `mattpocock/skills` | always |
| `slice-spec` | `sdlc/flows/slice-spec` | the knowledge base line; needs `survey-area`, `draft-slices`, `draft-issue`, `wsjf` and `issue-tracker` | always |
| `bug-intake` | `sdlc/flows/bug-intake` | the knowledge base and backlog lines; needs `restate-input`, `survey-area`, `reproduce-bug`, `draft-issue`, `wsjf` and `issue-tracker` | always |
| `implement-issue` | `sdlc/flows/implement-issue` | the knowledge base, checks, e2e, mutation and formal model lines; needs `check-ready`, `triage-design`, `draft-design`, `record-adrs`, `build-issue`, `update-docs`, `verify-change`, `review-change`, `address-findings`, `open-pr` and `issue-tracker`; uses `bare-clone-workflow` and `visual-pr` when installed | always |
| `paas-pulumi-infra-setup` | `paas/paas-pulumi-infra-setup` | none: a one-time, user-run scaffold that writes its own pointer line when run | always |

### Moved paths

Skills once published under an area folder. A consumer's `apm.yml` may still pin the old path, which no
longer exists at the new tags:

| Old `<path>` | New `<path>` |
|---|---|
| `sdlc/branch-management/bare-clone-workflow` | `sdlc/flows/bare-clone-workflow` |
| `sdlc/branch-management/branch-shutdown` | `sdlc/flows/branch-shutdown` |
| `sdlc/code-review/visual-pr` | `sdlc/atomic/visual-pr` |
| `sdlc/feature-management/outcome-framing` | `sdlc/atomic/outcome-framing` |
| `sdlc/feature-management/issue-tracker` | `sdlc/flows/issue-tracker` |
| `sdlc/feature-management/wsjf` | `sdlc/atomic/wsjf` |
| `sdlc/feature-management/build-up-spec` | `sdlc/flows/build-up-spec` |
| `sdlc/feature-management/slice-spec` | `sdlc/flows/slice-spec` |
| `sdlc/feature-management/bug-intake` | `sdlc/flows/bug-intake` |
| `sdlc/implementation/implement-issue` | `sdlc/flows/implement-issue` |

The trackers `issue-tracker` ships an adapter for, each at `trackers/<name>.md` in that skill's
directory:

| Tracker | Adapter | Signals |
|---|---|---|
| `linear` | `trackers/linear.md` | a connected Linear MCP server |
| `github` | `trackers/github.md` | a GitHub `origin`; `gh` installed |
| `jira` | `trackers/jira.md` | a connected Atlassian Rovo MCP server; `acli` installed |
| `gitlab` | `trackers/gitlab.md` | a GitLab `origin`; `glab` installed |

This is a prompt-driven skill. Explore, present, confirm, then write. Nothing is committed: the user
reviews and commits the result.

## 1. Explore

Read the repo's actual state; assume nothing.

- **Remote and default branch**: `git remote -v`, `git symbolic-ref --short refs/remotes/origin/HEAD`.
  A non-GitHub `origin` makes `visual-pr` unavailable.
- **apm**: `apm.yml` must exist; without it, stop and say this setup supports apm-managed repos only.
  `apm --version` must be >= 0.16 for a semver `ref:` range.
- **Setup's own pin**: the `apm.yml` entry for `Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills`
  and its `ref:` string. Every skill this run adds gets that exact string. No such entry: ask for the ref.
- **Installed katana skills**: `apm.yml` entries under `Meito-ai/katana-sdlc-skills/src/skills/`, and
  deployed copies in `.claude/skills/<name>/` or `.agents/skills/<name>/`. These arrive pre-selected.
  An entry whose `<path>` is in the **Moved paths** table is installed all the same: it is the skill,
  at its old path. Collect those entries for the preview.
- **Local skills**: `apm.yml` entries `./<path>` (e.g. `./.apm/skills/branch-shutdown`) and directories
  under `.apm/skills/`, whose skill name equals a katana skill's name. apm deploys `.apm/skills/` from
  the project root even without an entry.
- **Layout**: `git worktree list`. A first line ending in `(bare)` means the repo is already a bare
  clone, so there is nothing to convert. Otherwise classify `git status --porcelain`: untracked files
  (`??`) never block, since the conversion inventories and restores them. A tracked change blocks
  unless it is **install residue**: a change to `apm.yml`, `apm.lock.yaml` or `.gitignore`, which is
  what adding setup and running `apm install` leaves behind.
- **Agent instructions**: `AGENTS.md`, `CLAUDE.md`, whether `CLAUDE.md` references `AGENTS.md` (an
  `@AGENTS.md` import or a plain mention), and an existing `<!-- katana-skills:start -->` block in
  either file from an earlier run.
- **Bootstrap signals** (for `bare-clone-workflow`): lockfiles and manifests (`pnpm-lock.yaml`,
  `package-lock.json`, `uv.lock`, `poetry.lock`, `go.mod`, `Cargo.toml`, `Gemfile.lock`, `Makefile`),
  setup sections of `README.md` / `CONTRIBUTING.md`, ignored files a fresh worktree would lack
  (`git ls-files --others --ignored --exclude-standard --directory`: `.env`, local config), and
  symlinks, tracked or ignored (`find . -type l -not -path './.git/*' -not -path './node_modules/*'`):
  each is a symlink candidate.
- **Editor**: `.vscode/`, `.cursor/`, or an existing `*.code-workspace`.
- **Tooling** (for `visual-pr`): `node --version` (>= 20) and `gh auth status`.
- **Claude Code settings** (for `visual-pr`): `.claude/settings.json`, and whether its `PostToolUse` hooks
  already run `visual-pr/scripts/hook.mjs`.
- **PR workflow doc** (for `visual-pr`): a doc describing how PRs are opened here, e.g.
  `CONTRIBUTING.md` or `docs/**/development*.md`.
- **Tracker** (for `issue-tracker` and the skills that need it): the signals in the tracker table
  (the `origin` host, the connected MCP servers, `gh`, `glab` and `acli` on the `PATH`), and where new
  items are filed. An existing `Tracker:` line wins, wherever the tracker lines live. With none, an
  existing `Backlog:` or `WSJF scope:` line naming a Linear team or a GitHub repo settles the tracker
  as `issue-tracker` infers it, so an earlier install keeps its tracker without being asked again.
  Existing `WSJF scope` and `Backlog` lines win too.
- **Visibility** (for the tracker lines): whether the repo is public, from the code host
  (`gh repo view --json visibility`, `glab repo view`), and whether the block already reads
  `Tracker lines: local, see <file>`.
- **Knowledge base** (for `build-up-spec`, `slice-spec`, `bug-intake` and `implement-issue`): an
  existing `Knowledge base` line in the block wins; else what `AGENTS.md` / `CLAUDE.md` says about
  where the repo's docs live (glossary, decision records, a definition of done); else a `docs/`
  directory.
- **Checks** (for `implement-issue`): whether `AGENTS.md` / `CLAUDE.md` already names the commands for
  the typecheck, a single test file and the full suite. If not, the manifests and tool configs that
  define them (package scripts, `Makefile` targets). An existing `Checks` line in the block wins.
  Existing `E2E`, `Mutation` and `Formal model` lines carry over as they are: `implement-issue` records
  the first two on its first run, and `Formal model` is only ever written by a user who wants a tool
  other than the TLA+ default, so setup never proposes them.
- **Upstream pins**: the upstreams the chosen skills declare in their own `apm.yml`: `build-up-spec`
  declares `mattpocock/skills` (`productivity/grilling`), `build-issue` declares `mattpocock/skills`
  (`engineering/tdd`, `engineering/diagnosing-bugs`), `draft-design` declares `mattpocock/skills`
  (`engineering/codebase-design`), `paas-pulumi-infra-setup` declares `pulumi/agent-skills`. For each,
  the `apm.yml` entries of that upstream, in either form:
  - one `git: <upstream>` entry, its `ref:` and its `skills:` list. Its subset silently wins over the
    declared ones, so it must include every path the chosen skills declare.
  - **per-path** entries, one string per skill, e.g. `mattpocock/skills/skills/<category>/<name>#<ref>`.
    Note the ref they share, or that they differ.

Done when every bullet has an answer.

## 2. Present and choose

Summarise what exploration found. Then take the questions in order, one answer each, leading with the
recommended answer so the user can accept it in a word. Skip a question exploration already settled.

1. **Skills.** When exploration collected entries at an old path, list each one first, before
   anything is written: `<old path>` -> `<new path>`, with its `ref:` as it stands. The user's yes to
   the plan covers the rewrite. List the skills with their state (installed / not installed / unavailable, with the
   reason). Installed skills are pre-selected. The user picks any subset; unselecting an installed skill
   removes it. When `visual-pr` is picked but `node` or `gh` failed its check, say which and ask
   whether to install it anyway. Picking `build-up-spec` also picks `survey-area`,
   `restate-input`, `draft-prd`, `draft-issue`, `outcome-framing`, `wsjf` and `slice-spec`. Picking
   `slice-spec` also picks `survey-area`, `draft-slices`, `draft-issue` and `wsjf`. Picking `bug-intake`
   also picks `restate-input`, `survey-area`, `reproduce-bug`, `draft-issue` and `wsjf`. Picking
   `implement-issue` also picks `check-ready`, `triage-design`, `draft-design`, `record-adrs`,
   `build-issue`, `update-docs`, `verify-change`, `review-change`, `address-findings` and `open-pr`.
   Picking `draft-prd` or `draft-issue` also picks `draft-design`; picking `draft-design` also picks
   `formal-model`; picking `address-findings` or `open-pr` also picks `review-change`. Picking any of `build-up-spec`, `slice-spec`, `bug-intake` and
   `implement-issue` also picks `issue-tracker`. A skill that a picked skill needs stays picked: when
   the user unselects one, name the skill that needs it. When a picked skill has a same-name local skill, name it and recommend
   removing it: two skills with one name cannot both deploy.
2. **Upstream pins** (per-path entries found for an upstream that a picked skill declares). Per-path
   entries do not override the declared requirement, so apm resolves a second copy of the upstream and
   deploys the same skill twice. Recommend converting them to one `git: <upstream>` entry whose
   `skills:` list holds every path (relative to the upstream's `skills/` directory), at a ref that
   contains the pinned commit and satisfies the declared range: a release tag when one exists, else a
   commit.
3. **Conversion** (`bare-clone-workflow` picked, repo not yet bare). Recommend converting this clone to
   the bare-clone layout now: the wiring describes that layout. It moves every file in the repo, so get
   an explicit yes. A tracked change other than install residue blocks it: name the files, and the
   user commits or discards them first, then re-runs.
4. **Workspace file** (converting). Recommend yes when the user works in VS Code or Cursor, else no.
5. **Bootstrap** (`bare-clone-workflow` picked). Propose the install command, the files a new worktree
   takes from a sibling worktree, and a verify command (build or test), from the bootstrap signals.
   Per file, propose copy or symlink (symlink for a symlink candidate), and add any condition the user
   names on a copy.
6. **PR workflow line** (`visual-pr` picked, a PR workflow doc found). Recommend adding one line to
   it: open the PR, then write its description with `visual-pr` (it needs the PR to exist and a run
   directory to write to), and refresh it after each push.
7. **Refresh hook** (`visual-pr` picked, the team uses Claude Code). Recommend yes: model invocation
   reliably covers opening a PR but not refreshing it after a later push, and the hook reminds the agent
   whenever a push leaves the description's stamp behind `HEAD`. Other agents ignore the file.
8. **Tracker** (`issue-tracker` picked, and no `Tracker:` line exists or is inferred). List every
   tracker in the tracker table, and "other". When a signal points to one, recommend it and lead with
   it; when none does, list them all without a recommendation.
   - **GitLab**: ask the tier, and record `gitlab (premium)` (Premium or Ultimate) or `gitlab (free)`.
   - **A shipped tracker**: read its adapter and run its `## Check` before drafting the line. When the
     check fails, show the failing command or call and its output, and record the line only once the
     user picks again or accepts it unverified.
   - **Other**: ask the user to describe the tracker (its tool, how an epic, its children and its
     blockers are represented, where a long spec goes, how a PR links an item), then draft an adapter
     in the shape of the `## Adapter file` section of `issue-tracker`'s `SKILL.md`, every operation
     filled from the description or marked `**Fallback.**`, at a path the user confirms
     (such as `docs/agents/tracker.md`). The `Tracker:` line holds that path.
9. **Tracker lines** (the repo is public, or its visibility is unknown, and the lines are not local
   yet). Recommend keeping `Tracker:`, `Backlog:` and `WSJF scope:` out of committed files, in a local
   file that agents load and git ignores: `CLAUDE.local.md`, or in a bare-clone layout the container's
   `CLAUDE.md`, outside every worktree. The committed block then names only where they live:
   `Tracker lines: local, see <file>`. The user may keep them in the block instead.
10. **WSJF scope** (`wsjf` picked). Propose the default comparison scope from the tracker signals: a
   target in the tracker (the adapter's **List targets**). The user may leave it unset; the skill then
   falls back to the target of the item it scores, and the scope line is dropped.
11. **Knowledge base** (`build-up-spec`, `slice-spec`, `bug-intake` or `implement-issue` picked, and no
   `Knowledge base` line yet). Propose what `AGENTS.md` / `CLAUDE.md` says, else the `docs/` directory
   exploration found. With neither, there is no line: the skills carry on without a knowledge base and
   say so.
12. **Backlog** (`build-up-spec` or `bug-intake` picked). Propose where new epics and issues are
   filed: a target in the tracker. The user may leave it unset; each skill then asks on its first run
   and records the line itself.
13. **Checks** (`implement-issue` picked, and `AGENTS.md` / `CLAUDE.md` does not already name them).
   Propose the typecheck, single-test-file and full-suite commands exploration found. The user may
   leave them unset; `implement-issue` then asks on its first run and writes the line itself.

## 3. Draft

Show the user, and let them edit before anything is written:

- the `apm.yml` entries to add and remove, including each per-path conversion and each local skill to
  remove (with its directory);
- the `## Katana skills` block, from [agents-block.md](agents-block.md), keeping only the subsections
  of the chosen skills, placeholders filled;
- the local file and the tracker lines it holds, when the tracker lines are local;
- the host repo's tracker adapter, when the tracker is "other";
- the PR workflow line and the refresh hook, if any.

Read every file in this skill folder before step 4: conversion moves this folder along with the rest of
the repo.

## 4. Convert

Only when the user said yes to the conversion.

Follow the in-place procedure in `bare-clone-workflow`'s `reference.md`. When that skill is not
deployed yet, fetch the procedure without touching the repo: in a scratch directory outside it, write an
`apm.yml` whose one dependency is `Meito-ai/katana-sdlc-skills/src/skills/sdlc/flows/bare-clone-workflow` at
setup's ref (targets: `agent-skills`), run `apm install`, and read
`.agents/skills/bare-clone-workflow/reference.md` there.

Its precondition asks for a clean tree; setup relaxes that to "no tracked change except install
residue" (step 1), and carries the residue across: the reference's step 5 checks out the default
branch from `HEAD`, so right after it, copy each residue file from the backup directory into the new
worktree. They stay uncommitted changes there, for the user to review with the rest of setup's output.

Run it to the end, including its bootstrap-and-verify step with the commands confirmed in step 2, the
`git remote set-head origin --auto` check, and the workspace file when the user wanted one. Keep the
backup directory until verification passes.

From here on, the working tree is `<container>/<default-branch>/`. The session's own directory is now
the container, so address every later file by absolute path inside the new worktree.

Done when `git worktree list` starts with a `(bare)` line, `git status` in the new worktree shows the
same residue changes as before the conversion, and the verify command passed there.

## 5. Install

1. Add each newly chosen skill to `apm.yml` under `dependencies.apm`, next to the setup entry:
   ```yaml
   - git: Meito-ai/katana-sdlc-skills/src/skills/<path>
     ref: <setup's ref, verbatim>
   ```
   Leave the ref of an already-installed skill as it is.
   Rewrite each entry at an old path (see **Moved paths**) to its new path, and give it setup's
   ref: the new path does not exist at the tag the old entry pins.
2. Remove each unselected skill with `apm uninstall Meito-ai/katana-sdlc-skills/src/skills/<path>`.
3. For each local skill the user agreed to remove, delete its directory, its `apm.yml` entry, and its
   deployed output (`.claude/skills/<name>/`, `.agents/skills/<name>/`). The output is generated by
   apm, but apm keeps files it no longer owns as user-edited, so the katana copy would never land.
   First confirm the output is gitignored (`git check-ignore`); when it is tracked, stop and ask.
4. Convert each per-path upstream pin the user accepted into the agreed entry:
   ```yaml
   - git: mattpocock/skills
     ref: <agreed ref>
     skills:
       - <category>/<name>   # one line per former per-path entry
   ```
5. When a chosen skill declares `mattpocock/skills`, make one direct `git: mattpocock/skills` entry
   hold every path the chosen skills declare: add the missing paths to the entry's `skills:` list, or,
   with no entry, create one at the declared `ref:` (`"^1.3.2"`). apm keeps one subset per upstream,
   and a direct entry wins over the skills' own declarations; without one, two skills that declare
   different paths lose one set silently. This never removes a path the entry already holds: the consumer
   may use it for its own work, as with an `engineering/code-review` an older `implement-issue` needed.
6. Run `apm install`. When it stops on a content-hash mismatch for an upstream whose entries this run
   changed, delete that upstream's entries from `apm.lock.yaml` and rerun. Leave the rest of the graph
   at its locked versions, which `apm install --update` would re-resolve.
7. **Verify**: `apm install --frozen` exits 0, and `apm.lock.yaml` holds exactly one package per
   upstream (one `repo_url:` each), and no entry under `dependencies:` or `local_deployed_files:` for
   a skill this run removed or replaced with a katana one.

When a step 7 check fails, regenerate the lock: delete `.claude/skills/`, `.agents/skills/` and
`apm.lock.yaml`, run `apm install`, and verify again. Before deleting, confirm both directories are
gitignored and hold only paths `apm.lock.yaml` lists as deployed; name anything else and ask. Tell the
user the lockfile diff will be large: a fresh lock lists every deployed file.

Done when every chosen skill has a `SKILL.md` under `.claude/skills/<name>/` or `.agents/skills/<name>/`
(and so does every upstream skill they declare), no unselected one does, each replaced local
skill's name holds the katana copy, and both step 7 checks pass.

## 6. Wire

**Pick the files.** `AGENTS.md` always carries the block; create it when missing. `CLAUDE.md` carries
it too only when the file exists and never references `AGENTS.md`: Claude Code reads `CLAUDE.md`
alone, and other agents read `AGENTS.md` alone. A `CLAUDE.md` that references `AGENTS.md` (an
`@AGENTS.md` import or a plain mention) already leads the agent to the block, so leave it untouched, except to delete a block an earlier run left in it. Never
create `CLAUDE.md`.

**Write the block** into each picked file, between the `<!-- katana-skills:start -->` and
`<!-- katana-skills:end -->` markers: replace an existing block in place, or append a new one at the
end of the file. Both files get the identical block. Everything outside the markers is the user's;
leave it byte-for-byte.

**Write the tracker lines' local file** when the user chose one: its own `## Katana skills` block,
between the same markers, holding only the `Tracker:`, `Backlog:` and `WSJF scope:` lines under the
subsections they sit in. Then check it with `git check-ignore <file>`; when git does not ignore it, add
it to `.gitignore` (a bare-clone container's `CLAUDE.md` is outside every worktree and needs nothing).

**Write the host repo's adapter** when the tracker is "other", at the confirmed path.

**Write the PR workflow line** if the user wanted it; remove it when `visual-pr` was unselected.

**Write the refresh hook** if the user wanted it: add this entry to the `hooks.PostToolUse` array of
`.claude/settings.json`, creating the file or the array when missing and keeping every other setting
and hook. Remove the entry when `visual-pr` was unselected or the user declined the hook.

```json
{
  "matcher": "Bash",
  "hooks": [
    {
      "type": "command",
      "command": "f=\"$CLAUDE_PROJECT_DIR/.claude/skills/visual-pr/scripts/hook.mjs\"; [ -f \"$f\" ] && node \"$f\" || true",
      "timeout": 15
    }
  ]
}
```

Done when `AGENTS.md` has the block, `CLAUDE.md` has an identical one exactly when it exists and never
references `AGENTS.md`, the block has a subsection for exactly the chosen skills that have one in
[agents-block.md](agents-block.md), no `{{` is left in it, no committed file holds a tracker line the
user chose to keep local (and git ignores the local file), and `.claude/settings.json` runs the refresh
hook exactly when the user wanted it (`jq empty .claude/settings.json` passes).

## 7. Report

- The skills installed, removed and wired, and the files changed (`git status --short`).
- The step 5 verification: whether `apm install --frozen` passed, the package count per upstream, and
  whether the lock was regenerated.
- Nothing is committed; the user reviews and commits.
- `paas-pulumi-infra-setup` installed: run `/paas-pulumi-infra-setup` to scaffold the infrastructure.
- `build-up-spec` installed: run `/build-up-spec` to shape an epic or an issue.
- `bug-intake` installed: run `/bug-intake` to turn a bug report into an issue.
- `implement-issue` installed: run `/implement-issue <issue>`, or ask the agent to pick an issue up.
- The tracker, whether its check passed or the user accepted it unverified, and where the tracker
  lines live.
- After a conversion: the new worktree path, and that the session must be restarted there, since the
  old directory is now the container. Undoing it is the Rollback section of `bare-clone-workflow`'s
  `reference.md`.
- Re-running `/setup-katana-skills` adds or removes skills and rewrites the block in place, so edits
  belong outside the markers.
