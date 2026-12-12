---
name: implement-issue
description: "Take one issue to an open PR, built test-first, verified and reviewed. Use when asked to implement or pick up an issue or an epic, or to make a trivial change."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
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
- **When installed:** `bare-clone-workflow`; `visual-pr` (used by `open-pr`).

(`build-issue` brings `tdd` + `diagnosing-bugs` and `draft-design` brings `codebase-design` via their own
`apm.yml`.)

## Bindings & routing

Pass session inputs inline in context (issue, PRD, criteria, blockers, approved design, settled
`decisions` as `<question> -> <answer> (<who answered>)` lines). Use the branch-scoped [Run folder](#run-folder)
`<run>` only for durable/file ports: `<run>/model/`, `<run>/verify-change.md`, `<run>/evidence/`,
`<run>/review-change-<n>.md`, `<run>/review-change-<n>.commit`, `<run>/address-findings-<n>.md`, and
`<run>/open-pr.md`.

Shared values when present: `base`, `checks` (`Checks:`), `adrs` (accepted ADRs, plus branch-proposed ADRs
for review/address), `standards` (`AGENTS.md`/`CLAUDE.md` + named standards/DoD), `label-map`,
`knowledge-base`, `tool` (`Formal model:`).

Default routing: `done` advances; `blocked: <reason>` stops and reports. Apart from `blocked` and missing
skills, stop only at [the design gate](design-gate.md); invoking this flow authorizes push and PR.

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

Read from the katana block (fallback `AGENTS.md`/`CLAUDE.md`): `Knowledge base:` (else `docs/`; if none,
continue and note in PR), `Checks:` (typecheck, single test, full suite), `E2E:`, `Mutation:`, and
`Formal model:` (overrides TLA+). Record missing check commands per [repo-facts.md](repo-facts.md).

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
  `level`, `prd`, `adrs`, `gaps` (the assessment), `decisions`, `tool` and `model=<run>/model/`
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
`adr-conventions` (if repo keeps ADRs), `knowledge-base` (if present), `base`, and `decisions`:

- `decision needed`: [back to the gate](design-gate.md#back-to-the-gate) with that choice only, append
  answer to `decisions`, rerun (resumes from commits).

Done when all non-`Repo DoD` criteria pass at their seams, ADRs/docs are committed, and checks pass (apart
from items deferred on a shared integration branch).

## 7. Verify

Run `verify-change` with inline `criteria` (or epic PRD requirements), `base`,
`output=<run>/verify-change.md`, and `evidence=<run>/evidence/`. On any failing check, return to step 6
passing `verification=<run>/verify-change.md`, then re-verify. Done when report stamped with `HEAD` shows
checks passing.

## 8. Review

- **Round 0**: run `review-change` with `base`, `verification=<run>/verify-change.md`, `issue`, `prd`,
  `adrs`, `standards`, `output=<run>/review-change-0.md`. Save `git rev-parse HEAD` to
  `<run>/review-change-0.commit`. Parse ledgers with
  `node <review-change dir>/scripts/ledger.mjs parse --input <path>` (`<review-change dir>` is where
  `review-change` is deployed).
- **Fix rounds**: while any Important finding stays open or a gate decision was built since last review,
  run up to 3 [fix rounds](fix-rounds.md) (also routes decision-needed findings).
- **Final verification**: rerun step 7 with `evidence` unless `<run>/verify-change.md` already has evidence
  stamped with `HEAD`.

Done when no non-escalated Important finding stays open (or user chose to open PR with them) and
`<run>/verify-change.md` holds `HEAD`-stamped evidence.

## 9. Open PR

Run `open-pr` with `base`, `title` (issue title + **PR link** ref), `ledger` (highest
`<run>/review-change-<n>.md`), `verification=<run>/verify-change.md`, `evidence=<run>/evidence/`,
`output=<run>/open-pr.md`, `closing-reference` (**PR link**), `triage-line`, `design` (inline: the
approved design if tracker unreachable, and the `Decided:` trailers in `git log <base>..HEAD`), and
`footer` (`Close <id> on merge` when merge cannot auto-close):

- `done: <url>`: report URL.
- `blocked: visual-pr: <reason>`: report and stop (PR stays open).
- Other `blocked`: hand back branch, base, and `<run>/open-pr.md`.

Done when PR is open (or branch handed back) with description matching `HEAD`.

## Run folder

`<run>` = `<git-dir>/katana/<branch>/` (`git rev-parse --path-format=absolute --git-dir`), created with
`mkdir -p` before the first disk port. Outside the working tree so `git status` stays clean; persists
across sessions for review rounds, `.commit` SHAs, and e2e evidence. Removed with bare worktree, or by
`branch-shutdown` in plain clones.
