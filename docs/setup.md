# Setting up Katana

For one existing repo, follow the [quick start](../README.md#quick-start). [Platform support](./platforms.md)
lists what each operating system needs.
Use this guide for [choosing what to install](#choosing-what-to-install), [tracker access](#tracker-access), [custom trackers](#custom-trackers),
[board moves](#board-moves), [technical design timing](#when-to-settle-technical-design),
[slicing and feature toggles](#slicing-and-feature-toggles), [language](#language), [setup changes](#what-setup-can-change),
[manual installation](#manual-installation), [factory repos](#factory-repos),
[onboarding](#onboarding), [upgrades](#upgrades), and [troubleshooting](#troubleshooting).

## Choosing what to install

`/setup-katana-skills` offers three goals, or individual skills, and lists the
[Katana and upstream skills](../src/skills/setup-katana-skills/skills.md#goals) behind each one before it installs them.

- **Plan work** installs no delivery skills and asks for no build or test commands. If you later ask to implement
  an issue, Katana tells you to rerun setup and add **Build an issue**. The issue and your code stay as they are.
- **Build an issue** covers `/implement-issue` through to the reviewed PR, without the planning skills.
- **Full workflow** is both, and the recommendation for a first setup.
- **Individual skills** installs the ones you name and the skills they need.

A goal adds to what is installed. To remove skills, unselect them in a later run. No goal includes `wsjf` or
`ux-design` (designer-approved UX handoffs), so select those by name.

### WSJF scoring

`wsjf` ranks work by cost of delay over job size. It is off on a new installation, and while it is off the planning
skills don't look for comparable items, rank anything, or write scores.

To turn it on, select `wsjf` during any `/setup-katana-skills` run and choose the default comparison group.
Planning skills then score new specs and tickets. To turn it off, unselect it: setup clears its `WSJF scope:` line,
and scores already on your tickets stay.

An upgrade keeps what you had: `wsjf` stays on if it was installed, and off if it wasn't.

## Tracker access

Sign in to the tracker your team uses before running `/setup-katana-skills`. Once you pick the
backlog, board, and state mappings, setup offers to verify the connection (built-in or custom):

- **Skip** makes no calls. Configuration is saved unverified when documented support covers the
  required operations. Skills still check access before using the tracker.
- **Read-only** (recommended) checks access, lists targets, and reads issues, labels, and workflow
  states without creating, changing, or deleting anything.
- **End-to-end** also tests writes on temporary `[katana verification <run id>]` items after previewing
  what will run. You choose close-only, safe deletion, or manual cleanup. A temporary file in the shared
  Git directory lists what the run created, so an interrupted cleanup can resume; it is deleted once
  cleanup is verified. Items someone else edited or added children to are skipped and reported.

| Tracker | Access and backlog target |
| --- | --- |
| GitHub Issues | Use `gh` 2.94+. Check `gh auth status` and run `gh auth login` if needed. Choose `owner/repo`. |
| Linear | Connect Linear MCP. Pick a team and optionally a project. |
| Jira Cloud | Connect Atlassian Rovo MCP v2. Choose a project key. |
| GitLab | `glab` 1.128+ and `glab auth status`. Choose `group/project` and specify Free or Premium (includes Ultimate). |

The PR host is independent of the issue tracker: `open-pr` uses `gh` on GitHub or `glab` on GitLab
(or writes a description-only file when no host CLI is used).

## Custom trackers

Choose **Other** for a custom tracker or work ledger. Connect its MCP server, provide its HTTP API
documentation and base URL, or both. Keep secrets in the connected server, environment variables, or
a credential manager — setup records only variable names, never secret values.

Setup reads tool definitions and API docs, previews a Markdown
[adapter](../src/skills/sdlc/tracker/issue-tracker/custom.md) (for example
`docs/agents/trackers/orbit.md`), writes it only after approval, and points `Tracker:` to it. Run
`/setup-katana-skills tracker` later to refresh the adapter while keeping manual edits.

An adapter's `## Capabilities` section records what the connection supports, such as conditional updates
and deletion. Anything unlisted counts as unknown, so existing adapters keep working. When the adapter says
`Connections: MCP only`, agents never fall back to HTTP if the MCP server is unavailable.

## Board moves

Move an issue to **Todo** or **Ready** only when its spec and any required UX design are settled.
An Engineer can pick it up there to finish technical design before coding.

| Katana state | Suggested column | When to use it |
| --- | --- | --- |
| `needs-info` | Backlog | A report needs evidence or an answer. |
| `needs-spec` | Backlog | Scope or acceptance criteria need work. |
| `needs-tech-design` | Todo / Ready | Only technical design remains open on the issue. |
| `needs-ui-design` | Backlog / In Design | A Product Designer still needs to supply UX design. |
| `ready` | Todo / Ready | An issue or an epic built whole is ready for implementation, or an epic has been sliced. |
| `in-progress` | In Progress | Optional execution move when `implement-issue` starts work. |
| `in-review` | In Review | Optional execution move when PRs are published and ready for review. |
| `merged` | QA / Release | Optional move after every required PR has merged. See [after a merge](#after-a-merge). |
| `wontfix` | Canceled | The team closed the item without a change. |

**Overlapping waiting labels stay in waiting columns.** The
[move rules](../src/skills/sdlc/planning/build-up-spec/moves.md) match `wontfix`, `needs-info`,
`needs-spec`, and `needs-ui-design` ahead of `needs-tech-design` and `ready`, so issues with
incomplete specs or pending UX design stay out of **Todo** / **Ready** until those gates clear.

```text
States: needs-info=Backlog, needs-spec=Backlog, needs-tech-design=Todo, needs-ui-design=In Design, ready=Todo
```

Leave a state unmapped to rely on labels alone, or record `States: none` to keep no automated moves.
For GitHub Projects, setup records `Board: <owner>/<number>`.

### After a merge

| `States:` entry | PR links | What happens after the merge |
| --- | --- | --- |
| No `merged` entry | Close the issue | The tracker's own automation runs, as before. |
| `merged=QA` | Do not close it | `check-merge` moves the issue once every required PR has merged into its intended branch. |
| `merged=none` | Do not close it | People move the issue. |

With `merged=<state>`, `open-pr` lists the required PRs in issue comments. Nothing runs in the background:
if a merge happens after `open-pr` stops watching, run `/check-merge <id>`. It moves nothing while a PR
is unopened, open, closed without merging, on the wrong branch, or unreadable.

Some trackers can still close an issue early, for example from a commit message. Setup shows which
tracker setting turns that off.

### When to settle technical design

Routine changes follow existing codebase patterns without a design interruption. When a change
introduces a significant technical decision — a new module or service boundary, durable state/schema
choice, security boundary, external dependency, or hard-to-reverse commitment — settle it before
coding with `tech-design`:

- **During spec drafting** (`/build-up-spec`), choose **now** to run `tech-design` immediately or
  **later** to mark the item `needs-tech-design`.
- **Before implementation**, run `/tech-design <id>` to compare options and save an Engineer-approved
  decision on the issue or epic PRD without writing code.
- **During implementation**, `implement-issue` checks existing patterns and decisions first and
  invokes `tech-design` before coding only when significant choices remain open.
- **During implementation**, record one ADR per new significant approved decision (context,
  alternatives, rationale, consequences) in the owning repo (following repo convention or
  `docs/architecture/adr/`).

An **epic** settles significant technical design before it is sliced or built whole.
Missing UX design allows slicing, tagging only affected child tickets with `needs-ui-design`. It holds
an epic that is built whole.

### Optional UX critique and handoff (`/ux-design`)

Selecting `ux-design` during `/setup-katana-skills` requires APM 0.39.4+ (for per-dependency
`targets:`). It installs target-scoped `impeccable` (using `reference/shape.md` without implicit
engine downloads; APM also exposes standalone `impeccable` in the workspace, which uses its
binary-downloading launcher if invoked outside `/ux-design`) and the individual `design-critique`
and `design-handoff` folders from `anthropics/knowledge-work-plugins` (without plugin connector
actions). Setup flags incompatible upstream pins and explains recovery options without silently
replacing user choices.

With `ux-design` installed, `/build-up-spec` offers four UX paths independently of technical design
(no UX needed, already approved, design now, or defer to a PD); teams without it keep the manual
UX workflow. Standalone `/ux-design <id>` and review-only `/ux-design review <issue or design>`
publish designer-approved handoffs under `## Sources` (leaving `needs-ui-design` removal to the
designer) for `/implement-issue` to verify against.

### Slice an epic or build it whole

`build-up-spec` recommends a strategy in the last interview round. The answer decides how the epic is delivered:

| Choice | On the epic | What happens next |
| --- | --- | --- |
| Vertical or horizontal | A line such as `Slicing: vertical, balanced · Toggles: per feature` | `/slice-spec <id>` proposes the tickets, and `implement-issue` delivers the epic through them. |
| No slicing | `Slicing: none`, then `ready-for-agent` | `/implement-issue <id>` delivers every requirement as one PR per changed repo. |
| Decide later | Nothing | `check-ready` reports the missing strategy. `/slice-spec <id>` settles it, or add a `Slicing: none` line. |

To change the strategy later, run `/slice-spec <id>` and name the new one. Started and finished tickets stay and
count as covered. After you approve the list, it publishes the new tickets first and then closes each unstarted
one it replaces with a link. If the run stops partway, run it again to finish the same list. An epic changed to
`none` is built whole for whatever its remaining tickets don't cover.

`ready-for-agent` waits until no `needs-*` label is left, and an open blocker stops pickup as it does for
a ticket. Whoever adds the `Slicing: none` line by hand, or removes `needs-ui-design` as the last gate, adds
the label too. If your automation picks up everything labelled `ready-for-agent`, it now also picks up these epics.

### Continue an interrupted build

Run `/implement-issue <id>` again. Each commit names the requirement it completes, so the new run finds the
branch, rechecks what is done and builds the rest. If the spec of a finished requirement changed since,
it names the requirement and asks whether to continue or restart. An unattended run stops and reports it.

## Slicing and feature toggles

With `slice-spec` installed, setup saves your defaults in the managed block of `AGENTS.md`:

```markdown
### Slicing

Slicing: vertical, balanced
Feature toggles: Unleash, see docs/toggles.md, per feature
```

- **`Slicing:`** is `vertical, balanced`, `vertical, coarse`, `horizontal` or `none`.
- **`Feature toggles:`** names your toggle solution or links to its conventions, then says whether to plan one
  toggle `per feature` or `per epic`. Write `none` if you have no solution: Katana then plans only the toggles a
  spec names.

If a line is missing or unrecognised, Katana uses `vertical, balanced`, plans toggles only where a solution is
recorded, and tells you so. An epic's own `Slicing:` line always wins over these defaults.

When toggles are planned, the epic's spec gets a rollout plan: what each toggle covers, which slices are released
together, and when the toggle is removed. Katana neither builds nor recommends a toggle system.

Run `/setup-katana-skills slicing` to change only these lines. It previews them before writing.

## Language

Unconfigured repositories default to **English** and need no migration. Teams that want to discuss
requirements and publish business-facing specs in another language can configure any language the
executing agent understands during `/setup-katana-skills`, or update it independently with
`/setup-katana-skills language` (keep, change, or remove without touching installed skills,
`apm.yml`, or tracker settings; cancelling writes nothing).

The managed `## Katana skills` intro keeps the English default, empty/malformed/unavailable
warning and fallback, existing-spec language preservation, and interrupted-publication wording
preservation active even when `### Language` is absent or removed. You can also add `### Language`
manually inside the managed `<!-- katana-skills:start -->` block in `AGENTS.md` (see the
language-agnostic template in
[`agents-block.md`](../src/skills/setup-katana-skills/agents-block.md)). Example for Russian:

```markdown
### Language

Use Russian for conversations, interviews, recommendations, and approval questions. Accept
answers and explicit numbered-gate approvals in Russian under existing approval rules
(explicit active-gate approval only; never ambiguous replies, blanket consent, or superseded
revisions). A personal conversational override applies to conversation only, keeping the
repository's specification language unchanged.

Write new ticket and epic titles, business descriptions, requirements, child tickets, and
acceptance criteria (including EARS phrasing) in Russian alone.

Keep source code, technical identifiers, technical design, PR descriptions, skill names, commands,
structural headings, IDs (`R1`, `AC1`, `Q1`, `r1`), placeholders (`[add ...]`), workflow labels,
readiness rules, and machine-readable markers unchanged. Use the repository glossary for business
terminology.
```

Localized specs keep structural headings, markers, and code identifiers intact while writing
business descriptions and criteria in the configured language:

```markdown
## What to build

Покупатель должен получить электронный чек после оплаты заказа.

## Acceptance criteria

- [ ] AC1. После успешной оплаты `OrderService` должен вызвать `sendConfirmation()` в течение 30 секунд.
```

Changing or removing the repository language preference leaves existing backlog items untouched.

## What setup can change

Run `/setup-katana-skills tracker`, `/setup-katana-skills slicing` or `/setup-katana-skills language` to
adjust only those settings without reinstalling skills.
A full `/setup-katana-skills` run previews every change before writing:

- **Skill selection and migrations.** Existing picks start selected. Setup adds required sibling
  skills and upstream dependencies, aligns Katana entries to setup's tag, migrates moved paths, and
  removes unselected or retired skills. See [choosing what to install](#choosing-what-to-install).
- **Agent instructions.** Setup creates or updates the marker-delimited `## Katana skills` block in
  `AGENTS.md` (and cleans up duplicate managed blocks in `CLAUDE.md` when it references `@AGENTS.md`).
  Instructions outside the markers stay untouched.
- **Preserved consumer files.** Upgrades drop retired Katana-managed block lines and obsolete hooks
  for retired Katana scripts, while **never deleting** consumer-authored verification maps, ADRs,
  tests, runbooks, or custom hooks.
- **Local tracker settings.** For public repos or unknown visibility, setup suggests placing tracker
  settings in a gitignored `CLAUDE.local.md` (or bare-clone container `CLAUDE.md`).
- **Slicing preferences.** With `slice-spec` selected, setup writes the two
  [slicing lines](#slicing-and-feature-toggles) inside the managed block.
- **Language preference.** Defaults to English (no subsection written). Selecting another language
  writes `### Language` inside the managed block; `/setup-katana-skills language` keeps, changes, or
  removes it without touching skills or other settings.
- **PR summary hook.** On GitHub, picking `implement-issue` or `open-pr` brings `visual-pr` and
  offers an optional refresh reminder hook in `.claude/settings.json`. It follows pushes and new PRs from both
  Bash and PowerShell, and a rerun updates it in place beside your own hooks.
- **Worktrees.** Selecting `bare-clone-workflow` in a plain clone offers an explicit opt-in
  conversion to a bare-clone layout. The original files stay in `.bare-conversion/` until the new
  worktree is verified, so an interrupted conversion can be continued or rolled back from any session.

Setup verifies `apm install --frozen` and leaves committing to you. A rerun with the same choices changes no file.

## Manual installation

Install [APM](https://github.com/microsoft/apm#get-started) 0.39.x and register the marketplace
once per machine:

```bash
apm marketplace add Meito-ai/katana-sdlc-skills --name katana
apm marketplace browse katana
```

Install individual skills by name:

```bash
apm install bare-clone-workflow@katana --target claude
apm install branch-shutdown@katana --target claude
```

**Without the marketplace**, install by subpath at an exact release tag:

```bash
apm install "Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills#v0.25.0" --target claude
```

Or declare skills directly in `apm.yml` and run `apm install`:

```yaml
targets: [agent-skills, claude]
dependencies:
  apm:
    - git: Meito-ai/katana-sdlc-skills/src/skills/setup-katana-skills
      ref: v0.25.0
```

**Include Katana siblings and the upstream union.** Each Katana sibling needs its own entry in
`apm.yml` (follow [selection rules](../src/skills/setup-katana-skills/skills.md#what-a-pick-brings-with-it)
and keep every Katana entry at the same tag). For `mattpocock/skills`, keep all needed paths
together in one direct entry so older APM versions (0.32.x) don't drop a subset:

```yaml
- git: mattpocock/skills
  ref: "^1.3.2"
  skills:
    - productivity/grilling
    - engineering/codebase-design
    - engineering/tdd
    - engineering/diagnosing-bugs
    - engineering/code-review
```

Use the [agent block template](../src/skills/setup-katana-skills/agents-block.md) to wire always-on
rules and repo commands. Commit `apm.yml` and `apm.lock.yaml` together and run `apm install --frozen`
in CI.

## Factory repos

A factory repo keeps shared skills, instructions, docs, and pointers to sibling code repositories in
a common team folder.

1. Register the marketplace and install `setup-factory-repo` **user-wide**:

   ```bash
   apm install -g setup-factory-repo@katana --target claude
   ```

2. From the team folder, run `/setup-factory-repo` to scan repos, choose shared material, and review
   the plan before it writes local commits.
3. For later updates, run `/setup-factory-repo` inside the factory repo.

### How a factory repo is found

The `<!-- factory-repo:start -->` block in `AGENTS.md` marks a factory repo regardless of its folder
name. Inside a factory repo, `/setup-katana-skills` automatically adds `resolve-workspace` alongside
planning, design, and delivery skills.

`## Other Repos` lists one pointer per sibling repo (or links area files under `docs/repos/`):

```text
shop-web (storefront): ../shop-web. Clone from git@github.com:acme/shop-web.git if missing. Bare-clone layout.
By area: [backend](docs/repos/backend.md)
```

`../<dir>` resolves relative to the factory repo root (the clone directory, or the bare-clone
container holding `.bare/`). Linked code repos need no `apm.yml`, no Katana skills, and no Katana
block: `resolve-workspace` reads each repo's own `AGENTS.md` / `CLAUDE.md`, CI workflows, ADRs, and
manifests.

For headless delivery, the factory orchestrator should follow the
[Open Factory Spec](https://www.warp.dev/open-source/open-factory-spec). See
[multi-repo workspaces](./orchestration.md#multi-repo-workspaces) for how workers use the
checkouts it supplies. Local factory repos can use the registry above without a `factory.yaml`.

## Onboarding

Clone the repo and run `apm install` at its root. Teammates using the committed `apm.yml` and
`apm.lock.yaml` need no marketplace registration.

In a factory repo, clone it into the team folder, run `apm install`, and run `/clone-code-repos` to
clone missing sibling repos in their configured layouts.

## Upgrades

Refresh the marketplace cache and update the setup skill:

```bash
apm marketplace update katana
apm install setup-katana-skills@katana
```

Then run `/setup-katana-skills` to migrate pins and refresh `AGENTS.md`:

- **Purpose-based paths:** SDLC skills moved from `sdlc/{flows,atomic,adapters,utilities}/` to
  `sdlc/{planning,design,delivery,workspace,tracker}/`.
- **Consolidated skills:** `triage-request` folded into `intake`, `reproduce-bug` into `bug-intake`,
  `draft-slices` into `slice-spec`, `triage-tech-design` and `draft-design` into `tech-design`, and
  `repair-pr` and `assess-pr` into `open-pr`.
- **Retired skills:** `build-issue`, `check-change`, `review-change`, `address-findings`,
  `verify-change`, `verify-behavior`, `create-verification-map`, and `maintain-verification-map` are
  replaced by `implement-issue`, `security-review`, and upstream `tdd`, `diagnosing-bugs`, and
  `code-review` from `mattpocock/skills` (`>= v1.3.2`).
- **Consumer files stay untouched:** setup removes retired Katana pins and obsolete Katana hooks,
  while leaving consumer-authored verification maps, ADRs, tests, and runbooks in place.

Run `apm install --frozen` and commit `apm.yml`, `apm.lock.yaml`, and updated docs together.

If an upgrade stops partway, see [recovery](./platforms.md#when-a-run-stops-partway).

## Troubleshooting

- **No harness detected.** Pass your target explicitly, for example `--target claude` or `--target codex`.
- **A dependency is missing.** Rerun `/setup-katana-skills` and check both Katana sibling entries
  and the `mattpocock/skills` union entry in `apm.yml`.
- **A release ref changed unexpectedly.** Run `apm marketplace update katana` and compare with the
  [published releases](https://github.com/Meito-ai/katana-sdlc-skills/releases).
- **Frozen install fails.** Verify `apm.yml` and `apm.lock.yaml` are committed together and run
  `apm install` locally before re-checking `apm install --frozen`.
