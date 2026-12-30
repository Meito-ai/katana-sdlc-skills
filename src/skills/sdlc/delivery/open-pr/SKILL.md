---
name: open-pr
description: "Publish or reuse PRs or GitLab merge requests across one or more repos, refresh descriptions, resolve conflicts with the base branch, and watch CI and review feedback. Supports description-only mode."
metadata:
  adapted-from: "https://github.com/DietrichGebert/ponytail/blob/c01848810e995f356b91dfcf5d1d24fa8c5dda67/skills/ponytail/SKILL.md"
  adapted-license: "MIT, DietrichGebert; see LICENSE-ponytail"
---

# Open PR

Publish reviewed branches as pull requests (GitHub) or merge requests (GitLab) and watch them for the agreed window. Humans review and merge every PR. For pre-push, conflict or CI/review fixes, check callers and make the simplest complete fix across code, tests, and evals—fixing a shared cause once when appropriate while keeping caller-specific behavior, approved scope, whole-change maintainability, validation, error handling, security, accessibility, and regression coverage.

## Requirements

- **Publishing & watching**: `gh` (GitHub) or `glab` (GitLab), authenticated to the host.
- **On GitHub**: `visual-pr` (writes and refreshes the visual summary block).
- **When repairing security-sensitive paths**: `security-review`.
- **When moving tracked work**: `issue-tracker`, and `check-merge` for the move after merge.
- **Description-only mode**: requires no host CLI (`gh`/`glab`), no push, and no `guard.mjs`; uses `visual-pr` in file mode (`cli.mjs write --output <file>`) when installed.

## Description-only mode

When asked only to compose a PR description (for example, in a headless worker where the caller handles publishing), write the description (summary of change, test/check evidence, the cut pass result you were given or that it is unconfirmed, any verification gaps, ADRs, linked items via `issue-tracker`'s **PR link** operation when tracked, and merge risks) to the requested file or reply without pushing, calling `gh`/`glab`, or modifying the tracker. If `visual-pr` is installed, run it in file mode (`cli.mjs write --output <file>`) to add the visual block. Stop there: skip §1 to §4, and leave [watch.md](watch.md) and [conflicts.md](conflicts.md) unread.

## 1. Check readiness before pushing

- Confirm the integrated change is committed and reviewed on the branch, by `security-review` too if it is security-sensitive.
- **A new commit makes earlier reviews stale**, whether it is a repair, a cut, or a merge of the base. Before pushing it, repeat the required checks and the reviews it affects against the approved scope, the way they first ran. That includes `security-review` for security-sensitive changes, and the review of the combined change for a cross-repo contract: if one of these can't run, don't push, and report it. If the general review can't, read the full diff yourself (a `--stat` is no review). While the merge base, head, scope, and evidence stay the same, a completed review stands: don't repeat it; if you can't tell what it covered, repeat it.
- Find the whole change's [cut pass](cut-pass.md) result in this session or the summary you were given, and state it in the PR description. Without one, run the pass before opening a new PR.
- **Check for conflicts before every push**: `git fetch origin`, then `git merge-tree --write-tree 'origin/<base>' HEAD`, where `<base>` is the branch the PR targets. Unless it exits 0, follow [conflicts.md](conflicts.md) before pushing.
- **Required check failures block publication**: fix or report them before opening a PR.
- If checks pass but some verification is unavailable or incomplete, or a ticket or epic built whole misses a requirement, open the PR as a **draft** that names the exact gap. Otherwise open **ready for human review**.

## 2. Publish or reuse PRs

Work from live Git state, the tracker, and existing PRs (no saved session files):

1. **Reuse existing PRs.** Accept an explicit PR/MR URL or number, or check for an existing open PR/MR for the current branch (`gh pr list --head <branch> --state open` / `glab mr list --source-branch <branch>`). Never open a duplicate PR.
2. **Guard every write to an existing PR.** Before **every** push, PR edit, thread reply, or thread resolution on an existing PR/MR (including retries), run:
   ```bash
   node '<skill-dir>/scripts/guard.mjs' --pr '<url>' --expected-head <sha> [--checkout '<dir>']
   ```
   If it exits non-zero (merged, closed, wrong branch, unexpected outside push, or rewritten history), immediately stop all writes to that PR and report why. Preserve human edits and review status (never flip draft/ready). Never force-push, rebase, approve, or merge.
3. **Push and open/update.** Push with `git push -u origin HEAD`. For tracked items, resolve `issue-tracker` and generate item references through its **PR link** operation (`closing: yes` only for the PR completing an item; `closing: no` for shared/multi-PR work; never hardcode tracker-specific reference syntax). Open new PRs with `gh pr create --base '<base>'` / `glab mr create --target-branch '<base>'` (`--draft` only in the cases of §1), or update with `gh pr edit` / `glab mr update`. Pass a body as a file: `--body-file '<file>'`, or `-F 'description=@<file>'` through GitLab's API.
4. **Refresh GitHub descriptions.** After each push on GitHub, run `visual-pr` to restamp the visual block at `HEAD`.
5. **Cross-repo PR sets.** Cross-link sibling PR URLs in each description before watching them together, with `closing: no` for shared work so merging one cannot close unfinished sibling work. Then put no closing word before that item's ID anywhere in the description, not even in "none of these closes <id>": trackers read that as a close. On partial failure, report every known URL and retry only missing repos.
6. **Move tracker item.** Once **every** expected PR for a tracked item is open and non-draft, move that item to the mapped `in-review` state via `issue-tracker` (**Move an item**). Skip in bounded headless tasks unless explicitly assigned; report transition failures or read-back conflicts and continue when safe.
7. **Record the required PR set.** Only when `States:` maps `merged` to a state: once the first PR is open, **Comment** the set on the item in `check-merge`'s format, listing every expected repo, PR and intended base, with `not opened` for the missing ones. Append a new full record when a PR opens or a person confirms a change to the set; never edit an earlier one. Skip in bounded headless tasks unless explicitly assigned.

## 3. Say whether you will watch

Watch after publishing, and whenever invoked on an existing PR or MR: for **30 minutes by default**, or for the duration the user gives. Skip it only when the user explicitly opts out.

- **On:** follow [watch.md](watch.md). Its first step tells the user that you are watching and until when, before any poll.
- **Off:** tell the user `**Monitoring:** off`. Read the PR's state once for the report, don't poll, and leave `watch.md` unread.

## 4. Report

Always give the PR/MR links, whether monitoring is on, off, or ended, the current head, checks and merge state, and the remaining work, with links to any threads awaiting a decision, reply, or resolution and what each needs. With monitoring off, say that nobody is watching CI, reviews, or new conflicts.

If the watch was off, stopped early, or cannot continue, include the command to resume on the existing PR (e.g., `/open-pr <pr-url>`). When `merged` is mapped to a state, also give `/check-merge <id>` to run after the merge.
