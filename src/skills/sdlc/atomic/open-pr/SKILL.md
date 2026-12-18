---
name: open-pr
description: "Push a branch and open or refresh its PR or GitLab merge request, describing it from the review ledger and verification report. Use when a verified, reviewed branch is ready for review."
---

# Open PR

Put a finished branch in front of reviewers: push, compose the description from the ledger and
verification report, and open or refresh the PR. Never merge. A refresh keeps review status and writes
nothing it cannot first confirm. With `describe-only`, write `output` and stop.

## Requirements

- **`review-change`**, whose ledger script reads `ledger`: run
  `node <review-change dir>/scripts/ledger.mjs parse --input <ledger>`, where `<review-change dir>` is
  where `review-change` is deployed; a refused preliminary ledger ends `blocked: preliminary ledger`.
  When it is not deployed, end `blocked: missing review-change`.
- **On GitHub**: **`visual-pr`**, which writes the description's visual block, and **`gh`**.
- **On GitLab**: **`glab`**; the description gets no visual block.
- With `describe-only`, no code host CLI: `visual-pr` adds its block when installed.

## Inputs

- **`base`** (required): target branch.
- **`title`** (required): PR title with any caller reference.
- **`ledger`** (required): path of the last review ledger.
- **`verification`** (required): path of the final verification report.
- **`closing-reference`** (optional): item link text (e.g. `Closes #12`), verbatim.
- **`triage-line`** (optional): `Design: routine in <issue>`, `Design: approved at pickup in <issue>`,
  or `Trivial: <what changed, and why it touches no behaviour>`.
- **`design`** (optional): inline text or path of design not in the issue (approved design or build
  decisions).
- **`significant-decisions`** (optional): inline text or path of significant choices and any focused
  formal model for `## Significant decisions` per [significant-decisions.md](significant-decisions.md)
  (omitted when none).
- **`footer`** (optional): closing lines (e.g. `Close <id> on merge`).
- **`evidence`** (optional): e2e evidence directory named in `verification`.
- **`coverage`** (optional): cross-repo coverage report from `review-change`, matching `verification`'s commit.
- **`draft`** (optional): `yes` opens draft, `no` (default) ready. Required evidence gaps always open a
  new PR as draft; refresh keeps current review status.
- **`pr`** (optional): URL of an open PR/MR to refresh (never opens another).
- **`expected-head`** (required with `pr`): full SHA expected on the host before writing.
- **`deadline`** (optional, with `pr`): ISO-8601 time after which no write may start.
- **`describe-only`** (optional): `yes` or `no` (default `no`); `yes` writes `output` without pushing or opening.
- **`checkout`** (optional): repo worktree when not cwd; every git, `gh`, `glab` and `visual-pr` call runs there.
- **`related`** (optional): inline text or path of a shared cross-repo `## Work item` section, verbatim.

A missing or unreadable required input ends the run as `blocked: missing <input>`, `pr` without
`expected-head` as `blocked: missing expected-head`.

## Outputs

- **`output`** (required): the path the description is written to, as sent.

Writes its ports only on `done`, overwriting any file there, and no other file. It also writes `output`
when it ends `blocked` after step 1, for the caller to paste; a step-1 block writes nothing.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <PR or merge request url>`, or `done: <output>` when `describe-only` is `yes`.
- `decision needed`: none. Every part of the description comes from an input.
- `blocked`: `blocked: <reason>`:
  - `blocked: no PR on <host>`: `origin` is on neither GitHub nor GitLab. The description is at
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
  - `blocked: stale coverage`, `blocked: malformed evidence` (step 1), `blocked: malformed significant decisions` or `blocked: preliminary ledger`.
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
- **`## Significant decisions`**: validate and render in memory with
  `node <skill-dir>/scripts/significant-decisions.mjs` per
  [significant-decisions.md](significant-decisions.md) (`recover` from commits and `ledger` when
  `significant-decisions` is omitted, piped on stdin to `render`, then `validate` the composed body
  on stdin before writing `output`). Omit the section when none exist; replace in place on refresh
  without duplicating;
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
