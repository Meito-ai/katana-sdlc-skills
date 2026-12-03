---
name: open-pr
description: "Push a branch and open or refresh its PR or GitLab merge request, describing it from the review ledger and verification report. Use when a verified, reviewed branch is ready for review."
---

# Open PR

Put a finished branch in front of reviewers: push it, write a description that says what closes, how
the design was settled, which findings are still open and what the verification showed, and open the
PR, or refresh the one already open. The skill never merges: the PR waits for its reviewers.

## Requirements

- **`review-change`**, whose ledger script reads `ledger`: run
  `node <review-change dir>/scripts/ledger.mjs parse --input <ledger>`, where `<review-change dir>` is
  where `review-change` is deployed. When it is not deployed, end `blocked: missing review-change`.
- **`visual-pr`**, when installed, writes a GitHub PR's description block.
- **`gh`** on GitHub, **`glab`** on GitLab.

## Inputs

- **`base`** (required): the branch the PR merges into.
- **`title`** (required): the PR's title, with any reference the caller puts in it.
- **`ledger`** (required): the path of the last review ledger.
- **`verification`** (required): the path of the final verification report.
- **`closing-reference`** (optional): the text that links the PR to its item, such as `Closes #12`,
  exactly as the caller has it.
- **`triage-line`** (optional): `Design: settled in <issue>`, `Design: approved at pickup in <issue>`,
  or `Trivial: <what changed, and why it touches no behaviour>`.
- **`design`** (optional): the path of an approved design the issue does not hold, to carry in the
  description.
- **`footer`** (optional): lines to end the description with, such as `Close <id> on merge`.
- **`evidence`** (optional): the directory of the e2e evidence the verification report names.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): the path the description is written to, as sent.

Writes its ports only on `done`, overwriting any file there, and no other file. It also writes `output`
when it ends `blocked` because no PR could be opened, so the caller can hand the description back to
paste.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <PR or merge request url>`.
- `decision needed`: none. Every part of the description comes from an input.
- `blocked`: `blocked: <reason>`:
  - `blocked: no PR on <host>`: `origin` is neither on GitHub nor on GitLab. The description is at
    `output`.
  - `blocked: missing gh` or `blocked: missing glab`: the code host's CLI is not installed. The
    description is at `output`.
  - `blocked: <command> failed: <output>`: the push, or the CLI that opens the PR, failed. The
    description is at `output`.
  - `blocked: visual-pr: <reason>`: `visual-pr` ended `blocked`. The PR stays open as it is.
  - `blocked: missing <input>`, `missing review-change`, or `output overwrites <input>`.

## Steps

### 1. Description

Compose the description: the author text fills the repo's PR template (`.github/pull_request_template.md`,
`.github/PULL_REQUEST_TEMPLATE/`, `.gitlab/merge_request_templates/Default.md`) where one exists, and
carries:

- the `closing-reference` and the `triage-line`, and the `design` when passed;
- **Open findings**: every finding of the ledger whose verdict is `open`, with its ID, severity, axis,
  location and summary, and its status and reason (an escalated one with the choice that was made). With
  none, say so.
- **Verification**: from `verification`: the checks and their results, the surviving mutants, and for
  each criterion its evidence or its gap with the reason. Say what each evidence file shows, and attach
  it where the code host allows.
- the `footer`, last.

The author text is the same on every code host, with or without `visual-pr`. Write it to `output`.

### 2. Push

Push the branch: `git push -u origin HEAD`. The **code host** is `origin`'s host, from
`git remote get-url origin`.

### 3. Open

Refresh an open PR or merge request rather than opening another.

- **GitHub**: open the PR against `base` with `gh pr create` (`--base <base> --title <title>
  --body-file <output>`, or `gh pr edit` for an open one), then run `visual-pr` with `pr` set to the PR's
  number, when it is installed. Its `done: <PR url>` gives the URL; its `blocked: <reason>` ends the run
  `blocked: visual-pr: <reason>`.
- **GitLab**: open a merge request with
  `glab mr create --target-branch <base> --title <title> --description <description> --yes` (or
  `glab mr update` for an open one).
- **Another host**: end `blocked: no PR on <host>`.

Then `done: <PR or merge request url>`.
