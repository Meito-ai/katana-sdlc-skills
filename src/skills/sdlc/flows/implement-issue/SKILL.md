---
name: implement-issue
description: "Take one issue to an open PR, built test-first, verified and reviewed. Use when asked to implement or pick up an issue or an epic, or to make a trivial change."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Implement issue

Take one **issue**, fetched or pasted in `draft-issue`'s template, to an open PR. It is the contract: its
seams are the testing seams, its criteria what the build makes true.

Every step except the tracker, the branch, the gate and the review loop is an atomic katana skill, which
leaves every question to this flow.

## Requirements

- **`check-ready`, `draft-design`, `build-issue`, `verify-change`, `review-change`, `address-findings`
  and `open-pr`**, the steps' atomic skills. Before step 1, verify each is deployed
  (`.claude/skills/<name>/` or `.agents/skills/<name>/`); if any is missing, stop and name it with
  `/setup-katana-skills`.
- **`issue-tracker`**: every tracker read and write is an operation of its contract, named below in bold,
  resolved as it says before the first. When no tracker tool is reachable, the issue arrives and the
  design leaves as text.
- **When installed:** `bare-clone-workflow`; `visual-pr` for `open-pr`.

This skill invokes no upstream skill directly: `build-issue` brings `tdd` and `diagnosing-bugs`, and
`draft-design` brings `codebase-design`, each in its own `apm.yml`.

## Bindings and routing

Pass session-scoped inputs — the fetched issue, PRD, acceptance criteria, blockers, approved design and
settled `decisions` (`<question> -> <answer> (<who answered>)` lines) — inline in context rather than
writing intermediate files.

