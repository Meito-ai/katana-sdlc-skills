---
name: implement-issue
description: "Take one issue to an open PR: check it is ready, triage whether its design is settled, settle it behind an approval gate when it is not, build test-first at the issue's testing seams, bring the docs up to date, verify and review the change, and open the PR, each step an atomic katana skill. Use when asked to implement or pick up an issue or an epic, or to make a trivial change described in text."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Implement issue

Take one **issue** to an open PR. The issue is the contract, in the template `draft-issue` writes, from a
tracker or pasted as text: its testing seams are the agreed seams, and its criteria are what the build
makes true.

This skill is the flow: it fetches and writes the issue, picks the branch, reads the repo facts, holds the
design gate and the review loop, and routes on each step's result. Every other step is an atomic katana
skill, which never asks anyone anything and ends with one result: `done`, `decision needed` or `blocked`.

The issue fetch is adapted from `implement` of `mattpocock/skills` v1.3.2
([licence](LICENSE-mattpocock-skills)).

## Requirements

- **`check-ready`, `triage-design`, `draft-design`, `formal-model`, `record-adrs`, `build-issue`,
  `update-docs`, `verify-change`, `review-change`, `address-findings` and `open-pr`**, the atomic katana
  skills the steps run. Before step 1, check that each is deployed (`.claude/skills/<name>/` or
  `.agents/skills/<name>/`); when one is missing, stop and name it, with `/setup-katana-skills` to
  install it, so a partly upgraded install stops here rather than halfway through. Each writes only
  the paths this skill binds to its ports.
- **`issue-tracker`**, the katana skill every tracker read and write goes through: its contract's
  operations are named below in bold (**Fetch an item**, **Frontier**, …), and the tracker's adapter is
  resolved as it says before the first one. While no tracker tool is reachable, the issue arrives and
  the design leaves as text.
- **When installed:** `bare-clone-workflow` for a bare-clone layout, and `visual-pr`, which `open-pr`
  runs on a GitHub PR. `/setup-katana-skills` installs them.

This skill invokes no upstream skill itself: `build-issue` brings `tdd` and `diagnosing-bugs`, and
`draft-design` brings `codebase-design`, each declared in its own `apm.yml`.

## 1. Read the input

Steps 1 and 2 run before the issue's branch exists, so they bind their ports in a **pickup folder**: a
fresh temporary directory outside the working tree (`mktemp -d`), removed when step 2 ends.

- **An issue** (an identifier or a URL): fetch it (**Fetch an item**), state its title, and read its
  labels, comments, parent, blockers and, under an epic, the epic's **PRD** (**Epic PRD**). Pasted
  text with the issue's sections is an issue with no tracker to write to.
- **An epic with children**: list its **frontier** (**Frontier**), the open children with no open
  blocker, highest WSJF first, and continue with the one the user picks as the issue.
- **An epic with no children**: fetch it and its PRD.
- **Free text**: the change it describes.

Write what was read to `<pickup>/item.md` (title, body, labels, comments), the PRD to
`<pickup>/prd.md`, and each blocker with its state to `<pickup>/blockers.md`, one `<id>: <state>` line
each. Note whether the issue is a **bug**: a `Severity:` line or a `bug` label.

Done when the input is sorted and its files are in the pickup folder.

## 2. Check it is ready

Run `check-ready` with `item`, `prd` and `blockers` from the pickup folder, `ignore-blockers` set to the
blockers the user chose to stack on, `label-map` from the names `AGENTS.md` / `CLAUDE.md` or the
knowledge base map the katana labels to, and `output` at `<pickup>/ready.md`. Route on its result:

