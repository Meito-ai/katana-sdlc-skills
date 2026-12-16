---
name: open-pr
description: "Push a branch and open or refresh its PR or GitLab merge request, describing it from the review ledger and verification report. Use when a verified, reviewed branch is ready for review."
---

# Open PR

Put a finished branch in front of reviewers: push it, write a description that says what closes, how
the design was settled, which findings are still open and what the verification showed, and open the
PR, or refresh the one already open. The skill never merges: the PR waits for its reviewers. A refresh
keeps the PR's review status and writes nothing it cannot first confirm. With `describe-only`, it
writes the description and stops, for a caller that posts it itself.

## Requirements

- **`review-change`**, whose ledger script reads `ledger`: run
  `node <review-change dir>/scripts/ledger.mjs parse --input <ledger>`, where `<review-change dir>` is
  where `review-change` is deployed; a refused preliminary ledger ends `blocked: preliminary ledger`.
  When it is not deployed, end `blocked: missing review-change`.
- **On GitHub**: **`visual-pr`**, which writes the description's visual block, and **`gh`**.
- **On GitLab**: **`glab`**; the description gets no visual block.
- With `describe-only`, no code host CLI: `visual-pr` adds its block when installed.

## Inputs

- **`base`** (required): the branch the PR merges into.
- **`title`** (required): the PR's title, with any reference the caller puts in it.
- **`ledger`** (required): the path of the last review ledger.
- **`verification`** (required): the path of the final verification report.
- **`closing-reference`** (optional): the text that links the PR to its item, such as `Closes #12`,
  exactly as the caller has it.
- **`triage-line`** (optional): `Design: routine in <issue>`, `Design: approved at pickup in <issue>`,
  or `Trivial: <what changed, and why it touches no behaviour>`.
- **`design`** (optional): inline text or path of design the issue does not hold, such as an approved
  design or the routine choices decided in the build, to carry in the description.
- **`footer`** (optional): lines to end the description with, such as `Close <id> on merge`.
- **`evidence`** (optional): the directory of the e2e evidence the verification report names.
- **`coverage`** (optional): the cross-repo coverage report from `review-change`, stamped with the
  same commit as `verification`.
- **`draft`** (optional): `yes` opens a draft, `no` (default) opens it ready for review. Required
  evidence gaps always open a new PR as a draft. A refresh keeps the review status the PR has.
- **`pr`** (optional): the URL of the open PR or merge request to refresh, such as one a repair
  updates. With it, the skill refreshes that PR and never opens another.
- **`expected-head`** (required with `pr`): the full SHA the PR's branch should hold on the code host
  before this run writes.
- **`deadline`** (optional, with `pr`): the ISO-8601 time after which no write may start.
- **`describe-only`** (optional): `yes` or `no`, default `no`. With `yes`, the skill writes the
  description to `output` and opens no PR.
- **`checkout`** (optional): the worktree of the repo the PR is for, when it is not the current
  directory, such as one linked repo of a work item across repos. Every git, `gh`, `glab` and
  `visual-pr` command runs there.
- **`related`** (optional): inline text or path of the `## Work item` section shared by every PR of a
  work item across repos: its sibling PRs, the tested revisions and the combined outcome. Carried
  verbatim.

A missing or unreadable required input ends the run as `blocked: missing <input>`, `pr` without
`expected-head` as `blocked: missing expected-head`.

## Outputs

- **`output`** (required): the path the description is written to, as sent.

Writes its ports only on `done`, overwriting any file there, and no other file. It also writes `output`
when it ends `blocked` after step 1, so the caller can hand the description back to paste.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <PR or merge request url>`, or `done: <output>` when `describe-only` is `yes`.
- `decision needed`: none. Every part of the description comes from an input.
- `blocked`: `blocked: <reason>`:
  - `blocked: no PR on <host>`: `origin` is neither on GitHub nor on GitLab. The description is at
    `output`.
  - `blocked: missing gh`, `blocked: missing glab` or, on GitHub, `blocked: missing visual-pr`: a
    tool the code host needs is not installed, and `describe-only` is not `yes`. Nothing was pushed.
  - `blocked: refresh withheld on <url>: <reason>`: before a write to the PR at `<url>`, `guard.mjs`
    could not confirm the PR, its open state, the expected head or the time left. That write and every later one are
    skipped; earlier ones stand.
  - `blocked: <command> failed: <output>`: the push or the PR CLI failed.
  - `blocked: visual-pr on <url>: <reason>`: the PR at `<url>` is open and its description written,
    but `visual-pr` ended `blocked`, so its visual block is not refreshed. With `describe-only`,
    `blocked: visual-pr: <reason>`, and `output` holds the description without the block.
  - `blocked: stale coverage`, `blocked: malformed evidence` (step 1) or `blocked: preliminary ledger`.
  - `blocked: missing <input>`, `missing review-change`, or `output overwrites <input>`.

## Steps

### 1. Description

Check required bindings and reject `output` matching any input path as `blocked: output overwrites
<input>`. Run `node <skill-dir>/scripts/evidence-risk.mjs --verification <verification>`, adding
`--coverage <coverage>` when passed. Here `<skill-dir>` is this skill's directory. Report stale
coverage as `blocked: stale coverage` and other malformed evidence as `blocked: malformed evidence`.
Use nonempty stdout verbatim under `## Evidence`, including
**🟥 Risk — required verification incomplete** and each unchecked criterion or contract with its
reason. Nonempty output sets effective `draft` to `yes` for a new PR.

