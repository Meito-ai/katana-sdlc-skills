# Reviewing and publishing across repos

After [build.md](build.md), every repo shares round 0 and up to three fix cycles in the home's `<run>`.

## 1. Review the combined change

On build.md step 7's fresh verifier, run `review-change` with `handoff=<run>/handoff-<n>.md`,
`participants` (`handoff.mjs resolve`), `workspace`, `verification=<run>/integrated-<n>.md`, `issue`,
`prd`, `adrs` (shared + cross-repo), `standards` (home's), `contracts`, `state-rules` (each repo's newest),
`output=<run>/review-change-<n>.md`,
`coverage=<run>/coverage-<n>.md`, no `verification-map`. In fix cycles add `since` (last reviewed
handoff), `ledger=<run>/address-findings-<n>.md`, `round=<n>`. On the overlapped
[schedule](../fix-rounds.md#schedule), the preliminary review takes `verification=<run>/handoff-<n>.md`
and reconcile `since=<run>/handoff-<n>.md`. Parse via
`node <review-change dir>/scripts/ledger.mjs parse --input <run>/review-change-<n>.md`. Record
[round measurements](../fix-rounds.md#round-measurements) in `attempts.md` keyed by all reviewed heads.

## 2. Route

Run `node <skill-dir>/scripts/rounds.mjs complete <run> <n> <repo>=<head>... --verification <run>/integrated-<n>.md --ledger <run>/review-change-<n>.md --coverage <run>/coverage-<n>.md`
(`--prior-ledger <run>/review-change-<n-1>.md` for cycles 1–3; omit `--ledger` only on failure before
review) with every repo the round began with, then
`node <skill-dir>/scripts/rounds.mjs route <run> --verification <run>/integrated-<n>.md --ledger <run>/review-change-<n>.md --coverage <run>/coverage-<n>.md`.
The route is one decision for the item (`owners` and `unattributed`):

- `open-pr`: publish (step 4) with `draft` (`no` opens ready; evidence gaps alone make every PR a draft naming them).
- `fix-cycle`: run step 3 as `nextRound`. `address-findings` decides decision-needed findings ([fix rounds](../fix-rounds.md#fix-within-a-cycle)).
- `pause`: stop per [the pause](../fix-rounds.md#boundary-and-decisions); withhold every PR.
- `stop-before-publish`: report per [the terminal report](../fix-rounds.md#reassessment-and-stop) with owners and unattributed failures; withhold every PR.

## 3. Fix cycle

Read `rounds.mjs status <run>`. Before cycle 2 or 3 edits (resume included), apply
[the reassessment gate](../fix-rounds.md#reassessment-and-stop) across all repos via
`node <skill-dir>/scripts/rounds.mjs reassess <run> <n> <repo>=<head>... --verification <run>/integrated-<n-1>.md --ledger <run>/review-change-<n-1>.md`.
Resume an active cycle in place; else record one [decision](../fix-rounds.md#boundary-and-decisions)
pinned to every repo head and reserve it via
`node <skill-dir>/scripts/rounds.mjs begin <run> <n> <repo>=<head>...`. All repos share one 3-attempt
class budget per cycle in `<run>/attempts.md`. Route each failure to its owning repo:

- **Findings.** For each repo listing `findings`, dispatch a fresh-context subagent to run
  `address-findings` with that `repo`, `checkout=<worktree>`, `checks` set to the repo's single-test
  command, `standards`, `adrs`, `issue`, `decisions`, `history=<run>/attempts.md`, `cycle=<n>`,
  `start` (repo head at cycle start), `ledger` (last reviewed ledger for first repo, previous output
  after), `state-rules` (that repo's newest summary), `state-rules-output=<run>/<repo>/state-rules-<n>.md`,
  `output=<run>/<repo>/address-findings-<n>.md`. It returns only its result line, the commit
  SHAs and the addressed ledger path (plus attempt records and any `scope-conflict`). Persist all
  returned attempts in `attempts.md`; stop terminally on `scope-conflict`; `expansion` pauses after the cycle. Copy last output to
  `<run>/address-findings-<n>.md` and verify via
  `node <review-change dir>/scripts/ledger.mjs check --before <last-reviewed-ledger> --after <run>/address-findings-<n>.md --by implementer`.
  On resume, reuse each checkout's valid outputs and commits before dispatching unfinished work.
- **Failed checks.** For each repo listing `checks`, rerun `build-issue` (build.md step 3) with
  `verification=<run>/<repo>/checks-<n-1>.md`.
- **Unattributed failures.** Inspect the failing case and `## Participants` in `integrated-<n-1>.md`
  and rerun the causing repo's `build-issue` with `verification=<run>/integrated-<n-1>.md`. A cause in
  an unchanged repo revises scope per [scope.md](scope.md) and enters the design gate.

Rerun build.md steps 4–7 with `<n>`: checks only for moved heads (`checks-report=<run>/<repo>/build-<n>.md`
when rebuilt; reuse unchanged repos), map update, handoff check, and integrated run with
`previous-evidence=<run>/integrated-<n-1>.md`. Then steps 1–2.

## 4. Publish the PR set

If any published repo's `origin` (target or changed home) is GitHub and `visual-pr` is absent, stop
and name it before pushing. Fetch **PR link** (`closing: yes` and `no`) per host (`references`). If
the map changed, add a home worktree outside checkouts on `home-map close`'s branch (`git -C <home> worktree add <tmp>/home-pr <branch>`). Pipe
`{item, title, route, handoff: <run>/handoff-<n>.md, references: {closing, related}, footer, targets: [{repo, worktree, base, branch}], home?: {repo, worktree, base, branch}}`
to `node <skill-dir>/scripts/pr-set.mjs plan` (exit 1 withholds every PR, including on head drift).

For each printed PR, run `open-pr` with `checkout`, `base`, `title`, `draft`, `related`, `footer`,
printed `pr`/`expected-head`, `closing-reference`, `ledger=<run>/review-change-<n>.md`,
`verification=<run>/integrated-<n>.md`, `coverage=<run>/coverage-<n>.md`,
`evidence=<run>/evidence-<n>/`, `triage-line`, `design` (SKILL.md step 9), `significant-decisions`
(recovered and commit-verified per SKILL.md step 9 when any exist),
`output=<run>/<repo>/open-pr.md`. Report each URL and record via
`node <repair-pr dir>/scripts/monitor.mjs published <run> --url <url>`. Rerun `plan` with
`urls: {<repo>: <url>}` and `open-pr` per PR for sibling links. Remove home worktree. Single PR keeps
closing reference and footer; resumed runs republish in full. Report per SKILL.md step 9. Once every
expected PR (including any changed home map PR) is published, open and non-draft, run SKILL.md step
9's `in-review` move with the full set; any draft or unpublished PR withholds review for `repair-pr`.

Then [hand off](../SKILL.md#10-hand-off) the whole set (map PR included) with `checkout`, `base`,
`branch`, verified head and `verifiedTogether: true`, preserving published URLs and unfinished step on partial stop.