- `done`: the report's first line says how. `ready: issue` and `ready: epic-as-issue` go on; for an
  epic, tell the user the report's reason why one fresh session can finish it. An epic
  built as the issue takes its PRD's requirements as its criteria and its seams as its testing seams, its
  PR closes the epic, and the card's success measures are judged after release. `ready: trivial` follows
  [Trivial changes](#trivial-changes).
- `blocked: open blocker <id>`: stop, naming the blocker. The user may override it, to stack on its
  branch for example; run `check-ready` again with it in `ignore-blockers`.
- `blocked: slice first`: stop and name `/slice-spec <epic id>`.
- `blocked: needs spec`: stop and name `/build-up-spec <id or text>`.
- `blocked: needs reproduction`: stop and name `/bug-intake <text>`.
- Any other `blocked: <reason>` (a placeholder in the criteria, `needs-info`, an unconfirmed current
  behaviour): stop, naming it. Completing it is intake's work: name `/bug-intake <id>` for a bug,
  `/build-up-spec <id>` otherwise.

Remove the pickup folder when the step ends. Design placeholders and `needs-design` are step 6's work.

Done when `check-ready` ended `done`, or the run stopped naming the skill to run.

## 3. Get onto the issue's branch

One issue, one branch, one PR. The branch starts from the **base**: the default branch, the blocker's
branch when stacking on it, or the shared integration branch a ticket names. The current branch
**belongs** to the issue when its name carries the issue's key, or the user says so; with commits ahead
of the base, see [Resuming](#resuming). Otherwise:

- **Bare-clone layout** (a `### Worktrees` subsection in the `## Katana skills` block, or a first
  `git worktree list` line ending in `(bare)`): add the issue's worktree from the base with
  `bare-clone-workflow`, report its path, and stop. The issue continues in a session started there.
- **Any other clone**: with a clean tree, `git switch -c <branch> <base>` from an up-to-date base.
  Otherwise stop, naming the changed files.

Lines the intake skills leave uncommitted in the `## Katana skills` block don't count as changes: they
come along to the issue's branch (copied into a new worktree), and step 4 commits them.

Name the branch by the convention `AGENTS.md` / `CLAUDE.md` states, or `<prefix>-<key>-<slug>`: `fix`
for a bug, `tech` for tech work, `doc` for a docs-only change, `feat` otherwise; the key in lower case,
unless the adapter's **PR link** reads the key from the branch name, which then keeps its case.

Done when the working tree is on a branch that belongs to the issue.

## 4. Read the repo facts

- **Knowledge base**: the `Knowledge base:` line in the `## Katana skills` block, else where
  `AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on
  without one and say so in the PR. Read what the issue touches: glossary, ADRs, docs, definition of
  done.
- **Checks**: the typecheck, single-test-file and full-suite commands, from `AGENTS.md` / `CLAUDE.md` or
  the block's `Checks:` line. Otherwise infer them from the manifests, confirm them with the user once,
  and record them as that line.
- **E2E and mutation**: the end-to-end test command and the mutation-testing command, from
  `AGENTS.md` / `CLAUDE.md` or the block's `E2E:` and `Mutation:` lines. Otherwise infer them the way
  `Checks:` is inferred, confirm them with the user once together with the checks, and record each as its
  line. A repo with no e2e or mutation tool records `none` on that line.
- **Formal model**: the block's `Formal model:` line, when there is one, names the modelling tool in
  place of the default, TLA+. Never infer it, never ask for it, never record it: a user who wants another
  tool writes the line.

To **record** the `Checks:`, `E2E:` and `Mutation:` lines, write each under `### Implementation` in the block in `AGENTS.md`, and
in `CLAUDE.md` when it exists and never references `AGENTS.md`, creating the block where it is missing.
Commit them on their own: `chore: record <line> in the katana block`.

Done when the knowledge base is located or noted as absent, and the checks, e2e and mutation commands
are known or recorded as `none`.

## 5. Triage the design

Write `<run>/issue.md` from the issue as it now stands and, under an epic, `<run>/prd.md`. Run
`triage-design` with `issue` and `prd` set to them, `adrs` to the accepted ADRs, `label-map` as in step 2,
and `output` at `<run>/triage.md`. Its first line is the verdict, and it goes into the PR as the triage
line, where a reviewer can challenge it.

- `Design: settled`: go to step 7.
- `Design: needed`: go to step 6.
- `blocked: <reason>`: stop and report the reason.

## 6. Settle the design

Run `draft-design` with `item` set to `<run>/issue.md`, `level` to `epic` for an epic built as the issue,
`prd` to `<run>/prd.md` when there is one, `adrs` to the accepted ADRs, `tool` to the `Formal model:`
line when there is one, `output` at `<run>/design.md` and `model` at `<run>/model/`. Route on its result:

- `decision needed`: its one question is _generate a formal model of this design?_ Ask the user once,
  with the trigger it names in the code's words, what a model would check and its recommendation, and
  never about the tool. Run `draft-design` again with `formal-model` set to the answer.
- `blocked: <reason>`: stop and report the reason.
- `done`: the draft is ready for the gate.

**The gate.** Present the draft with every open choice, its options and its recommendation. With a formal
model, present the model, the check's result, its scope (the bounds and assumptions, and what it leaves
out: a pass covers the model, not the system) and the criteria they add. A counterexample left in the
draft is shown at the gate and the design revised before approval: the gate never closes on a model that
fails. Show every text fallback the adapter applies to what will be written and warn where a body
exceeds its body limit, and stop: nothing is written or committed until the user approves.

On approval, write each part where it will live: `## Key interfaces`, `## Testing seams`, `## Rollout`
(before `## Out of scope`) and the new criteria as the issue's next `AC` numbers, each new `R` number
added to the issue's `Covers:`. An epic built as the issue takes them into its PRD, in place:
`## Implementation decisions` for `## Key interfaces`, `## Further notes` for `## Rollout`, and `R`
numbers for its criteria. Post the original description as a comment (**Comment**:
`Original before implement-issue, <date>`), write the new one (**Update an item**), replace
`needs-design` with `ready-for-agent` as `build-up-spec` does (an epic only loses `needs-design`), and
patch an amended PRD (**Epic PRD**). While no tracker tool is reachable, hand the issue text back; step
12 carries the design into the PR. Then rewrite `<run>/issue.md` and `<run>/prd.md` as they now stand.

Done when the user has approved, and every write has succeeded or been handed back.

## 7. Record the ADRs

Where the repo keeps ADRs (`AGENTS.md` / `CLAUDE.md` or the knowledge base they name says where, their
format and statuses, and when one is written), run `record-adrs` with `conventions` set to that file,
`approved` to `<run>/design.md` when step 6 ran, `issue` and `prd` from the run folder, and `output` at
`<run>/adrs.md`. It commits the approved ADRs and a backfill for each PRD decision of significant impact
this issue implements, before any code. `blocked: <reason>`: stop and report the reason. Where the repo
keeps none, decisions stay in the issue and this step is skipped.

Done when `record-adrs` ended `done`, or the repo keeps no ADRs.

## 8. Build

Run `build-issue` with `issue` set to `<run>/issue.md`, `checks` to the `Checks:` commands, `prd` and
`adrs` as in step 5, `decisions` to `<run>/decisions.md`, and `output` at `<run>/build.md`. Route on its
result:

- `done`: go on.
- `decision needed`: **back to the gate**: present only that change as step 6 does, and write it on
  approval. Append the answer to `<run>/decisions.md` (`<question> -> <answer> (<who answered>)`) and run
  `build-issue` again; it resumes from its commits.
- `blocked: <reason>`: stop and report the reason.

Done when `build-issue` ended `done`: every criterion except `Repo DoD` passes a test at its seam, and the
checks pass (on a shared integration branch, apart from what the issue leaves to the final
integrate-and-verify issue).

## 9. Bring the docs up to date

Run `update-docs` with `knowledge-base` set to the knowledge base from step 4, `base` to the issue's
base, `issue` to `<run>/issue.md`, and `output` at `<run>/docs.md`. It commits each doc the change made
stale before verification, so that the review reads them too. `blocked: <reason>`: stop and report the
reason. With no knowledge base, skip the step and say so in the PR.

Done when `update-docs` ended `done`, or there is no knowledge base.

## 10. Verify

Write `<run>/issue.md`, `<run>/criteria.md` and, under an epic, `<run>/prd.md` from the issue as it now
stands, with any design approved at step 6. Then run `verify-change` with `criteria` set to
`<run>/criteria.md`, `base` to the issue's base, `output` at `<run>/verification.md` and `evidence` at
`<run>/evidence/`: passing `evidence` turns e2e evidence on.

- `done: <path>`: read the report. A failing check goes back to step 8: run `build-issue` again with
  `verification` set to the report, then run this step again, so review never reads code that fails its checks, apart from what step 8 allows on a
  shared integration branch.
- `blocked: <reason>`: stop and report the reason.

Done when a report stamped with `HEAD` shows the checks passing.

## 11. Review

Review in rounds until no Important finding is left open, three fix rounds at most. Every result of
`review-change`, `address-findings` and `verify-change` in this step routes the same way:
`blocked: <reason>`: stop and report the reason. `done: <path>`: go on. A verification report with a
failing check goes back to step 8 as in step 10, and the round's `review-change` then reviews the fix.
Read a ledger with `node <review-change dir>/scripts/ledger.mjs parse --input <path>`, where
`<review-change dir>` is where `review-change` is deployed.

**Round 0.** Run `review-change` with `base` set to the issue's base, `verification` to
`<run>/verification.md`, `issue` to `<run>/issue.md`, `prd` to `<run>/prd.md` when there is one, `adrs`
to the accepted ADRs and those proposed on the branch, `standards` to the repo's standards files
(`AGENTS.md` / `CLAUDE.md`, and the coding standards and definition of done they or the knowledge base
name), and `output` at `<run>/review-0.md`. Write the commit it reviewed to `<run>/review-0.commit`.

**Decision-needed findings.** A finding marked decision-needed goes to step 6's gate as soon as a round
reports it, as a back to the gate: the choice its fix needs, the options and a recommendation. On
approval, write the decision and build it (step 8). The finding itself stays open: the next fix round's
`address-findings` records it `escalated`, and the PR lists it with the choice that was made.

**Fix rounds.** While an Important finding that is not decision-needed stays open, or a decision approved
at the gate has been built since the last review, run a fix round, at most three. Round `<n>`, from 1:
1. `address-findings` with `ledger` set to `<run>/review-<n-1>.md`, `issue`, `adrs` and `standards` as
   in round 0, `checks` set to the `Checks:` commands, and `output` at `<run>/addressed-<n>.md`. Then
   confirm it changed only the implementer's columns with
   `node <review-change dir>/scripts/ledger.mjs check --before <run>/review-<n-1>.md --after <run>/addressed-<n>.md --by implementer`;
   a failure stops the run, naming what the script names.
2. `verify-change` as in step 10 but without `evidence`, with `output` at `<run>/verification.md`.
3. `review-change` as in round 0, with `since` set to the commit the previous round reviewed, read from
   `<run>/review-<n-1>.commit`, `ledger` to `<run>/addressed-<n>.md`, and `output` at
   `<run>/review-<n>.md`. Write the commit it reviewed to `<run>/review-<n>.commit`.

**Still open after round 3.** When Important findings stay open after the third round, take them to
step 6's gate as _reconsider the approach_: each finding with its status and reason, what the rounds
tried, and a recommendation between another approach and opening the PR with them listed. Another
approach, once approved, is built as a back to the gate and gets three more rounds on the same ledger.

**Final verification.** When the rounds end, run `verify-change` as in step 10, with `output` at
`<run>/verification.md` and `evidence` at `<run>/evidence/`, so the PR shows evidence for the code it
merges. Skip it only when `<run>/verification.md` already holds evidence and is stamped with `HEAD`, as
when no fix round ran.

Done when no Important finding stays open apart from decision-needed ones, or the user chose at the gate
to open the PR with them, and `<run>/verification.md` holds evidence and is stamped with `HEAD`.

## 12. Open the PR

Run `open-pr` with `base` set to the issue's base; `title` to the issue's title, with the reference the
adapter puts in the title for that code host (**PR link**); `ledger` to the highest
`<run>/review-<n>.md`; `verification` to `<run>/verification.md`; `evidence` to `<run>/evidence/`;
`closing-reference` to the link text the adapter gives for `origin`'s code host (**PR link**:
`Closes #<n>`, `Closes <ID>`, …); `triage-line` to `Design: settled in <issue>` or
`Design: approved at pickup in <issue>`; `design` to `<run>/design.md` while no tracker tool is reachable;
`footer` to `Close <id> on merge` where the adapter says merging on that code host cannot close the item;
and `output` at `<run>/description.md`. Route on its result:

