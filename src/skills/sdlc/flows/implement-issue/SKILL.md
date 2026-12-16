---
name: implement-issue
description: "Take one issue to an open PR, built test-first, verified and reviewed. Use when asked to implement or pick up an issue or an epic, or to make a trivial change."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement; https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-license: "MIT, Matt Pocock, see LICENSE-mattpocock-skills; MIT, Matt Pocock, see LICENSE-mattpocock-skills"
---

# Implement issue

Take one **issue** (fetched or pasted in `draft-spec`'s template) to an open PR. Its seams are the testing
seams; its criteria define done. Atomic katana skills execute each step; this flow owns tracker I/O, branch
setup, gates, and fix rounds.

## Requirements

- **`check-ready`, `triage-tech-design`, `draft-design`, `build-issue`, `verify-change`, `review-change`, `address-findings`,
  `open-pr`**, and **`issue-tracker`** (operations named in bold; resolve adapter before first call; when
  unreachable, issue arrives and design leaves as text). Verify each is deployed
  (`.claude/skills/<name>/` or `.agents/skills/<name>/`) before step 1; if missing, stop and name it with
  `/setup-katana-skills`.
- **In a factory repo** (its `AGENTS.md` carries the `<!-- factory-repo:start -->` marker): `resolve-workspace`,
  checked the same way. Without the marker the run needs no resolver and runs as before.
- **On GitHub** (a PR's `origin` there, map PR included): `visual-pr`, which `open-pr` needs, checked the same way.
- **When installed:** `bare-clone-workflow`.

(`build-issue` brings `tdd` + `diagnosing-bugs` and `draft-design` brings `codebase-design` via their own
`apm.yml`.)

## Bindings & routing

Pass session inputs inline in context (issue, PRD, criteria, blockers, approved design, settled
`decisions` as `<question> -> <answer> (<who answered>)` lines). Use the branch-scoped [Run folder](#run-folder)
`<run>` only for durable ports: design model, per-round verification and ledger files, and PR description.

Shared values when present: `base`, `checks` (`Checks:`), `verification-map` (`Verification:`), `adrs`
(accepted ADRs, plus branch-proposed ADRs for review/address), `standards` (`AGENTS.md`/`CLAUDE.md` +
named standards/DoD), `label-map`, `knowledge-base`, `tool` (`Formal model:`), `workspace` (what
`resolve-workspace` returned in step 3).

Default routing: `done` advances; `blocked: <reason>` stops and reports. Apart from `blocked` and missing
skills, stop only at [the design gate](design-gate.md), asking per [interview.md](interview.md); invoking this flow authorizes push and PR.

## 1. Read input

- **Issue** (id/URL): **Fetch an item** (state title, read labels, comments, parent, blockers) + **Epic PRD**
  if under an epic. Pasted issue text runs without a tracker.
- **Epic**: follow [epics.md](epics.md).
- **Free text**: change description.

Keep everything in context. Mark as **bug** if it carries `Severity:` or a `bug` label.

## 2. Check ready

Run `check-ready` with inline item, PRD, blockers (`<id>: <state>`), `label-map`, and `ignore-blockers`
(user-approved stack overrides):

- `done`: `ready: issue` continues; `ready: epic-as-issue` -> [epics.md](epics.md); `ready: trivial` ->
  [trivial.md](trivial.md).
- `blocked`: stop per [not-ready.md](not-ready.md).

## 3. Branch

When `AGENTS.md` carries the `<!-- factory-repo:start -->` marker, first revalidate the issue's repository
scope per [repos/scope.md](repos/scope.md): a new dependency revises the issue before any branch is chosen. Then
settle the design (step 5) and build each target in its own worktree per [repos/build.md](repos/build.md),
then review, fix and open one linked PR per changed repo per [repos/publish.md](repos/publish.md),
instead of steps 8 and 9.

One issue, one branch, one PR from `base` (default branch, stacked blocker branch, or shared integration
branch). If current branch belongs to this issue (carries key or user confirms) and has commits ahead of
`base`, follow [resuming.md](resuming.md). Otherwise:

- **Bare-clone** (`### Worktrees` in katana block or `git worktree list` line 1 ends `(bare)`): add
  worktree from `base` via `bare-clone-workflow`, report its path, and stop to continue there.
- **Plain clone**: require clean tree (else stop naming dirty files), then `git switch -c <branch> <base>`
  from up-to-date `base`.

Carry uncommitted katana-block edits into the new worktree (step 4 commits them). Branch name per
`AGENTS.md`/`CLAUDE.md`, else `<prefix>-<key>-<slug>` (`fix` for bugs, `tech`, `doc`, else `feat`;
lowercase key unless **PR link** parses it from branch name).

## 4. Repo facts

Read `Knowledge base:` from the katana block (else `docs/`; if none, continue and note in PR), and
read implementation commands via `node <skill-dir>/scripts/repo-facts.mjs read` (fallback
`AGENTS.md`/`CLAUDE.md`): `Checks:` (lint, typecheck, build, tests and single-test command),
`E2E:`, `Mutation:`, `Verification:` (passes `verification-map` to `build-issue`, `verify-change` and
`review-change` when set and not `none`), and `Formal model:` (overrides TLA+). Fill any missing configured checks per
[repo-facts.md](repo-facts.md) while keeping any existing `Verification:` line.

## 5. Settle design

Read the approved design in the current issue and applicable PRD, including resolved choices,
model answers and `## Proposed ADRs`. Restore settled answers to `decisions` with their source.
Recheck interfaces, test seams and decisions against current code and accepted ADRs on every
pickup or resume. Keep valid decisions. Bring only new or conflicting choices back to the Engineer.

Run `triage-tech-design` with `item` including labels, `level` (`epic` for epic-as-issue), `prd`,
`adrs`, `adr-conventions` (if repo keeps ADRs), `label-map` and `decisions`. Stop on `blocked`
from either skill.

- `verdict: routine`: no gate. PR triage line = `Design: routine in <issue>`. Go straight to
  step 6; `build-issue` decides any routine seam the issue doesn't list.
- `verdict: significant` whose only entry is `requested`: ask at the
  [design gate](design-gate.md#label-only) whether to draft anyway or clear the label.
- Any other `verdict: significant`, or draft anyway: immediately run `draft-design` with `item`,
  `level`, `prd`, `adrs`, `gaps` (the assessment), `decisions`, `workspace` (when held), `tool` and `model=<run>/model/`
  when modelling is approved. Skip the timing question. On `decision needed`, handle the formal
  model question per [design-gate.md](design-gate.md) and rerun drafting. On `done`, bring the
  draft to the Engineer at that gate. Only after approval and recording, proceed to step 6 with
  PR triage line = `Design: approved at pickup in <issue>`.

## 6. Build

When the repo keeps ADRs, collect Engineer-approved proposals from the issue and PRD that
this change implements, even on `verdict: routine`. Match by decision and covered requirements.
Exclude superseded proposals, decisions already recorded in the repo or on this branch, and
duplicates in this run's `design`. Pass the rest as `approved-adrs` on every build or retry.
Recheck before retrying so a partial build cannot commit the same decision twice.

Run `build-issue` with inline `issue`, `checks`, `prd`, `design` (if approved in step 5), `adrs`,
`adr-conventions` (if repo keeps ADRs), `knowledge-base` (if present), `verification-map` (when
configured), `base`, `decisions` and `output=<run>/build-0.md`:

- `decision needed`: decide it as the implementer by the nearest settled rule (the criterion, ADR,
  standard or approved design that settles the most similar situation), append
  `<question> -> <choice>, per <rule> (implementer)` to `decisions` and rerun (resumes from commits).
  After design approval no implementation choice goes back to a person; the PR lists each such decision.
  An `(implementer)` answer never replaces a person's: when the build contradicts an approved decision,
  answer with that decision, and stop as `blocked` if the build still cannot follow it.

## 7. Hand off the commit

Number the initial verification 0 and any fix cycles 1–3. The implementer calls `verify-change`
with `base`, `checks-report=<run>/build-<n>.md` when available, `output=<run>/checks-<n>.md` and
no evidence. Require every scripted check to pass and any configured mutation run to complete.
Confirm the stamp is clean HEAD and show its full SHA and passing checks before dispatch. For a
fix with no new commit, reuse the previous scripted report.

## 8. Verify independently

Read round state with `node <skill-dir>/scripts/rounds.mjs status <run>` (`<skill-dir>` is this skill's
directory). Start round 0 via `node <skill-dir>/scripts/rounds.mjs begin <run> 0 <sha>` before
dispatch. Resume any active round using its valid outputs. Dispatch a fresh-context verifier
with the base and clean HEAD SHAs, approved issue/PRD, criteria, standards and caller-owned reports.
If fresh context is unavailable, stop and report it. The verifier confirms the pinned checkout and
reuses the scripted results. For missing or stale results, use the [fallback](fix-rounds.md#stale-or-missing-checks).

1. Run `verify-change` with `mode=e2e-only`, `base`, `criteria`, `approvals` (the approved issue,
   PRD and ADRs), `checks-report`, `verification-map` (when configured), `output=<run>/verification-<n>.md`, and
   `evidence=<run>/evidence-<n>/`. Complete the scenario results for this SHA during this round.
2. Run `review-change` with `base`, that `verification`, `issue`, `prd`, `adrs`, `standards`,
   `verification-map` (when configured), `workspace` (when held), any known `contracts`, `output=<run>/review-change-<n>.md` and `coverage=<run>/coverage-<n>.md`.
3. Check returned report stamps against HEAD and parse the ledger with
   `node <review-change dir>/scripts/ledger.mjs parse --input <path>`. Save results and attempts in
   `<run>/attempts.md`, run `node <skill-dir>/scripts/rounds.mjs complete <run> <n> <verified-sha>`,
   then decide the route with `node <skill-dir>/scripts/rounds.mjs route <run> --verification <run>/verification-<n>.md --ledger <run>/review-change-<n>.md --coverage <run>/coverage-<n>.md`
   (omit `--coverage` when no cross-repo coverage file was produced). Route `open-pr` publishes:
   `draft` is `yes` on evidence gaps alone (`open-pr` names each), else `no`. Failed
   checks, failed mutation runs, any `fail` row in `## Evidence` (criterion or mapped `Feature:`
   case), contract failures, or open Important or decision-needed findings start a
   [fix cycle](fix-rounds.md#fix-within-a-cycle) if budget remains. After three cycles, stop before
   publishing and report open findings, prior attempts and the latest commit. If checks fail before
   review, use the [incomplete-round branch](fix-rounds.md#incomplete-round).

## 9. Open PR

Run `open-pr` with the route's `draft`, `base`, `title` (issue title + **PR link** ref), final `ledger`,
`verification`, `coverage` and `evidence` from [fix-rounds.md](fix-rounds.md), `output=<run>/open-pr.md`,
`closing-reference` (**PR link**), `triage-line`, `design` (approved design if offline and
`Decided:` trailers in `git log <base>..HEAD`), and `footer` (`Close <id> on merge` when needed).
Recheck HEAD against the completed round before invoking.

- `done: <url>`: report URL and any evidence gaps.
- `blocked: visual-pr on <url>: <reason>` or `refresh withheld on <url>: <reason>`: report the URL and
  reason, not a refreshed visual; stop.
- Other `blocked`: hand back branch, base, and `<run>/open-pr.md` when written.

## Run folder

`<run>` = `<git-dir>/katana/<branch>/` (`git rev-parse --path-format=absolute --git-dir`), created with
`mkdir -p` before the first disk port. Outside the working tree so `git status` stays clean; persists
across sessions for the round counter, verified SHAs, reports and E2E artifacts. Removed with bare worktree, or by
`branch-shutdown` in plain clones.
