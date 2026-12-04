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

Every step but the tracker, the branch, the gate and the review loop is an atomic katana skill, which
leaves every question to this flow.

## Requirements

- **`check-ready`, `triage-design`, `draft-design`, `formal-model`, `record-adrs`, `build-issue`,
  `update-docs`, `verify-change`, `review-change`, `address-findings` and `open-pr`**, the steps' atomic
  skills. Before step 1, check that each is deployed (`.claude/skills/<name>/` or
  `.agents/skills/<name>/`); when one is missing, stop and name it, with `/setup-katana-skills` to
  install it.
- **`issue-tracker`**: every tracker read and write is an operation of its contract, named below in bold,
  with the adapter resolved as it says before the first. While no tracker tool is reachable, the issue
  arrives and the design leaves as text.
- **When installed:** `bare-clone-workflow`; `visual-pr` for `open-pr`.

This skill invokes no upstream skill itself: `build-issue` brings `tdd` and `diagnosing-bugs`, and
`draft-design` brings `codebase-design`, each declared in its own `apm.yml`.

## Bindings and routing

Every port lies in the [run folder](#run-folder), `<run>`. Unless a step names another path, every input and port binds by name: a file to `<run>/<name>.md`, a directory to `<run>/<name>/`, and `output` to `<run>/<skill>.md`, ending `.json` for a JSON file. A skill run once per round or per ticket adds `-<n>` to each of its ports, as in `<run>/review-change-<n>.md`. An optional input is passed when its file exists, an optional port only when the step names it, and every path is still passed explicitly.

Other inputs take one value throughout, and are left out without one: `base` the issue's base; `checks`
the `Checks:` commands; `adrs` the accepted ADRs, plus those proposed on the branch for `review-change`
and `address-findings`; `standards` `AGENTS.md` / `CLAUDE.md` and the standards and definition of
done they name; `label-map` the names they give the katana labels;
`knowledge-base` step 4's; `tool` the `Formal model:` line.

A step lists only the results it routes itself: otherwise `done` goes on to the next step, and any `blocked: <reason>` stops the run and reports it.

Besides `blocked`, the run stops only at [the design gate](design-gate.md) and on a missing atomic skill;
invoking it asks for the push and the PR.

## 1. Read the input

Steps 1 and 2 run before the branch exists, in a **pickup folder**: a fresh temporary directory outside
the working tree (`mktemp -d`), standing for `<run>`.

- **An issue** (an identifier or a URL): fetch it (**Fetch an item**), state its title, and read its
  labels, comments, parent, blockers and, under an epic, the epic's PRD (**Epic PRD**). Pasted text
  with the issue's sections is an issue with no tracker to write to.
- **An epic**: read [epics.md](epics.md).
- **Free text**: the change it describes.

Write what was read to `<pickup>/item.md` (title, body, labels, comments), the PRD to `<pickup>/prd.md`,
and the blockers to `<pickup>/blockers.md`, one `<id>: <state>` line each. The issue is a **bug** when
it has a `Severity:` line or a `bug` label.

## 2. Check it is ready

Run `check-ready` with `ignore-blockers` set to the blockers the user chose to stack on. Route on its
result:

- `done`: its first line says how. `ready: issue` goes on, `ready: epic-as-issue` as
  [epics.md](epics.md) says, and `ready: trivial` follows [trivial.md](trivial.md).
- `blocked`: stop, naming the skill to run next as [not-ready.md](not-ready.md) says.

Remove the pickup folder when the step ends.

## 3. Get onto the issue's branch

One issue, one branch, one PR. It starts from the **base**: the default branch, the blocker's branch when stacking
on it, or the shared integration branch a ticket names. The current branch **belongs** to the issue when
its name carries the issue's key, or the user says so; with commits ahead of the base, read
[resuming.md](resuming.md). Otherwise:

- **Bare-clone layout** (a `### Worktrees` subsection in the katana block, or a first
  `git worktree list` line ending in `(bare)`): add the issue's worktree from the base with
  `bare-clone-workflow`, report its path, and stop: the issue continues in a session there.
- **Any other clone**: with a clean tree, `git switch -c <branch> <base>` from an up-to-date base.
  Otherwise stop, naming the changed files.

Uncommitted katana block lines don't count: they come along (copied into a new worktree), and step 4
commits them.

Name it by the convention `AGENTS.md` / `CLAUDE.md` states, or `<prefix>-<key>-<slug>`: `fix` for a
bug, `tech`, `doc`, else `feat`; the key in lower case unless the adapter's **PR link** reads it from the
branch name.

## 4. Read the repo facts

- **Knowledge base**: the `Knowledge base:` line in the `## Katana skills` block, else where
  `AGENTS.md` / `CLAUDE.md` says it lives, else a `docs/` directory. With none of them, carry on
  without one and say so in the PR.
- **Checks, e2e and mutation**: the block's `Checks:` (typecheck, single test file, full suite), `E2E:`
  and `Mutation:` lines, or the commands `AGENTS.md` / `CLAUDE.md` name. When one is missing, record it
  as [repo-facts.md](repo-facts.md) says.
- **Formal model**: the block's `Formal model:` line names a tool in place of the default, TLA+.

## 5. Triage the design

Write `<run>/issue.md` from the issue as it now stands and, under an epic, `<run>/prd.md`. Run
`triage-design`. Its first line, the verdict, goes into the PR as the triage line.

- `Design: settled`: go to step 7.
- `Design: needed`: go to step 6.

## 6. Settle the design

Run `draft-design` with `item` set to `<run>/issue.md`, `level` to `epic` for an epic built as the
issue, and `model`. Route on its result:

- `decision needed`: ask its formal-model question as [the design gate](design-gate.md) says, and run
  `draft-design` again with `formal-model` set to the answer.
- `done`: hold [the design gate](design-gate.md).

Done when the gate has closed.

## 7. Record the ADRs

Where the repo keeps ADRs, run `record-adrs` with `conventions` set to the file that says where
(`AGENTS.md` / `CLAUDE.md` or the knowledge base), and `approved` to `<run>/draft-design.md` when step 6
ran. With no ADRs, skip this step.

## 8. Build

Run `build-issue`. Route on its result:

- `decision needed`: **back to the gate** with only that change ([design-gate.md](design-gate.md)),
  then run `build-issue` again; it resumes from its commits.

Done when every criterion but `Repo DoD` passes a test at its seam, and the checks pass (on a shared
integration branch, apart from what the issue defers).

## 9. Bring the docs up to date

Run `update-docs`. With no knowledge base, skip it and say so in the PR.

## 10. Verify

Write `<run>/issue.md`, `<run>/criteria.md` and, under an epic, `<run>/prd.md` as they now stand. Run
`verify-change` with `evidence`, which turns e2e evidence on.

- `done`: a failing check goes back to step 8: run `build-issue` again with `verification` set to
  `<run>/verify-change.md`, then this step again.

Done when a report stamped with `HEAD` shows the checks passing.

## 11. Review

**Round 0.** Run `review-change` with `verification` set to `<run>/verify-change.md`. Write the commit it
reviewed to `<run>/review-change-0.commit`. Read a ledger with
`node <review-change dir>/scripts/ledger.mjs parse --input <path>` (its deployed directory).

**Fix rounds.** While an Important finding stays open, or a decision approved at the gate has been
built since the last review, run up to three [fix rounds](fix-rounds.md), which also route a finding
marked decision-needed.

**Final verification.** When the rounds end, run `verify-change` as in step 10, with `evidence`. Skip it only when `<run>/verify-change.md` already holds
evidence and is stamped with `HEAD`, as when no fix round ran.

Done when no Important finding stays open but decision-needed ones, or the user chose at the gate to
open the PR with them, and `<run>/verify-change.md` holds evidence stamped with `HEAD`.

## 12. Open the PR

Run `open-pr` with `title` set to the issue's title, with the reference the adapter puts in it (**PR
link**); `ledger` to the highest `<run>/review-change-<n>.md`; `verification` to
`<run>/verify-change.md`; `evidence`; `closing-reference` to the adapter's link text (**PR link**:
`Closes #<n>`, …); `triage-line` to `Design: settled in <issue>` or `Design: approved at pickup in
<issue>`; `design` to `<run>/draft-design.md` while no tracker tool is reachable; and `footer` to
`Close <id> on merge` where merging cannot close the item. Route on its result:

- `done: <url>`: report that URL.
- `blocked: visual-pr: <reason>`: report it and stop, leaving the PR open as it is.
- Any other `blocked`: also hand back the branch, its base and the description at `<run>/open-pr.md`
  to paste.

Done when the PR is open (or the branch handed back) and its description matches `HEAD`.

## Run folder

`<run>` is `<git-dir>/katana/<branch>/`, where `<git-dir>` is what `git rev-parse --path-format=absolute
--git-dir` prints and `<branch>` the current branch, a `/` in it nesting; `mkdir -p` it before the first
binding. Bind every port there, outside the working tree: `git status` does not show it, while
`verify-change`, `review-change` and `address-findings` each stop on a working tree with changes.

It outlives the session, so a resumed run finds its rounds there. A bare clone removes it with the
worktree; in a plain clone every branch shares one `.git`, and `branch-shutdown` removes it with the
branch.