- `done: <url>`: report that URL.
- `blocked: visual-pr: <reason>`: stop and report the reason, leaving the PR open as it is.
- Any other `blocked: <reason>` (another code host, a missing `glab`, a failing command): report the
  reason, then hand back the branch, its base and the description at `<run>/description.md` to paste.

Done when the PR or merge request is open (or the branch handed back) and its description matches
`HEAD`.

## Trivial changes

A **trivial** change is one `check-ready` reports as `ready: trivial`. Take steps 3 and 4 with a branch
that has no key, make the change and commit it. Then verify and review it once:

- Run `verify-change` without `evidence`, with `criteria` set to `<run>/criteria.md` holding no
  criterion, `base` to the branch's base, and `output` at `<run>/verification.md`. A failing check is
  fixed, committed and verified again.
- Run one round of `review-change` as step 11's round 0 does but without `issue` or `prd`, so it skips
  the Spec axis, with `base` set to the branch's base and `output` at `<run>/review-0.md`.

A `blocked: <reason>` from either stops the run with the reason. When an Important finding is open after
that round, the change was not trivial: stop and name `/build-up-spec` or `/bug-intake`. Otherwise open
the PR as in step 12, without `closing-reference`, and with `triage-line` set to
`Trivial: <what changed, and why it touches no behaviour>`. When the change turns out to touch behaviour
before then, stop the same way.

