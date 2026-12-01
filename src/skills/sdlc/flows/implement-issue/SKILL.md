---
name: implement-issue
description: "Take one issue to an open PR: triage whether its design is settled, settle it behind an approval gate when it is not, build test-first at the issue's testing seams, bring the docs up to date, verify and review the change, and open the PR. Use when asked to implement or pick up an issue or an epic, or to make a trivial change described in text."
metadata:
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering: tdd, codebase-design, diagnosing-bugs"
---

# Implement issue

Take one **issue** to an open PR. The issue is the contract, in the template `build-up-spec`,
`slice-spec` and `bug-intake` publish, from a tracker or pasted as text: its testing seams are the
agreed seams, and its criteria are what the build makes true.

Adapted from `implement` of `mattpocock/skills` v1.3.2 ([licence](LICENSE-mattpocock-skills)): the
issue fetch, `tdd` at agreed seams, the check cadence and the commit.

## Requirements

- **`tdd`, `codebase-design` and `diagnosing-bugs`** from `mattpocock/skills` >= v1.3.2.
  This skill's `apm.yml` declares them, but a repo that already pins `mattpocock/skills` keeps its own
  pin and subset, silently. So before step 1, check that each is deployed (`.claude/skills/<name>/` or
  `.agents/skills/<name>/`); when one is missing, stop and name the `engineering/<name>` path to add to
  the `mattpocock/skills` entry in `apm.yml`.