Reserve the branch-scoped [run folder](#run-folder), `<run>`, for artifacts that outlive a turn or need
file/directory ports: `<run>/model/`, `<run>/verify-change.md`, `<run>/evidence/`,
`<run>/review-change-<n>.md`, `<run>/review-change-<n>.commit`, `<run>/address-findings-<n>.md` and
`<run>/open-pr.md`.

Shared values passed when present: `base` (the issue's base); `checks` (the `Checks:` commands); `adrs`
(accepted ADRs, plus proposed branch ADRs for `review-change` and `address-findings`); `standards`
(`AGENTS.md` / `CLAUDE.md` and the standards/DoD they name); `label-map`; `knowledge-base` (step 4);
`tool` (the `Formal model:` line).

Steps list only custom routes: otherwise `done` advances to the next step and any `blocked: <reason>`
stops and reports it. Besides `blocked`, the flow stops only at [the design gate](design-gate.md) and on
a missing atomic skill; invoking it authorizes the push and PR.

## 1. Read the input

- **An issue** (identifier or URL): fetch it (**Fetch an item**), state its title, and read its labels,
  comments, parent, blockers and epic's PRD (**Epic PRD**). Pasted text with issue sections is an issue
  with no tracker to write to.
- **An epic**: read [epics.md](epics.md).
- **Free text**: the change it describes.

Keep what was read in context (no pickup folder). An issue is a **bug** when it carries a `Severity:`
line or a `bug` label.

## 2. Check it is ready

Run `check-ready` passing the item (title, body, labels, comments), PRD (if any), blockers (`<id>:
<state>` lines, if any), `label-map`, and `ignore-blockers` (blockers the user chose to stack on). Route
on its result:

- `done`: `ready: issue` continues, `ready: epic-as-issue` follows [epics.md](epics.md), and
  `ready: trivial` follows [trivial.md](trivial.md).
- `blocked`: stop, naming the next skill as [not-ready.md](not-ready.md) says.

## 3. Get onto the issue's branch

One issue, one branch, one PR, from **base** (default branch, stacked blocker's branch, or shared
integration branch). The current branch **belongs** to the issue when its name carries the key or the
user says so; with commits ahead of base, read [resuming.md](resuming.md). Otherwise:

- **Bare-clone layout** (`### Worktrees` in the katana block, or first `git worktree list` line ending in
  `(bare)`): add the worktree from base with `bare-clone-workflow`, report its path, and stop so work
  continues there.
- **Other clones**: with a clean tree, `git switch -c <branch> <base>` from an up-to-date base; otherwise
  stop, naming the changed files.

Uncommitted katana block lines travel along (copied into a new worktree) and step 4 commits them.

Name the branch per `AGENTS.md` / `CLAUDE.md`, else `<prefix>-<key>-<slug>` (`fix` for bugs, `tech`,
`doc`, else `feat`; lowercase key unless **PR link** reads it from the branch name).

## 4. Read the repo facts

- **Knowledge base**: `Knowledge base:` in the katana block, else where `AGENTS.md` / `CLAUDE.md` says,
  else `docs/`. With none, continue without one and note it in the PR.
- **Checks, e2e and mutation**: `Checks:` (typecheck, single test file, full suite), `E2E:` and
  `Mutation:` in the block, or commands in `AGENTS.md` / `CLAUDE.md`. Record missing ones per
  [repo-facts.md](repo-facts.md).
- **Formal model**: `Formal model:` names a tool in place of TLA+.

## 5. Settle the design

Run `draft-design` with `item` (inline issue), `level` (`epic` for an epic built as the issue), `prd`
(inline, under an epic), `adrs`, `label-map`, `decisions` (once answered), `tool`, and `model` at
`<run>/model/` when the model answer is `yes`:

- `done` opening with `Design: settled`: carry `Design: settled in <issue>` as the PR triage line and go
  to step 6.
- `decision needed`: ask its formal-model question per [design-gate.md](design-gate.md), record the
  answer in `decisions`, and rerun `draft-design`.
- `done` opening with `Design: needed`: hold [the design gate](design-gate.md), then carry
  `Design: approved at pickup in <issue>` as the PR triage line.

Done when design is settled or the gate has closed.

## 6. Build

Run `build-issue` with `issue` (inline), `checks`, `prd` (inline, under an epic), `design` (inline draft
approved in step 5, when any), `adrs`, `adr-conventions` (`AGENTS.md` / `CLAUDE.md` or the knowledge base
naming ADR conventions, omitted when the repo keeps no ADRs), `knowledge-base` (omitted when none exists;
note it in the PR), `base`, and `decisions` (if any):

- `decision needed`: **back to the gate** with only that change ([design-gate.md](design-gate.md)),
  record the answer in `decisions`, and rerun `build-issue`; it resumes from its commits.

Done when every criterion except `Repo DoD` passes a test at its seam, any ADRs and doc updates are
committed, and checks pass (apart from items deferred on a shared integration branch).

## 7. Verify

Run `verify-change` with `criteria` (inline acceptance criteria or epic PRD requirements), `base`,
`output` at `<run>/verify-change.md`, and `evidence` at `<run>/evidence/`.

- `done`: a failing check goes back to step 6 — rerun `build-issue` with `verification` at
  `<run>/verify-change.md`, then verify again.

Done when a report stamped with `HEAD` shows checks passing.

## 8. Review

**Round 0.** Run `review-change` with `base`, `verification` at `<run>/verify-change.md`, `issue`, `prd`
(under an epic), `adrs`, `standards`, and `output` at `<run>/review-change-0.md`. Write `git rev-parse
HEAD` to `<run>/review-change-0.commit`. Parse ledgers with
`node <review-change dir>/scripts/ledger.mjs parse --input <path>`.

**Fix rounds.** While an Important finding stays open, or a gate decision was built since the last
review, run up to three [fix rounds](fix-rounds.md) (which also route decision-needed findings).

**Final verification.** When rounds end, run `verify-change` as in step 7 with `evidence`, skipping only
if `<run>/verify-change.md` already holds evidence stamped with `HEAD`.

Done when no Important finding remains open except decision-needed ones (or the user chose at the gate to
open the PR with them) and `<run>/verify-change.md` holds evidence stamped with `HEAD`.

## 9. Open the PR

Run `open-pr` with `base`, `title` (issue title with **PR link** reference), `ledger` at highest
`<run>/review-change-<n>.md`, `verification` at `<run>/verify-change.md`, `evidence` at
`<run>/evidence/`, `output` at `<run>/open-pr.md`, `closing-reference` (**PR link**: `Closes #<n>`, …),
`triage-line` (`Design: settled in <issue>` or `Design: approved at pickup in <issue>`), `design` (inline
approved design while no tracker tool is reachable), and `footer` (`Close <id> on merge` when merge
cannot close the item):

- `done: <url>`: report that URL.
- `blocked: visual-pr: <reason>`: report it and stop, leaving the PR open.
- Any other `blocked`: also hand back the branch, its base and `<run>/open-pr.md` to paste.

Done when the PR is open (or branch handed back) and its description matches `HEAD`.

## Run folder

`<run>` is `<git-dir>/katana/<branch>/` (`git rev-parse --path-format=absolute --git-dir`, `/` nesting),
created with `mkdir -p` before the first disk port. Keeping ports outside the working tree keeps
`git status` clean for `verify-change`, `review-change` and `address-findings`.

It outlives the session so resumed runs find review rounds, reviewed commit SHAs and e2e evidence there.
A bare clone removes it with the worktree; in a plain clone `branch-shutdown` removes it with the branch.
