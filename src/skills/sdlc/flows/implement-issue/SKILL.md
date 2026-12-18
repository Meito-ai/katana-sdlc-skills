---
name: implement-issue
description: "Take one issue to an open PR, built test-first, verified and reviewed. Use when asked to implement or pick up an issue or an epic, or to make a trivial change."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement; https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-license: "MIT, Matt Pocock, see LICENSE-mattpocock-skills; MIT, Matt Pocock, see LICENSE-mattpocock-skills"
---

# Implement issue

Take an issue to an open PR, using its test seams and criteria. This flow owns tracker
I/O, branch setup, gates and fix rounds. Atomic skills execute the steps.

## Requirements

- **`check-ready`, `triage-tech-design`, `draft-design`, `build-issue`, `check-change`, `verify-behavior`, `review-change`,
  `address-findings`, `open-pr`, `repair-pr`**, and **`issue-tracker`**. Resolve the adapter before bold tracker operations.
  Offline, take the issue and return the design as text.
- **In a factory repo** (`<!-- factory-repo:start -->` in `AGENTS.md`): `resolve-workspace`.
  Without the marker the run needs no resolver.
- **On GitHub** (map PR included): `visual-pr` for `open-pr`.
- **When installed:** `bare-clone-workflow`.

Before step 1, check required skills in `.claude/skills/<name>/` or `.agents/skills/<name>/`; stop on
missing skills and name them with `/setup-katana-skills`.

## Bindings & routing

