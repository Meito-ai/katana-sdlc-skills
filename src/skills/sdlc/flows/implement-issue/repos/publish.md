# Reviewing and publishing across repos

After [build.md](build.md), every repo shares round 0 and up to three fix cycles in the home's `<run>`.
Use the round `<n>` in filenames such as `handoff-<n>.md` and `integrated-<n>.md`.

## 1. Review the combined change

On the verifier of build.md step 7, still in fresh context, run `review-change` with
`handoff=<run>/handoff-<n>.md`, the `participants` that `handoff.mjs resolve` printed, its bindings as
`workspace`, `verification=<run>/integrated-<n>.md`, `issue`, `prd`, `adrs` (the shared ones and the
scope's cross-repo ADRs), `standards` (the home's), any known `contracts`,
`output=<run>/review-change-<n>.md` and `coverage=<run>/coverage-<n>.md`, and no `verification-map`
(the handoff names the map). In a fix cycle, add
`since` as the last reviewed handoff, `ledger=<run>/address-findings-<n>.md` and `round=<n>`.
An incomplete round may leave the last reviewed handoff older than `<n-1>`. Parse the ledger with
`node <review-change dir>/scripts/ledger.mjs parse --input <run>/review-change-<n>.md`.
Save the returned review summary and measurements in the same round's `attempts.md` entry as in
[round measurements](../fix-rounds.md#round-measurements), keyed by all reviewed repo heads.

## 2. Route

Run `node <skill-dir>/scripts/rounds.mjs complete <run> <n> <repo>=<head>...` with every repo the round
began with at its verified head, then `node <skill-dir>/scripts/rounds.mjs route <run> --verification <run>/integrated-<n>.md --ledger <run>/review-change-<n>.md --coverage <run>/coverage-<n>.md`.
The route is one decision for the whole item, with `owners` (repo-attributed failures) and
`unattributed` (failed journeys, contracts and handoff rejections):

- `open-pr`: publish (step 4) with the route's `draft`: `no` opens every PR ready for review; evidence
  gaps alone make it `yes`, so every PR of the set is a draft that names them.
- `fix-cycle`: run step 3 as cycle `nextRound`. `address-findings` decides
  decision-needed findings ([fix rounds](../fix-rounds.md#fix-within-a-cycle)).
- `stop-before-publish`: report IDs and reasons from `blockers`, failed checks by owner, unattributed
  failures, attempted corrections in `attempts.md` and repo heads. Withhold every PR.

## 3. Fix cycle

Read `rounds.mjs status <run>`. Before reserving cycle three or resuming its edits, apply
[the reassessment gate](../fix-rounds.md#before-cycle-three) across all repos. Resume an active cycle in place. Otherwise reserve it with
`node <skill-dir>/scripts/rounds.mjs begin <run> <n> <repo>=<head>...`, each changed repo at its
current head. Route each failure to the repo that owns it:

- **Findings.** For each repo whose `owners` entry lists `findings`, in turn, dispatch a fresh-context
  subagent to run `address-findings` with that `repo`, `checkout=<worktree>`, `checks` set to the
  repo's single-test command, `standards` and `adrs` as in build.md step 3, `issue`, `decisions`,
  `history=<run>/attempts.md`, `start` as that repo's head at the start of the cycle,
  `ledger` as a file (the last reviewed ledger for the first repo, the previous repo's output
  after) and `output=<run>/<repo>/address-findings-<n>.md`. It returns only its result line, the commit
  SHAs and the addressed ledger path. Copy the last output to
  `<run>/address-findings-<n>.md` and check it with
  `node <review-change dir>/scripts/ledger.mjs check --before <last-reviewed-ledger> --after <run>/address-findings-<n>.md --by implementer`.
  Save per-ID reasons in attempt history. On resume, reuse valid per-repo outputs and committed progress
  in each checkout before dispatching unfinished work.
- **Failed checks.** For each repo whose entry lists `checks`, rerun its `build-issue` (build.md step 3)
  with `verification=<run>/<repo>/checks-<n-1>.md`.
- **Unattributed failures.** Read the failing case and `## Participants` in the integrated report,
  find which repo's change causes it, and rerun that repo's `build-issue` with
  `verification=<run>/integrated-<n-1>.md`. A cause in an unchanged repo revises the scope per
  [scope.md](scope.md) and brings the new target to the design gate.

In cycle three give build retries the reassessed correction and regression cases.

Then rerun build.md steps 4 to 7 with `<n>`: checks only for repos whose head moved, with
`checks-report=<run>/<repo>/build-<n>.md` when this cycle rebuilt the repo and none when only
`address-findings` changed it (reuse the other repos' reports), the map update, the handoff and its
check, and the integrated run with `previous-evidence=<run>/integrated-<n-1>.md`. Then steps 1 and 2
again.

## 4. Publish the PR set

When the `origin` of any repo the set publishes (a target, or the home when the map changed) is on
GitHub and `visual-pr` is not deployed, stop and name it before anything is pushed. Get the item's link text with **PR link**, once with closing `yes` and once with closing `no`, for the
code host most targets use, and again for each target on another host, passed as its own
`references`. When the map changed, add a home
worktree outside every checkout on the branch `home-map close` named (`git -C <home> worktree add
<tmp>/home-pr <branch>`). Pipe
`{item, title, route, handoff: <run>/handoff-<n>.md, references: {closing, related}, footer, targets: [{repo, worktree, base, branch}], home?: {repo, worktree, base, branch}}`
to `node <skill-dir>/scripts/pr-set.mjs plan`, with `route` as step 2 printed it and `footer` as
SKILL.md step 9 sets it. Exit 1 withholds publication from every repo: report its reason and stop. It
also refuses a worktree whose HEAD is not the head the round verified.

For each printed PR, run `open-pr` with its `checkout`, `base`, `title`, `draft`, `related`, `footer`,
its `pr` and `expected-head` when printed, and `reference` as `closing-reference`, plus `ledger=<run>/review-change-<n>.md`,
`verification=<run>/integrated-<n>.md`, `coverage=<run>/coverage-<n>.md`,
`evidence=<run>/evidence-<n>/`, `triage-line`, `design` as in SKILL.md step 9, and
`output=<run>/<repo>/open-pr.md`. Report each URL the moment `open-pr` prints it and record it with
`node <repair-pr dir>/scripts/monitor.mjs published <run> --url <url>`. Then rerun `plan` with `urls: {<repo>: <url>}` and run `open-pr`
once more per PR: each entry now names its PR and verified head, so `open-pr` refreshes that PR,
keeping its review status, and each lists its siblings' links. Remove the home worktree. A single PR
keeps the closing reference and footer. A resumed run republishes in full, refreshing the PRs already
open. Report every URL and any evidence gaps; for a `blocked: visual-pr on <url>: <reason>` or
`refresh withheld on <url>: <reason>`, that URL and reason, without claiming its visual was refreshed.

Then [hand off](../SKILL.md#10-hand-off) the whole set, the map PR included, each member with its
`checkout`, `base`, `branch` and the round's verified head, and `verifiedTogether: true`. When an `open-pr` stopped the set partway,
the members already published keep their URLs, the rest go without one, and the unfinished step is
that `open-pr` and its reason. A resumed run hands off again: it joins the same monitoring run.