## Resuming

A branch that belongs to the issue and has commits ahead of the base picks up where the last run
stopped. Triage again against the issue as it now stands: a design approved at the gate was written back
(while no tracker tool was reachable, into the open PR), so it reads `Design: settled`; the triage line
still says `approved at pickup` when an `Original before implement-issue` comment or the open PR shows
the gate ran. Committed ADRs count as approved, the full suite shows which criteria still fail, and an
open PR is refreshed. The run folder holds the review rounds so far: the highest `<run>/review-<n>.md`
is the last round and `<run>/review-<n>.commit` the commit it reviewed, and the next round continues from
them rather than starting the count again.

## Run folder

The atomic skills write only the paths this skill binds to their ports, and every one of those paths
lies in the **run folder**: `<run>` is `<git-dir>/katana/<branch>/`, where `<git-dir>` is what
`git rev-parse --path-format=absolute --git-dir` prints and `<branch>` is the current branch's name, a
`/` in it nesting. Create it with `mkdir -p` before the first binding. Never bind a port inside the working tree: git never tracks
the git directory and `git status` never shows it, while `verify-change`, `review-change` and
`address-findings` each stop on a working tree with changes. Steps 1 and 2 use the pickup folder instead,
since the branch does not exist yet.

The folder outlives the session, so a resumed run finds its rounds there. In a bare-clone worktree the
git directory is the worktree's own, and removing the worktree removes it. In a plain clone every branch
shares one `.git`, so the branch name keeps one issue's state apart from the next, and `branch-shutdown`
removes the branch's folder when it deletes the branch.

What it holds:

- `issue.md`, `prd.md` and `criteria.md`: the issue as it now stands, its epic's PRD when there is one,
  and its acceptance criteria, one list item each starting with its id. Written in step 5, and again in
  steps 6 and 10.
- `triage.md`, `design.md`, `model/`, `decisions.md`, `adrs.md`, `build.md` and `docs.md`: what steps 5
  to 9 wrote, and the answers to `build-issue`'s decisions.
- `description.md`: the PR description `open-pr` wrote.
- `verification.md` and `evidence/`: the latest verification report, and the e2e evidence.
- `review-<n>.md` and `review-<n>.commit`: the ledger review round `<n>` wrote, and the commit it
  reviewed. Round 0 is the first review.
- `addressed-<n>.md`: the previous round's ledger with the implementer's statuses, written by fix round
  `<n>`.

## Stops

Stop only where this skill says so: the gate, the question before a formal model, a back-to-the-gate
(a `decision needed` from `build-issue`, a decision-needed finding, or _reconsider the approach_ after
the third fix round), a missing atomic skill, and a `blocked` result from one. Invoking this skill asks
for the push and the PR.