Pass issue, PRD, criteria, blockers, design and `decisions` inline (`<question> -> <answer> (<who answered>)`).
Use the [run folder](#run-folder) for durable ports. Shared values when present: `base`, `checks` (`Checks:`),
`verification-map` (`Verification:`), `adrs` (accepted + branch-proposed for review/address), `standards`
(`AGENTS.md`/`CLAUDE.md` + DoD), `label-map`, `knowledge-base`, `tool` (`Formal model:`), `workspace`,
`state-rules` (newest `<run>/state-rules-<n>.md` or `<run>/build-<n>.md`).
Capture stage timing from the first build onward per [round measurements](fix-rounds.md#round-measurements).
Default routing: `done` advances; `blocked: <reason>` stops. Apart from `blocked` and missing skills,
stop only at [the design gate](design-gate.md) per [interview.md](interview.md); invoking this flow authorizes push and PR.

## 1. Read input

- **Issue** (id/URL): **Fetch an item**, state title, read labels, state, comments, parent, blockers and **Epic PRD**.
- **Epic**: [epics.md](epics.md).
- **Free text**: change description.

`Severity:` or `bug` marks a bug.

## 2. Check ready

Run `check-ready` with inline item, PRD, blockers (`<id>: <state>`), `label-map`, `ignore-blockers` (approved stacking):

- `done`: `ready: issue` continues; `ready: epic-as-issue` -> [epics.md](epics.md); `ready: trivial` -> [trivial.md](trivial.md).
- `blocked`: stop per [not-ready.md](not-ready.md).

## 3. Branch

In a factory repo, revalidate scope per [repos/scope.md](repos/scope.md) before branching, settle
design (step 5), build targets per [repos/build.md](repos/build.md), and review, fix and open linked
PRs per [repos/publish.md](repos/publish.md) instead of steps 8–9.

One issue, one branch, one PR from `base`. If the current branch belongs to this issue with commits
ahead of `base`, follow [resuming.md](resuming.md). Otherwise:

- **Bare-clone** (`### Worktrees` in katana block or `git worktree list` line 1 ends `(bare)`): add
  worktree from `base` via `bare-clone-workflow`, report path and stop to continue there.
- **Plain clone**: require clean tree (else stop naming dirty files), then `git switch -c <branch> <base>`
  from up-to-date `base`.

On fresh pickup (never on resume), capture step 1's pickup state once `<run>` exists:
`node <repair-pr dir>/scripts/execution.mjs capture <run> --item <id> --state <state>`.

Carry katana-block edits into the new worktree for step 4. Branch per `AGENTS.md`/`CLAUDE.md` or
`<prefix>-<key>-<slug>` (`fix` for bugs, `tech`, `doc`, else `feat`; lowercase key unless **PR link** parses it).

## 4. Repo facts

Read `Knowledge base:` from the katana block (else `docs/`; note in PR if none) and commands via
`node <skill-dir>/scripts/repo-facts.mjs read` (fallback `AGENTS.md`/`CLAUDE.md`): `Checks:` (lint,
typecheck, build, tests, single-test), `E2E:`, `Mutation:`, `Verification:` (`verification-map` when set
and not `none`), `Formal model:` (overrides TLA+). Fill missing commands per [repo-facts.md](repo-facts.md).

## 5. Settle design

Recover approved choices, model answers and `## Proposed ADRs` from issue and PRD; restore `decisions` with
sources. On pickup, check interfaces, seams and decisions against code and ADRs; bring new or conflicting
choices to the Engineer. On resume with settled design, restore decisions per [resuming.md](resuming.md)
and skip the gate below for in-scope choices (resolve autonomously without another approval step);
escalate only a [scope change](design-gate.md#scope-change) or contradiction.

On pickup (or unsettled design), run `triage-tech-design` with `item` (with labels), `level` (`epic` for epic-as-issue), `prd`, `adrs`,
`adr-conventions` (if kept), `label-map` and `decisions`. Stop on `blocked`.

- `verdict: routine`: no gate. PR triage line = `Design: routine in <issue>`. Then step 6 (`build-issue` decides unlisted routine seams).
- `verdict: significant` with only `requested`: ask at [design gate](design-gate.md#label-only) to draft anyway or clear the label.
- Other `verdict: significant`, or draft anyway: run `draft-design` with `item`, `level`, `prd`, `adrs`,
  `gaps`, `decisions`, `workspace` (when held), `tool`, `model=<run>/model/` (if approved). Handle
  `decision needed` per [design-gate.md](design-gate.md) and redraft. On `done`, bring the draft to the
  Engineer at that gate; after approval, go to step 6 with `Design: approved at pickup in <issue>`.

## 6. Build

Immediately before the first build (design settled or unnecessary), re-read live state and run
`node <repair-pr dir>/scripts/execution.mjs decide <run> --milestone in-progress --item <id> --states <States:> --live-state <state>`:
on `move`, run `node <repair-pr dir>/scripts/execution.mjs begin <run> --item <id> --milestone in-progress --from <from> --to <to>`,
**Move an item**, and `node <repair-pr dir>/scripts/execution.mjs confirm <run> --item <id> --milestone in-progress --outcome <confirmed|failed|conflict> --state <observed> --reason <text>`.
Report failures, conflicts, uncertainty or unexpected changes and continue.

Pass `approved-adrs` per [adrs.md](adrs.md) when the repo keeps ADRs. Run `build-issue` with inline `issue`,
`checks`, `prd`, `design` (if approved), `adrs`, `adr-conventions` (if kept), `knowledge-base` (if present),
`verification-map` (when configured), `base`, `decisions`, `state-rules` and `output=<run>/build-0.md`:

- `decision needed`: decide it as the implementer by the nearest settled rule (criterion, ADR, standard or
  approved design), append `<question> -> <choice>, per <rule> (implementer)` to `decisions` and rerun. No
  build choice returns to a person; the PR lists each. An `(implementer)` answer never replaces a person's:
  when the build contradicts an approved decision, answer with that decision, and stop as `blocked` if it
  still cannot follow it.

## 7. Hand off the commit

The implementer's step is `check-change`; the fresh verifier's is `verify-behavior`. Number initial
verification 0 and fix cycles 1–3. Run `check-change` with `base`, `checks-report=<run>/build-<n>.md`
when available, `output=<run>/checks-<n>.md` and, with `E2E:` configured, `criteria` and
`evidence=<run>/build-evidence-<n>/`: the scenarios the change adds or edits and those of changed
skills run before review; regression-only scenarios wait for the epic-end run or the user's request.
Hand off only when `node <skill-dir>/scripts/rounds.mjs ready <run>/checks-<n>.md --commit <sha>` exits 0,
as does `node <build-issue dir>/scripts/state-rules.mjs check <state-rules> --commit <sha> --checks <run>/checks-<n>.md`;
their `reasons` return to step 6; keep the check's `gaps` for step 9. A `fail` row reruns step 6 with `verification` set to that
report, per [eval failures](fix-rounds.md#eval-failures); a budget block is a `gap` row naming the
plan's estimate and never withholds it. Show clean HEAD SHA and checks before dispatch. Reuse if HEAD stayed put.

## 8. Verify independently

Read state via `node <skill-dir>/scripts/rounds.mjs status <run>`. Before dispatch, run
`node <skill-dir>/scripts/rounds.mjs begin <run> 0 <sha>` or resume valid outputs. Give fresh-context
workers only base and HEAD SHAs, approved issue/PRD, criteria, standards, reports. Scripted results
are reused or [repaired](fix-rounds.md#stale-or-missing-checks). Without an independent worker, stop
until one resumes from the pinned reports.

1. Run `verify-behavior` with `base`, `criteria`, `approvals` (approved issue, PRD and ADRs),
   `checks-report=<run>/checks-<n>.md`, `previous-evidence=<run>/checks-<n>.md` when it holds evidence,
   `verification-map` (when configured),
   `output=<run>/verification-<n>.md`, and `evidence=<run>/evidence-<n>/`. Complete the scenario results for this SHA.
2. Run `review-change` with `base`, `verification=<run>/verification-<n>.md`, `issue`, `prd`, `adrs`,
   `standards`, `state-rules`, `verification-map` (when configured), `workspace` (when held), any known `contracts`,
   `output=<run>/review-change-<n>.md` and `coverage=<run>/coverage-<n>.md`, on the
   [schedule](fix-rounds.md#schedule).
3. Check report stamps against HEAD and parse the ledger with
   `node <review-change dir>/scripts/ledger.mjs parse --input <path>`. Record
   [round measurements](fix-rounds.md#round-measurements) in `<run>/attempts.md`, run
   `node <skill-dir>/scripts/rounds.mjs complete <run> <n> <verified-sha> --verification <run>/verification-<n>.md --ledger <run>/review-change-<n>.md --coverage <run>/coverage-<n>.md`
   (adding `--prior-ledger <run>/review-change-<n-1>.md` for cycles 1–3; omitting `--ledger` only on
   failure before review — any missing or inconsistent record withholds `round-<n>.complete`),
   then decide the route with `node <skill-dir>/scripts/rounds.mjs route <run> --verification <run>/verification-<n>.md --ledger <run>/review-change-<n>.md --coverage <run>/coverage-<n>.md`.
   Route `open-pr` publishes with its `draft`, `yes` on evidence gaps
   alone (`open-pr` names each); any failure, `fail` row or open blocker starts a
   [fix cycle](fix-rounds.md#fix-within-a-cycle) while budget remains, then stops before publishing per
   [the terminal report](fix-rounds.md#reassessment-and-stop); if work stops before publication, leave the
   board state in place. If checks fail before
   review, use the [incomplete-round branch](fix-rounds.md#incomplete-round).

## 9. Open PR

Run `open-pr` with route `draft`, `base`, `title` (issue title + **PR link** ref), final `ledger`,
`verification`, `coverage` and `evidence` ([fix-rounds.md](fix-rounds.md)), `output=<run>/open-pr.md`,
`closing-reference` (**PR link**), `triage-line`, `design` (offline approved design and `Decided:`
trailers in `git log <base>..HEAD`), `significant-decisions` (recovered from commits/history, verified against HEAD and approved
constraints after rerunning stale/missing checks, or omitted when none), and `footer` (`Close <id> on merge` when needed). Recheck HEAD
against the completed round first. `## Evidence` names each eval scenario the build ran and its result, and each state-rule gap step 7 kept (`draft=yes`).

- `done: <url>`: report the URL and evidence gaps at once; record via
  `node <repair-pr dir>/scripts/monitor.mjs published <run> --url <url>`. Re-read live state and
  pipe `{prs: [{url, state: "open", draft}], prSetComplete: true}` to
  `node <repair-pr dir>/scripts/execution.mjs decide <run> --milestone in-review --item <id> --states <States:> --live-state <state>`,
  applying `move` (step 6) only when open and non-draft (draft withholds review for `repair-pr`); step 10.
- `blocked: visual-pr on <url>: <reason>` or `refresh withheld on <url>: <reason>`: report URL and
  reason, record URL, step 10 with that step unfinished.
- Other `blocked`: report branch, base and `<run>/open-pr.md`; step 10.

## 10. Hand off

Run `repair-pr` as automatic handoff: issue context, flow argument as `input`, each PR in publication
order with checkout, base, branch, verified head, evidence and `verifiedTogether: true`. Partial
publication keeps every known URL and names the unfinished step. With no URL, start no run: report
blocker, remedy, branch and `/implement-issue <input>`.

## Run folder

Create `<run>` at `<git-dir>/katana/<branch>/` (`git rev-parse --path-format=absolute --git-dir`).
Worktree removal or `branch-shutdown` removes `<run>` and `<run>/execution.json`.
