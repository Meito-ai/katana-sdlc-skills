# Setting up Katana

For one existing repo, follow the [quick start](../README.md#quick-start).
Use this guide for [tracker access](#tracker-access), [custom trackers](#custom-trackers),
[board moves](#board-moves), [setup changes](#what-setup-can-change),
[manual installation](#manual-installation), [factory repos](#factory-repos),
[onboarding](#onboarding), [upgrades](#upgrades) and [troubleshooting](#troubleshooting).

## Tracker access

Sign in to the tracker your team uses before running `/setup-katana-skills`. Once you pick the
backlog, board and state mappings, setup offers to verify the connection, built-in or custom:

- **Skip** makes no calls. The configuration is saved unverified when its documented support
  covers the required operations. Flows still check access before they use the tracker.
- **Read-only** (recommended) checks access, lists targets and reads issues, labels and workflow
  states. It creates, changes and deletes nothing.
- **End-to-end** also writes. Setup first lists the writes, the notifications, webhooks and
  automation they may trigger, and what cleanup cannot undo. You choose the destination, ideally
  a sandbox, and approve. It works only on test issues titled `[katana verification]` and a test
  label of its own. Afterwards it deletes the issues or closes them, and deletes the label where the
  tracker allows it. It links anything left behind.

The report marks each of the 12 tracker operations verified, documented but untested, failed or
unsupported, with evidence and no credentials. A successful read never counts as write access.
If a check fails, retry, fix the connection and continue, save unverified when the required
operations are supported, or cancel. A failed check never replaces your current configuration,
and cancelling it does not undo approved test writes, which the report lists apart.

| Tracker | Access and backlog target |
| --- | --- |
| GitHub Issues | Use `gh` 2.94+. Check `gh auth status` and run `gh auth login` if needed. Choose `owner/repo`. |
| Linear | Connect Linear MCP. Pick a team and optionally a project. |
| Jira Cloud | Connect Atlassian Rovo MCP v2. Choose a project key. |
| GitLab | `glab` 1.128+ and `glab auth status`. Choose `group/project` and specify Free or Premium (includes Ultimate). |

The PR host is a separate choice. Opening a PR from the implementation flow uses `gh` on GitHub
or `glab` on GitLab regardless of where you track the issue.

Choose a backlog for new items and, optionally, a comparison group for priority scoring
(WSJF). If you leave the backlog unset, an interactive spec flow asks where
to publish. Unattended bug intake needs it set in advance. Setup lists missing labels.
The flows offer to create them when needed.

## Custom trackers

Choose **Other** for a tracker or work ledger your team built. Connect its MCP server, have
its HTTP API documentation and base URL ready, or both. An API-only tracker needs no MCP server.
Keep credentials in the connected server, an environment variable or a credential manager.
Setup records only the source's name, such as `ORBIT_TOKEN`, never the secret.

Setup reads the tool definitions and API documentation first, then asks only about what they
leave open, such as which label marks an epic. It prefers MCP and uses the API to fill gaps.
Its compatibility report covers all 12 tracker operations, one row each: native, fallback,
missing, or documented but untested.
The tracker must support fetching, searching, creating, updating and closing items, reading and
writing comments, and managing labels or equivalent metadata. If one of these is missing, setup
explains the gap and how to close it. It then offers to save the adapter only as an inactive draft,
and your current settings stay.

Setup then previews a Markdown
[adapter](../src/skills/sdlc/adapters/issue-tracker/custom.md) and its path, such as
`docs/agents/trackers/orbit.md`. You can pick another shared or gitignored path. It writes the
file only after you confirm, and `Tracker: docs/agents/trackers/orbit.md` then points flows to it.
Then pick the backlog, board and state mappings from what discovery found, and setup offers to
verify the connection as described in [tracker access](#tracker-access). To refresh the adapter
later, run `/setup-katana-skills tracker` and choose **Refresh adapter**. Setup shows the diff, keeps your
manual edits and asks about each conflict. If the refresh finds a required operation missing, it
explains the gap, writes nothing and keeps the current adapter.

## Board moves

Move an issue to **Todo** or **Ready** only when the spec and any required UX design are
settled. An Engineer can pick it up there to finish the technical design before coding.

When setup asks about **States**, it shows the current and proposed destination for each
state. Valid choices are kept; a column your workflow no longer has is flagged with a suggested
replacement. Pick one existing column per state, or add, change and remove states one at a time. Use the same column for `needs-tech-design` and `ready` when
technical design is the only open question.

| Katana state | Suggested column | When to use it |
| --- | --- | --- |
| `needs-info` | Backlog | A report needs evidence or an answer. |
| `needs-spec` | Backlog | The scope or acceptance criteria need work. |
| `needs-tech-design` | Todo / Ready | Only technical design remains open on the issue. |
| `needs-ui-design` | Backlog / In Design | A Product Designer still needs to supply the UX design. |
| `ready` | Todo / Ready | An issue is ready for implementation or an epic has been sliced. |
| `in-progress` | In Progress | Optional execution move: `implement-issue` starts its first build once design is settled. |
| `in-review` | In Review | Optional execution move: every expected PR (including any home map PR) is published, open and non-draft. |
| `wontfix` | Canceled | The team has decided to close the item without a change. |

`in-progress` and `in-review` are offered independently during setup and reconfiguration: map either,
both, or neither (leaving them unmapped to rely on native tracker/PR automation). Execution moves
preserve all existing labels (including `ready-for-agent`), except GitLab scoped workflow labels in the
same scope.

**Check for overlapping labels before enabling automatic moves.** The current
[move rules](../src/skills/sdlc/flows/build-up-spec/moves.md) pick `needs-tech-design`
ahead of `needs-ui-design` and `needs-spec`. If your team combines these labels, leave
`needs-tech-design` unmapped and move the issue manually once the spec and UX gates clear.
Otherwise the issue can reach **Todo** too early. Missing UX design still blocks the build.

For teams that apply `needs-tech-design` only after those gates clear, setup can record
this example under **Issue tracker**. Map `ready` whenever you map any of the first four states.

```text
States: needs-info=Backlog, needs-spec=Backlog, needs-tech-design=Todo, needs-ui-design=In Design, ready=Todo
```

The flows keep labels for agents and automation. For example, an issue labeled
`ready-for-agent` uses the `ready` mapping. Leave a state unmapped to use labels alone.
If the tracker has no workflow states or you choose no moves, setup records `States: none`, so
a rerun keeps that choice.

GitHub files issues in a repository but moves them on a Project board, so setup also asks
which Project to use and records it as `Board: <owner>/<number>`. Two Projects can then both have
a `Status/Ready` option without being confused. Without a `Board:` line, GitHub moves are
skipped and reported.

A flow can work on an issue outside your default project. Before moving it, the flow checks
that issue's own workflow: its Linear team, its Jira transitions, its GitLab project's labels,
or whether it is already on the GitHub board. A move that doesn't fit is skipped and reported,
and your settings stay as they are.

Use a team status in Linear, a reachable destination status in Jira Cloud, a field and option
such as `Status/Ready` in GitHub Projects, or a scoped label such as `workflow::ready` in GitLab.
If a mapped move fails, the flow reports the item and state and leaves the ticket in its
current column.

### When to settle technical design

Once the expected behavior is clear, `/build-up-spec` runs
[`triage-tech-design`](./atomic-skills.md#triage-tech-design). It asks whether the change holds
a decision worth an architecture decision record (ADR): a new pattern or module boundary, a
choice between defensible alternatives, or a commitment that is hard to reverse. The repo's
ADR conventions replace that rubric when they define significance. Implementation repeats the
check against current code and calls `draft-design` immediately if a decision is significant.

If every choice is **routine**, because it follows an existing pattern, an accepted ADR
decides it, or it is local and reversible, the agent drafts the interfaces and test seams
itself. Spec review shows each one as agent-chosen with the prior art it follows. No Engineer
approval or design question is needed, and `needs-tech-design` stays off the item. The spec
and UX gates still apply. During the build, `build-issue` decides any new routine seam and
lists it in the PR.

If a decision is **significant**, the agent explains it and asks once unless timing is already agreed.

> Do you want to settle the technical design now or leave it for an Engineer later?

Choose **now** to run `draft-design` and resolve the choices with an Engineer or delegate.
Choose **later** to skip engineering questions and mark the item `needs-tech-design`.
Either way, the agent asks about UX separately.

For a deferred issue the Engineer has two options.

- **Before implementation**, run `/tech-design <id>` to settle interfaces, test boundaries
  and rollout. Review the proposed patch and choose approve, edit or stop. This can happen
  while the PD works on UX. The flow saves only after approval and leaves priority intact.
- **During implementation**, run `/implement-issue <id>`. After readiness checks, the agent
  drafts the missing design. The Engineer resolves open choices and approves the proposal
  before the agent writes code.
- **After publication**, `implement-issue` hands the PR to `repair-pr`, which setup installs with
  it, and watches it for up to 30 minutes, repairing what the change caused. Run `/repair-pr <URL>`
  yourself to check a published PR again later or to continue where a handoff stopped, including
  after someone else pushed to it.

The `needs-tech-design` label counts as a request for design. If it is the only reason a
change is significant, `/tech-design` and `/implement-issue` ask whether to **draft anyway**
or **clear the label**, so a stale label doesn't force an Engineer gate.

An **epic** needs its technical design before slicing. After `/tech-design <id>` saves the
design in the PRD, run `/slice-spec <id>` separately. Missing UX design allows slicing but
blocks implementation of affected tickets.

Keep the design in the issue or epic requirements document. During implementation, record
significant architectural decisions that the change puts into practice. In repos that keep
architecture decision records (ADRs), `build-issue` commits approved ADRs separately before
code. After coding, it updates affected documentation in the configured knowledge base.

## What setup can change

To change only the tracker settings, run `/setup-katana-skills tracker`, or ask for the change
during setup. It skips skill selection and installation. You can keep, change or remove the
tracker, change the team, project or board, edit state mappings or the WSJF scope, move the
settings between the shared block and a local file, refresh a custom adapter or verify access
without repeating setup.
Setup previews every affected setting and file, and writes nothing until you confirm.
Cancelling leaves your configuration as it was. Removing the tracker keeps the installed skills
and any adapter file. Changes apply to later flow runs only: existing tickets aren't moved.
A full `/setup-katana-skills` run shows your current tracker settings and recommends keeping them.
It flags state mappings your workflow no longer has, and still asks for settings a newly picked
skill needs. If you decline, you change the settings in the same run, and setup then carries on.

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
- **PR reminders.** On GitHub, picking `implement-issue`, `repair-pr` or `open-pr` brings `visual-pr`, which they
  need to publish. In a factory repo, a linked repo on GitHub is enough. Choosing it lets you add a line to an existing PR workflow
  guide and a refresh reminder in `.claude/settings.json`. You can decline the hook. Deselecting
  the skill removes its rule and hook.
- **Verification pack.** `create-verification-map` is an optional pick, offered beside
  `implement-issue` and `verify-behavior` when the repo, or a factory repo's product, has something
  to run. Setup never runs it or launches your product: it names `/create-verification-map` in its
  report. That flow drafts a pack, proves it live and, on your approval, records it with a
  `Verification:` line in the application repository. From a factory repo, it records one product
  map, proved at pinned revisions of the child repos, in the factory repo itself. Setup keeps an
  existing `Verification:` line, including a custom path or `none`, whenever it rewrites the block.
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
apm install "Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills#v0.21.1" --target claude
```

Alternatively, add the dependency to `apm.yml` and run `apm install`.

```yaml
targets: [agent-skills, claude]
dependencies:
  apm:
    - git: Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills
      ref: v0.21.1
```

To use `/tech-design` alone, select it during setup or install it alongside `survey-area`,
`triage-tech-design`, `draft-design` and `issue-tracker`. Configure tracker access and use Node.js 20+ for the
handoff preview. Selecting `build-up-spec` or `slice-spec` includes `tech-design` automatically.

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

### How a factory repo is found

The `<!-- factory-repo:start -->` block in the factory repo's `AGENTS.md` marks it. The folder
name plays no part: `platform-docs` works as well as `acme-factory`. `/setup-katana-skills`, run in a
repo with the block, lists the linked repos and adds `resolve-workspace` to every flow you pick. A
repo without the block needs no `resolve-workspace`: its flows run as before.

The block's `## Other Repos` section holds one pointer line per linked repo. Past about 20 repos it
links area files under `docs/repos/` instead, each with its own `## Other Repos` pointer lines; the
skills read both forms.

```text
shop-web (storefront): ../shop-web. Clone from git@github.com:acme/shop-web.git if missing. Bare-clone layout.
By area: [backend](docs/repos/backend.md)
```

`../<dir>` resolves against the factory repo's own folder: the clone itself in a plain layout, or the
container holding `.bare/` in a bare-clone layout, never one of its worktrees. Every repo therefore
sits beside it in the team folder, in either layout:

```text
team/
├── acme-factory/          bare-clone home: .bare/, main/, feat-x/
├── shop-web/              bare-clone linked repo: .bare/, main/, feat-y/
└── orders-api/            plain linked repo
```

A bare-clone repo may hold many worktrees. The flows read and run it in the worktree on its default
branch, and fall back to that branch's committed files when no worktree has it checked out. A plain
clone works the same way: on its default branch it is its own checkout; on another branch it reports
`Checkout: none (on <branch>)` and is read from its default branch's committed files. The factory repo
itself is read in the worktree you run from.

### Resolving a linked repo without installing Katana there

A linked repo needs no `apm.yml`, no Katana skill and no Katana block. `resolve-workspace` reads its
own `AGENTS.md` or `CLAUDE.md`, its CI and its manifests. Take `orders-api` above: a plain clone with
a `README.md`, a `package.json` whose scripts are `test` and `build`, and a CI job `check` that runs
`npx tsc --noEmit`. For the item "show the order total on the checkout page", run from any worktree
of the factory repo, it returns:

```markdown
Workspace: factory
Team folder: /home/dev/team
Fetched: no
Knowledge base: /home/dev/team/acme-factory/main/docs
Standards: /home/dev/team/acme-factory/main/AGENTS.md
ADRs: none
Map: none
Blocking: none

## acme-factory
Role: home
Layout: bare-clone
Path: /home/dev/team/acme-factory
Checkout: /home/dev/team/acme-factory/main (main)

## shop-web
Role: target
Evidence: item: "on the checkout page"; code: renderCheckout
Layout: bare-clone
Path: /home/dev/team/shop-web
Checkout: /home/dev/team/shop-web/main (main)
Worktrees: /home/dev/team/shop-web/feat-y, /home/dev/team/shop-web/main
Default branch: origin/main
Available: yes
...

## orders-api
Role: target
Evidence: item: "the order total"; code: getOrder returns the order without a total
Remote: git@github.com:acme/orders-api.git
Layout: plain
Path: /home/dev/team/orders-api
Checkout: /home/dev/team/orders-api (main)
Default branch: origin/main
Available: yes
Instructions: none
Standards: none
ADRs: none
Commands:
- typecheck: `npx tsc --noEmit` (.github/workflows/ci.yml: job check)
- build: `npm run build` (package.json scripts)
- test: `npm test` (package.json scripts)

## payments
Role: dependency
Evidence: code: orders-api payments-client charges through payments
Remote: git@github.com:acme/payments.git
Layout: plain
Path: /home/dev/team/payments
Available: no (not on disk; clone from git@github.com:acme/payments.git)
Effect: evidence gap
done
```

A missing dependency is an evidence gap; a missing target reads `Effect: blocks implementation` and
is listed under `Blocking:`. Run `/clone-code-repos` to clone either. An orchestrator can write the
same bindings itself, as [orchestration](./orchestration.md#repositories-a-work-item-spans)
describes.

## Onboarding

Clone the repo and run `apm install` at its root. A teammate using the committed pins needs
no marketplace registration. Set up local tracker access if the shared instructions refer to
local settings.

For a factory repo, clone it into the team folder, plain or as a bare-clone container, and install
there. Run `/clone-code-repos` inside that clone or one of its worktrees. Review each proposed clone or move. If a matching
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