Compose the description: the author text fills the repo's PR template (`.github/pull_request_template.md`,
`.github/PULL_REQUEST_TEMPLATE/`, `.gitlab/merge_request_templates/Default.md`) where one exists, and
carries:

- the `closing-reference` and the `triage-line`, and the `design` when passed. List each `(implementer)`
  decision, from a `Decided:` line in `design` or a ledger finding's reason, with the settled decisions,
  with the rule it followed: a fact of the change, not a question;
- the `related` section, when passed, as it is;
- **Open findings**: every finding of the ledger whose verdict is `open`, with its ID, severity, axis,
  location and summary, and its status and reason (an escalated one with the choice that was made). With
  none, say so.
- **Evidence**: the formatted risk, then scripted results, mutation outcomes, scenario results and
  named cross-repo coverage, when supplied. Say what each evidence file shows, and attach
  it where the code host allows.
- the `footer`, last.

The author text is the same on every code host, with or without `visual-pr`. Write it to `output`.

### 2. Describe only

When `describe-only` is `yes`, run `visual-pr` with `output` set to this skill's `output` (and
`checkout`, when passed), when it is installed: it adds its block above the description just written.
A `blocked: <reason>` from it ends the run `blocked: visual-pr: <reason>`. Then `done: <output>`. The skill opens no PR or merge request,
pushes nothing, needs neither `gh` nor `glab`, and the code host plays no part. Steps 3 to 5 do not run.

### 3. Destination

Settle the destination before pushing. With `checkout`, every command below runs
there (`git -C <checkout>`), and `visual-pr` is given the same `checkout`.

- The **code host** is `origin`'s host, from `git remote get-url origin`. Neither GitHub nor GitLab:
  end `blocked: no PR on <host>`. Its CLI not installed: end `blocked: missing gh` or `missing glab`.
  On GitHub, `visual-pr` not deployed: end `blocked: missing visual-pr`.
- Without `pr`, look for an open PR of the branch (`gh pr list --head <branch> --state open --json
  url,headRefOid`, or `glab mr list --source-branch <branch> --output json`: `web_url`, `sha`). One
  found is refreshed as if passed as `pr`, with its head as `expected-head`. None found: open a new PR.
- **Guard.** Before each write to a PR being refreshed, run
  `node <skill-dir>/scripts/guard.mjs --pr <pr> --expected-head <expected-head>`, adding
  `--deadline <deadline>` and `--checkout <checkout>` when passed. Exit 1 ends the run
  `blocked: refresh withheld on <pr>: <reason>`, `<reason>` minus its `refresh withheld: ` prefix. Exit 0 prints the PR's
  `branch`, `head` and `draft`. Run it once now.

### 4. Push

When `HEAD` is already the branch's head on `origin`, push nothing. Otherwise run the guard for a
refresh, then `git push -u origin HEAD`. A refresh pushes only to the branch the guard confirmed: it
never recreates a deleted branch. From here on, `expected-head` is the pushed `HEAD`.

### 5. Open or refresh

- **A new PR on GitHub**: `gh pr create --base <base> --title <title> --body-file <output>`, adding
  `--draft` when effective draft is `yes`. The URL it prints is `pr` from here on.
- **A new merge request on GitLab**:
  `glab mr create --target-branch <base> --title <title> --description <description> --yes`,
  adding `--draft` when effective draft is `yes`.
- **A refresh**: run the guard, then `gh pr edit <pr> --title <title> --body-file <output>`, or
  `glab mr update <number> --title <title> --description <description>`. Leave its review status as
  it is, whatever the evidence, CI or monitoring says: never `gh pr ready`, never a draft flag.

On GitHub, run the guard, then `visual-pr` with the PR number. It stamps the block with the pushed
commit. Its `blocked: <reason>` ends the run `blocked: visual-pr on <pr>: <reason>`. GitLab keeps
the description as written.

Then `done: <PR or merge request url>`.
