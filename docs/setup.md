# Setting up Katana

For one existing repo, follow the [quick start](../README.md#quick-start).
Use this guide for [tracker access](#tracker-access), [setup changes](#what-setup-can-change),
[manual installation](#manual-installation), [factory repos](#factory-repos),
[onboarding](#onboarding), [upgrades](#upgrades) and [troubleshooting](#troubleshooting).

## Tracker access

Sign in before running `/setup-katana-skills`. Setup checks the selected adapter. If that check
fails, fix the connection and retry, pick another tracker or explicitly accept an unverified setup.

| Tracker | Access and backlog target |
| --- | --- |
| GitHub Issues | `gh` 2.94+ and `gh auth status`. Choose `owner/repo`. |
| Linear | Connect Linear MCP. Pick a team and optionally a project. |
| Jira Cloud | Connect Atlassian Rovo MCP v2. Choose a project key. |
| GitLab | `glab` 1.128+ and `glab auth status`. Choose `group/project` and specify Free or Premium (includes Ultimate). |

For another tracker, explain how to fetch and update issues, store long specs, represent blockers
and connect PRs. Review the proposed adapter and its path in your repo before setup writes it.
The PR host is a separate choice. Opening a PR from the implementation flow uses `gh` on GitHub
or `glab` on GitLab regardless of where you track the issue.

**Labels and board moves.** Choose a backlog for new items and, optionally, a comparison group
for priority scoring (WSJF). If you leave the backlog unset, an interactive spec flow asks where
to publish. Unattended bug intake needs it set in advance. Setup lists missing labels.
The flows offer to create them when needed.

You can map Katana states to board columns in addition to labels. If you map a waiting state,
map `ready` too so the work can leave that column. On GitHub Projects use `field/option`, such
as `Status/Ready`. A failed move leaves the issue in its current column and the flow reports it.

## What setup can change

Installing setup with APM creates or updates the manifest, lockfile and deployed skills.
The subsequent `/setup-katana-skills` session shows a draft for approval before it writes.

- **Skill selection.** Existing selections start checked. Setup adds the dependencies your choices
  need, aligns Katana entries to setup's tag, migrates obsolete paths, and removes deselected skills.
  Replacing a same-name local skill can delete its source directory. Check each proposed removal.
- **Agent instructions.** Setup creates or updates the managed `## Katana skills` block in
  `AGENTS.md`. An existing `CLAUDE.md` gets the same block unless it references `AGENTS.md`,
  in which case setup removes an older duplicate block. Keep your own instructions outside the
  markers. If you use Claude Code and have no `CLAUDE.md`, add one containing `@AGENTS.md`
  so the harness loads those rules.
- **Local tracker settings.** For public repos or unknown visibility, setup suggests putting
  tracker, backlog, state and scoring settings in `CLAUDE.local.md` and ignoring it via `.gitignore`
  if needed. In a bare clone, you can use the container's `CLAUDE.md` outside all worktrees.
  The shared instructions point to the file. Each teammate supplies their local values.
- **PR reminders.** On GitHub, choosing `visual-pr` lets you add a line to an existing PR workflow
  guide and a refresh reminder in `.claude/settings.json`. You can decline the hook. Deselecting
  the skill removes its rule and hook.
- **Worktrees.** Selecting `bare-clone-workflow` in a plain clone offers to move the entire checkout
  into a bare-clone layout. Conversion requires an explicit yes. Review the optional editor workspace,
  bootstrap commands and files to copy or link. Restart in the reported worktree after conversion.

Setup verifies `apm install --frozen` and reports the changed files. Review the lockfile and
instructions before you commit. Later, the first implementation run can ask you to confirm missing
check, end-to-end and mutation commands and commit those settings separately.

## Manual installation

Install [APM](https://github.com/microsoft/apm#get-started) 0.39.x and register the marketplace
once per machine that selects releases.

```bash
apm marketplace add Meito-ai/katana-sdlc-skills --name katana
apm marketplace browse katana
```

For example, to install just the two Git utilities in an existing Claude Code project, run these
in the repo and document the branch layout and worktree bootstrap commands in its agent instructions.

```bash
apm install bare-clone-workflow@katana --target claude
apm install branch-shutdown@katana --target claude
```

Installing a skill alone doesn't run it or wire its rules into the repo. To have setup do the
wiring, install `setup-katana-skills@katana` too and invoke `/setup-katana-skills`.

**Without the marketplace**, use a release tag and the specific skill path. The repository root
doesn't deploy the published skills.

```bash
apm install "Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills#v0.13.0" --target claude
```

Alternatively, add the dependency to `apm.yml` and run `apm install`.

```yaml
targets: [agent-skills, claude]
dependencies:
  apm:
    - git: Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills
      ref: v0.13.0
```

**Resolve dependencies before calling a flow.** APM installs declared upstream dependencies,
but each Katana sibling needs its own entry. For example, manual `intake` needs `survey-area`,
`check-ready`, `triage-request`, `issue-tracker` and the four flows it can call. Include the
dependencies of those flows too. Follow the [selection rules](../src/skills/setup-katana-skills/skills.md#what-a-pick-brings-with-it)
at your installed tag. Keep all Katana entries at that same tag.

An existing pin for `mattpocock/skills` can override what a skill declares. With the current
`intake` selection, keep these paths together in one direct entry under `dependencies.apm`,
preserving any additional paths you already use. APM 0.32 can otherwise silently lose a subset.

```yaml
- git: mattpocock/skills
  ref: "^1.3.2"
  skills:
    - productivity/grilling
    - engineering/codebase-design
    - engineering/tdd
    - engineering/diagnosing-bugs
```

Use the [agent block template](../src/skills/setup-katana-skills/agents-block.md) to wire only
the relevant rules and project facts. Verify the chosen skills and their upstream dependencies
are present under `.agents/skills/` or `.claude/skills/` for your targets. Commit `apm.yml` and
`apm.lock.yaml` together and run `apm install --frozen` in CI.

## Factory repos

A factory repo keeps shared skills, instructions, docs and pointers to the team's other repos.
Put it beside those repos in a common team folder.

1. As team lead, register the marketplace and install setup **user-wide**. A local install in
   the team folder would create an APM project there.

   ```bash
   apm install -g setup-factory-repo@katana --target claude
   ```

2. Ensure Git and Node.js are available. For GitHub, `gh auth status` lets the inventory see
   repository visibility. Optionally clone an empty `<org>-factory` repo into the team folder
   to reuse an existing remote.
3. From the team folder run `/setup-factory-repo`. Choose the repos, shared material and agent
   targets. Review the proposed moves and removals, including any user-level copies. Only an
   approved plan changes files.
4. The skill commits locally in the factory repo and creates separate cleanup branches and
   worktrees for affected child repos. Review the commits, create a remote if needed and push
   the approved branches yourself.

For later changes run `/setup-factory-repo` **inside the factory repo**. Its manifest already
includes the skill. The rerun refreshes pointers and offers to move newly shared files.

## Onboarding

Clone the repo and run `apm install` at its root. A teammate using the committed pins needs
no marketplace registration. Set up local tracker access if the shared instructions refer to
local settings.

For a factory repo, clone it into the team folder and install there. Run `/clone-code-repos`
inside that clone or one of its worktrees. Review each proposed clone or move. If a matching
remote is already elsewhere in the inventory, you can move the checkout, make a fresh clone or
skip it. The skill respects each pointer's layout and leaves conflicting paths alone.

## Upgrades

From the repo, refresh the marketplace cache and update the setup skill.

```bash
apm marketplace update katana
apm install setup-katana-skills@katana
```

Rerun `/setup-katana-skills` to align the remaining entries. Review moved, merged and retired
paths and check your own orchestrator against the [atomic contracts](./atomic-skills.md).
Verify a frozen install and commit the manifest and lockfile together. Teammates can run
`apm install` after pulling the changes.

## Troubleshooting

- **No harness detected.** Specify your target, for example `--target claude`. If a skill is
  missing in the agent, check the deployed `SKILL.md` and start a new session.
- **A dependency is missing.** Rerun setup and check both the selected Katana siblings and
  upstream versions and paths. Old consumer pins may win silently.
- **A release ref changed.** Refresh the marketplace cache and compare the proposed pin with
  the [published release](https://github.com/Meito-ai/katana-sdlc-skills/releases). Investigate
  any unexpected change before accepting a replacement.
- **Frozen install fails.** Review the manifest and lockfile together. Setup can regenerate
  the lock and deployed directories after checking they contain only ignored, managed files.
  Preserve local edits before approving cleanup and review the resulting lockfile diff.