- **`verify-change`, `review-change` and `address-findings`**, the atomic katana skills that verify the
  change and review it in rounds (steps 10 and 11). Before step 1, check that each is deployed
  (`.claude/skills/<name>/` or `.agents/skills/<name>/`); when one is missing, stop and name it, with
  `/setup-katana-skills` to install it. None of them asks anyone: each ends with one result, which this
  skill routes on, and writes into the [run folder](#run-folder).
- **`issue-tracker`**, the katana skill every tracker read and write goes through: its contract's
  operations are named below in bold (**Fetch an item**, **Frontier**, …), and the tracker's adapter is
  resolved as it says before the first one. While no tracker tool is reachable, the issue arrives and
  the design leaves as text.
- **`glab`**, on a GitLab `origin`, to open the merge request (step 12). Without it, step 12 hands
  back the branch to paste.
- **When installed:** `bare-clone-workflow` for a bare-clone layout, `visual-pr` for the PR
  description, and `slice-spec` for its EARS rules (`ears.md`). `/setup-katana-skills` installs them.

## 1. Read the input

- **An issue** (an identifier or a URL): fetch it (**Fetch an item**), state its title, and read its
  labels, comments, parent, blockers and, under an epic, the epic's **PRD** (**Epic PRD**). Pasted
  text with the issue's sections is an issue with no tracker to write to.
- **An epic with children**: list its **frontier** (**Frontier**), the open children with no open
  blocker, highest WSJF first, and continue with the one the user picks as the issue.
- **An epic with no children**: fetch it and its PRD, and say whether one fresh session can finish it
  end to end and verify it, and why. When it can, the epic is the issue: the PRD's requirements are its
  criteria and the PRD's seams its testing seams, its PR closes the epic, and the card's success
  measures are judged after release rather than by the build. Otherwise stop and name
  `/slice-spec <epic id>`, or `/build-up-spec <epic id>` while it is labelled `needs-design`.
- **Free text**: a **trivial** change follows [Trivial changes](#trivial-changes). Other text stops:
  name `/build-up-spec <text>`, or `/bug-intake <text>` for a bug.

An issue is never trivial. Note whether it is a **bug**: a `Severity:` line or a `bug` label.

Done when the input is sorted and the issue, its relations and any PRD are in context.

## 2. Check it is ready

Stop, naming what is missing, when a blocking issue is still open (the user may override, to stack on
its branch for example), or when the criteria are incomplete: a placeholder under
`## Acceptance criteria` (an epic's `## Requirements`), the `needs-info` label, or a
`## Current behaviour` headed `Unconfirmed:`. Completing them is intake's work: name
`/bug-intake <id>` for a bug, `/build-up-spec <id>` otherwise. Design placeholders and `needs-design`
are step 6's work. This skill's labels are the katana names: use the ones `AGENTS.md` / `CLAUDE.md` or
the knowledge base maps them to.

Done when no blocker is open (or the user overrode it) and the criteria hold no placeholder.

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

Read the code down to each testing seam, then state one verdict with its reason; it goes into the PR,
where a reviewer can challenge it.

- **`Design: settled`**: no design placeholder (`[add key interfaces]`, `[add testing seams]`,
  `[add implementation decisions]`) or `needs-design` is left; every seam reaches its criteria, and
  exists in today's code or is defined by `## Key interfaces` (an epic's `## Implementation decisions`);
  and the build needs no new decision of significant impact (see [ADRs](#adrs)). Go to step 7.
- **`Design: needed`**: anything else. Go to step 6.

## 6. Settle the design

Draft each part where it will live, in `codebase-design`'s vocabulary:

- **`## Key interfaces`**: the delta to types, signatures and config, by interface rather than by file.
- **`## Testing seams`**: each with its criteria. Prefer an existing seam, take the highest that reaches
  the behaviour, use as few as possible, and note prior art.
- **`## Rollout`**, before `## Out of scope`, for one-off rollout steps. A repeatable procedure is a
  knowledge-base doc instead.
- **Criteria** the design uncovers, in EARS (`slice-spec`'s `ears.md`), as the issue's next `AC`
  numbers. With a PRD, each also takes the PRD's next free `R` number, cited (`AC4 (R7)`) and added to
  the issue's `Covers:`; nothing is renumbered or deleted.
- **ADRs**, proposed, for each decision that needs one.

An epic built as the issue drafts all of it into its PRD, in place: `## Implementation decisions` stands
in for `## Key interfaces`, `## Further notes` for `## Rollout`, and its new criteria are `R` numbers.

**A formal model.** When the design involves concurrency, distributed state, a protocol or a state
machine whose invariants tests can't cover well, stop and ask once, before drafting anything: _generate a
formal model of this design?_, with the trigger named in the code's words, what a model would check and
a recommendation. On a no, carry on without one. On a yes, draft the model in the tool the `Formal model:`
line names, else TLA+, without asking about the tool, and check the model before the gate. State each
invariant as one plain sentence with the harm it prevents, and tie each part of the model to the code a
reviewer can open. Then:

- The check passes: add an acceptance criterion for each invariant, in EARS and as the next `AC`
  numbers, each covered by a property test at the issue's seam.
- The check finds a counterexample: tell it as a short sequence of steps in the code's words, show it at
  the gate, and revise the design before approval; the gate does not close on a model that fails.

The gate shows the model, the check's result, its scope (the bounds and assumptions, and what it leaves
out: a pass covers the model, not the system) and the criteria they add.

Present each open choice with its options and a recommendation. Leave the knowledge-base docs for
step 9.

**The gate.** Present it all together, with every text fallback the adapter applies to what will be
written and a warning where a body exceeds its body limit, and stop: nothing is written or committed
until the user approves. On approval, post the original description as a comment (**Comment**:
`Original before implement-issue, <date>`), write the new one (**Update an item**), replace
`needs-design` with `ready-for-agent` as `build-up-spec` does (an epic only loses `needs-design`), patch
an amended PRD (**Epic PRD**), and mark the ADRs accepted. While no tracker tool is reachable, hand the
issue text back; step 12 carries the design into the PR.

Done when the user has approved, and every write has succeeded or been handed back.

## 7. Record the ADRs

Where the repo keeps ADRs, commit before any code: the ADRs approved at the gate and, with a PRD, an
accepted ADR for each PRD implementation decision of significant impact that this issue implements and
no ADR records yet.

Done when every decision of significant impact this issue implements has a committed ADR, or the repo
keeps none.

## 8. Build

Pin each `(guard)` criterion first, with a test that passes today and must keep passing. Then invoke
`tdd` at the issue's testing seams: they are the seams `tdd` asks to agree, so start without asking. A
bug starts with `diagnosing-bugs` instead, its loop from the reproduction in `## Current behaviour` and
its regression test at the issue's seam; `tdd` then builds any criteria still failing. Run the
typecheck and single test files as you go, the full suite at the end, and commit in small steps.

**Back to the gate** when the build needs a seam the issue doesn't list, contradicts an approved
decision, or needs a new one: stop, present only that change as step 6 does, and write it on approval.

Done when every criterion except `Repo DoD` passes a test at its seam, the repo's definition of done
holds, and the checks pass (on a shared integration branch, apart from what the ticket leaves to the
final integrate-and-verify ticket).

## 9. Bring the docs up to date

Update each existing knowledge-base doc whose contract, concept or procedure the change altered, so that
it describes the built code, and commit it. The docs come before verification, so that the review reads
them too.

Done when no doc the change made stale is left.

## 10. Verify

Write `<run>/issue.md`, `<run>/criteria.md` and, under an epic, `<run>/prd.md` from the issue as it now
stands, with any design approved at step 6. Then run `verify-change` with `criteria` set to
`<run>/criteria.md`, `base` to the issue's base, `output` at `<run>/verification.md` and `evidence` at
`<run>/evidence/`: passing `evidence` turns e2e evidence on.

- `done: <path>`: read the report. A failing check goes back to step 8: fix it, commit, and run this
  step again, so review never reads code that fails its checks, apart from what step 8 allows on a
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

Push. The **code host** is `origin`'s host; it need not be the tracker. The description's author text
fills the repo's PR template and carries the item's **closing reference**, the link text the adapter
gives for that code host (**PR link**: `Closes #<n>`, `Closes <ID>`, …), the **triage line**
(`Design: settled in <issue>` or `Design: approved at pickup in <issue>`) and, while no tracker tool is
reachable, the approved design. Where the adapter puts the link in the title too, the title carries
it as the adapter says. Where the adapter says merging on that code host cannot close the item, the
description ends with `Close <id> on merge`. The author text also carries:

- **Open findings**: every finding of the last ledger whose verdict is `open`, with its ID, severity,
  axis, location and summary, and its status and reason (an escalated one with the choice made at the
  gate). With none, say so.
- **Verification**: from the final report, `<run>/verification.md`: the checks and their results, the
  surviving mutants, and for each criterion its evidence or its gap with the reason. The evidence files
  stay in the run folder, so say what each one shows, and attach it where the code host allows.

The author text is the same on every code host, with or without `visual-pr`.

- **GitHub**: open the PR against the base with `gh pr create`, then, when `visual-pr` is installed, run
  `visual-pr` with `pr` set to the PR's number. `done: <PR url>`: report that URL. `blocked: <reason>`:
  stop and report the reason, leaving the PR open as it is.
- **GitLab**: open a merge request against the base with
  `glab mr create --target-branch <base> --title <title> --description <description> --yes`. When it
  fails, report the failing command and its output, then hand back the branch, its base and the
  description to paste.
- **Another host**: report the branch, its base and the description to paste.

Refresh an open PR or merge request rather than opening another.

Done when the PR or merge request is open (or the branch reported) and its description matches
`HEAD`.

## Trivial changes

A **trivial** change is a typo, formatting, a comment, a dependency bump, or a docs-only edit that
touches no behaviour, contract, state, observability or architecture. Take steps 3 and 4 with a branch
that has no key, make the change and commit it. Then verify and review it once:

- Run `verify-change` without `evidence`, with `criteria` set to `<run>/criteria.md` holding no
  criterion, `base` to the branch's base, and `output` at `<run>/verification.md`. A failing check is
  fixed, committed and verified again.
- Run one round of `review-change` as step 11's round 0 does but without `issue` or `prd`, so it skips
  the Spec axis, with `base` set to the branch's base and `output` at `<run>/review-0.md`.

A `blocked: <reason>` from either stops the run with the reason. When an Important finding is open after
that round, the change was not trivial: stop and name `/build-up-spec` or `/bug-intake`. Otherwise open
the PR as in step 12, with `Trivial: <what changed, and why it touches no behaviour>` in place of the
closing reference and the triage line. When the change turns out to touch behaviour before then, stop
the same way.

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
`address-findings` each stop on a working tree with changes.

The folder outlives the session, so a resumed run finds its rounds there. In a bare-clone worktree the
git directory is the worktree's own, and removing the worktree removes it. In a plain clone every branch
shares one `.git`, so the branch name keeps one issue's state apart from the next, and `branch-shutdown`
removes the branch's folder when it deletes the branch.

What it holds:

- `issue.md`, `prd.md` and `criteria.md`: the issue as it now stands, its epic's PRD when there is one,
  and its acceptance criteria, one list item each starting with its id. Written in step 10.
- `verification.md` and `evidence/`: the latest verification report, and the e2e evidence.
- `review-<n>.md` and `review-<n>.commit`: the ledger review round `<n>` wrote, and the commit it
  reviewed. Round 0 is the first review.
- `addressed-<n>.md`: the previous round's ledger with the implementer's statuses, written by fix round
  `<n>`.

## ADRs

Architecture decision records, only where the repo keeps them, as `AGENTS.md` / `CLAUDE.md` or the
knowledge base they name says: where they live, their format and statuses, and when one is written.
Where the repo keeps none, decisions stay in the issue.

Without criteria of the repo's own, follow
[Spotify's](https://engineering.atspotify.com/2020/04/when-should-i-write-an-architecture-decision-record):
an ADR for every decision of **significant impact**, big or small.

- **A new answer**: the change settles a problem the repo has no accepted answer to, such as a new
  pattern, library or module boundary, or a reversal of an accepted ADR.
- **A backfill**: the change follows an accepted answer that no ADR records yet.

An accepted ADR is never edited; a new one supersedes it.

## Stops

Stop only where this skill says so: the gate, the question before a formal model, a back-to-the-gate
(a decision-needed finding, or _reconsider the approach_ after the third fix round), a missing atomic
skill, and a `blocked` result from one. Invoking this skill asks for the push and the PR.
