# Calling Katana from an orchestrator

A local [flow](../README.md#two-execution-models) handles the conversation, tracker operations
and retries. To run the same building blocks unattended, install the atomic skills you need and
give those responsibilities to your runner. A **stage** below is the work between two points
where your runner may wait for a person.

## Binding inputs and outputs

Read the [atomic skill contracts](./atomic-skills.md) for each call. Supply every required
input and path explicitly. Fetch the issue, PRD, labels and any blockers from your tracker.
Keep short results inline where the receiving skill accepts text. Use paths for files,
directories and data that must survive a worker handoff.

A practical convention is to create `<run>` outside the checkout, for example
`$TMPDIR/katana/<item-key>/`. Keep separate paths for each ticket and review round.
Your runner supplies these bindings. The skills won't infer them from a directory name.

| Call | Example bindings |
| --- | --- |
| `resolve-workspace` | In a factory repo, run it first in each worker, from that worker's checkout of the factory repo, with the `item` and its recorded `## Repository scope` as `scope`. Read the bindings inline, or pass `output` to save them for the next call. A `decision needed` asks whether one repo is a change target. |
| `check-ready` | Pass `item` and any `prd` or `blockers` inline. Read the report in the reply. |
| `triage-tech-design` | Pass requirements or a published `item` and any `adr-conventions`. Read the YAML report. A `routine` verdict needs no Engineer. |
| `draft-design` | For a `significant` verdict, pass the same `item` and the report as `gaps`. Route the draft (including `## Alternatives` when present and any `open:` rows in `## Artifact lifecycle`) to an Engineer; approve only with no `open:` lifecycle rows remaining, save `## Coupling` and `## Artifact lifecycle` alongside interfaces, omit `## Alternatives` on save, and record rejected options in proposed ADRs. |
| `survey-area` | Pass `item`, any `knowledge-base` and, when the repository's `Verification:` line is set and not `none`, that path as `verification-map`. The notes then cite the mapped features, entry points and testing seams. |
| `reproduce-bug` | Pass `restatement`, any `area-notes` and the same optional `verification-map`. With a pack it drives the matching mapped journey and reports the result or exact blocker after teardown. |
| `build-issue` | Pass `issue`, `checks`, any approved `design` and the optional `verification-map`. With a pack it commits the feature file and index updates separately before its final checks. Use the build report inline or write it when handing it to the scripted check stage. For a linked repo, add `checkout`, `repo` and `standards` (see [Building across repos](#building-across-repos)). For the home's product map, a map-only run takes a home worktree as `checkout`, `verification-map` and `code-diffs`. |
| `check-change` | In the implementer worker, pass the build report as `checks-report` and set `output`; with an `E2E:` command, also `criteria` and `evidence` for the changed eval scenarios. For a linked repo, add `checkout`, `repo`, `checks` and any `mutation`, then join the reports with `verify-behavior`'s `scripts/handoff.mjs`. Hand off only a report that is clean and passing at the pinned commit; a failure goes back to the build. |
| `verify-behavior` | In a fresh verifier, pass `check-change`'s report as `checks-report` (a stale one ends `blocked` for repair with `check-change` in that checkout) and bind `base`, `criteria`, optional `approvals` (the approved issue, PRD and ADRs that may authorize a changed map expectation), optional `verification-map`, `output` and `evidence` (criteria plus diff-affected verification-pack journeys from the base and HEAD maps go into `## Evidence`). For a ticketless feature run against a verification pack, pass `features` (IDs or `all`), optional `verification-map`, `output` and `evidence`; for a product map in a factory repo, also `participants`, one `<name>@<revision>: <path>` line per code repo, with paths recomputed on each worker. For an integrated run across repos, pass `handoff`, the `participants` that `handoff.mjs resolve` prints, `criteria`, `approvals`, `output` and `evidence`, from a home checkout at the map candidate, and no `base`. |
| `verify-change` | Existing single-call callers keep `mode` (`combined`, `e2e-only`, `features-only`) and their bindings; it runs each through `check-change` or `verify-behavior`. |
| `maintain-verification-map` | On a clean checkout of the branch a repair should land on, pass optional `verification-map`, `surfaces` and `base`. For a factory repo's product map, optionally pass `participants`; by default each code repo is pinned at its fetched remote default branch. Read `Outcome:` and `Repair:` from the inline report, or pass `output` for a copy. See [Scheduled verification map maintenance](#scheduled-verification-map-maintenance). |
| `review-change` | Pass `base`, the final `verification` report, `issue`, any `contracts` and the optional `verification-map`, which the Standards axis treats as a standard. Set separate `output` and `coverage` paths and save them with the reviewed SHA. To overlap runtime verification, start it beside `verify-behavior` with `evidence-pending: yes` and `check-change`'s report, then reconcile: `since` at the same commit, the preliminary `ledger`, its coverage as `preliminary-coverage` and the final report. Never route or publish a preliminary ledger. Across repos, pass the build `handoff` in place of `base`, the integrated report as `verification`, the `participants` that `handoff.mjs resolve` printed and the worker's `workspace` bindings (see [Reviewing and publishing across repos](#reviewing-and-publishing-across-repos)). |
| `address-findings` | Pass the last ledger and a fresh `output`, with `decisions`, relevant finding `history` and the original cycle `start` SHA. When findings name a `Repo`, run it once per owning repo with that `repo` and its worktree as `checkout`, each run reading the previous one's output. |
| `open-pr` | Pass `base`, `title`, the final `ledger` and `verification`, `coverage`, `evidence`, `output` and `draft` (`no` for a PR ready for review, `yes` on an evidence gap). To refresh a known PR, also pass its URL as `pr`, the head its branch should hold on the code host as `expected-head` and any `deadline`: it then keeps the PR's review status and ends `refresh withheld on <url>` rather than write what it cannot confirm. Across repos, run it once per PR from `implement-issue`'s `scripts/pr-set.mjs plan`, with that repo's worktree as `checkout` and the plan's `related` section. |
| `assess-pr` | After publication, write a `katana-pr-snapshot/1` file for the PR from your code host's API or event (`repair-pr`'s `scripts/snapshot.mjs collect` writes one through `gh` or `glab`). Pass it as `snapshot`, with the head you published as `expected-head` and the issue's scope and criteria as `issue`. Read `verdict:` from the reply. It reads only the snapshot and never waits, so your runner polls or reacts to host events and routes `repair` findings to its implementer. |

### Repositories a work item spans

A work item can span several repos registered under a factory repo's `## Other Repos`. Two records
keep them apart. **Workspace bindings** are local: each repo's role, checkout path, availability,
instructions, standards, ADRs and commands on this machine. **Repository scope** is portable: the
`## Repository scope` section of the PRD and the issue, holding each repo's name, role, evidence and
ADR ids but no path. Pass the bindings as `workspace` to the skills that read code (`survey-area`,
`reproduce-bug`, `draft-design`), and the recorded section as `scope` to `resolve-workspace`.

You need not run `resolve-workspace`. Your runner may write the bindings itself, in the
[bindings format](../src/skills/sdlc/atomic/resolve-workspace/bindings.md), from its own registry or
checkout layout: `Workspace:`, then per repo `## <name>`, `Role:`, and `Checkout:` or `Path:`, with
`Evidence:` on each target and dependency. The linked repos need no factory block and no Katana
install, and a skill given bindings never reads `## Other Repos`. A single-repo run passes no
bindings and behaves as before.

An unavailable repo ends the call `done`, with an `Effect:`: decide whether a missing target stops
the stage (`blocks implementation`), and treat a missing dependency (`evidence gap`) as missing
evidence, not a failure.

### Building across repos

Every target gets its own branch and worktree, and its own build and checks there. The home repo is
never a stand-in: its checkout keeps its branch and its own `Checks:` never run for a target.

| Layout | Targets | Commands from | Commands run in | Handoff |
| --- | --- | --- | --- | --- |
| Standalone repo | The repo | Its `Checks:` line | Its checkout | The scripted report |
| Monorepo with several applications | The repo | Its `Checks:` line, covering each application | The repo root | The scripted report |
| Home repo, one linked code repo | That repo | Its `Commands:` in the bindings | That repo's worktree | One changed repo, plus unchanged dependencies |
| Home repo, several linked code repos | Each changed repo | Each repo's `Commands:` | Each repo's own worktree | Every changed repo, plus unchanged dependencies |

1. **Bind the targets.** The local flow runs `implement-issue`'s `scripts/targets.mjs prepare` with
   the bindings, the issue (for its `## Repository scope`) and the branch name. It refuses when a role
   differs from the issue's scope or a target is unavailable. Otherwise it creates or reuses one worktree
   per target from that repo's default branch: inside a bare-clone container, or beside a plain clone in
   `<clone>.worktrees/<branch>`, so the clone itself keeps its branch. Fetch each target first. `--repo <name>` prepares one target, so your runner can
   give each independent target its own worker. Your runner may create the worktrees itself instead.
2. **Build each target.** Call `build-issue` with `checkout` set to the target's worktree, `repo`, the
   target's `checks`, and `standards` and `adrs` holding the factory repo's shared ones plus the
   target's own. A linked repo needs no katana block: the commands come from the bindings. Build a
   target that consumes another target's new interface after that target. Build the others at once.
3. **Check each target.** In the same worker, call `check-change` with that `checkout`, `repo`,
   `checks`, any `mutation`, `base` and the build report as `checks-report`. The report stamps
   `Repo:` and the `Worktree:` where the commands ran.
4. **Update the product map.** When the home keeps a map, reconcile it once with every target's diff:
   call `build-issue` on a detached worktree of the home with `verification-map`, `code-diffs` (one
   `<repo>@<base>..<head>: <path>` line per changed target) and the pack index checker as `checks`. It
   writes one map-only commit, or none when no feature needs updating. Branch the home only when that
   commit exists, so an unchanged map leaves its history and branches alone. The local flow does this
   with `implement-issue`'s `scripts/home-map.mjs open` and `close`; your runner may use
   `git worktree add --detach` and `git update-ref` instead. Keep the map's base and candidate SHAs.
5. **Hand off.** Join the reports with `verify-behavior`'s `scripts/handoff.mjs compose`, listing each
   changed repo's worktree, base, report and any `mutation` command, each dependency's checkout or
   why it is unavailable, and the map's path, base and candidate ([format](#build-handoff-format)).
   The handoff records each changed repo's base and head, each unchanged revision and every command
   outcome by repo. Transfer it with the reports. The receiving worker runs `handoff.mjs check`, passing
   its own checkouts as `--checkout <repo>=<path>`. A failed command, changes left by tooling, a stale
   report, a report run in another checkout, or a local checkout at another revision rejects it,
   naming the repo.
6. **Verify the combined product** on an independent worker. It resolves its own bindings, then runs
   `handoff.mjs resolve --handoff <file> --workspace <bindings>`, which finds each repo's local path,
   requires every handed-off revision there and the commands each changed repo recorded to equal the
   ones it finds, and prints `participants`. It checks the home out detached at the map candidate and
   calls `verify-behavior` with `handoff`, `participants`, `criteria`, `approvals`,
   `output` and `evidence`. The map is compared at its own base and candidate, journeys are selected
   from both versions by the code diffs, and the product is driven from worktrees pinned at the
   handed-off revisions. A failed journey stands even when every repo passed its own checks; an
   unavailable dependency leaves its journeys as gaps; with no map, each criterion is exercised by
   fallback driving.

#### Build handoff format

```bash
node <verify-behavior dir>/scripts/handoff.mjs compose < handoff-input.json > handoff.md
```

The input names each changed repo's worktree, base ref and report (and its `mutation` command when one
is configured), and each participating repo the item left unchanged, by checkout or by why it is
unavailable:

```json
{
  "item": "SHOP-12",
  "changed": [{ "repo": "shop-web", "worktree": "/abs/shop-web/feat-x", "base": "origin/main", "report": "/abs/run/shop-web/checks-0.md" }],
  "unchanged": [{ "repo": "payments", "checkout": "/abs/payments" }, { "repo": "ledger", "unavailable": "not on disk" }],
  "map": { "repo": "factory", "checkout": "/abs/factory/main", "path": "docs/verification", "base": "<sha>", "candidate": "<sha>" }
}
```

It reads each worktree as it stands and writes:

```markdown
# Build handoff

Item: SHOP-12
Outcome: pass

## Changed repos

| Repo | Base | Head | Status | Mutation | Report |
|---|---|---|---|---|---|
| shop-web | <merge-base sha> | <head sha> | pass | not configured | `/abs/run/shop-web/checks-0.md` |

## Unchanged repos

| Repo | Revision |
|---|---|
| payments | <head sha> |
| ledger | unavailable: not on disk |

## Map

| Repo | Path | Base | Candidate |
|---|---|---|---|
| factory | docs/verification | <base sha> | <candidate sha> |

## Checks

| Repo | Command | Exit | Result |
|---|---|---|---|
| shop-web | `npm test` | 0 | pass |
```

`Status` is `pass` only when the report's `Worktree:` is that worktree, its `Repo:` (when present)
names the repo, its `Commit:` is the worktree's HEAD, the worktree is clean, `Checks left changes:
none`, every command passed, and any mutation run completed with the configured command (`fail:
mutation not run` when a configured one did not). Otherwise it names the first fault:
`wrong checkout: ran in <path>`, `stale: report at <sha>`, `dirty: <files>` or `fail: <commands>`.
`Outcome: pass` needs every changed repo to pass.

```bash
node <verify-behavior dir>/scripts/handoff.mjs check --handoff handoff.md [--checkout <repo>=<path> ...]
```

Prints `{"outcome":"pass","problems":[]}`, or exits 1 with `"outcome":"reject"` and one
`{repo, reason}` per fault. Pass each local checkout the worker will use: one at another revision
than the handoff's head, revision or map candidate, or with uncommitted changes, is a fault. Paths
are local: another worker resolves its own checkouts and passes those, keeping only the repo names
and SHAs.

```bash
node <verify-behavior dir>/scripts/handoff.mjs resolve --handoff handoff.md --workspace bindings.md
```

Prints `outcome`, `problems`, the `participants` lines for `verify-behavior`, the `unavailable`
dependencies and the `map` with this worker's home path. It rejects, naming the repo, a target this
worker lacks, a revision it has not fetched, and a changed repo whose recorded commands differ from
the `Commands:` its bindings give (`commands differ: ...; rerun its checks`).

`test/implement-issue/targets.spec.js` and `test/verify-behavior/handoff-across-repos.spec.js` exercise
these steps with a home repo whose own command must never run, and two code repos with different
toolchains. `test/build-issue/code-diffs.spec.js`, `test/implement-issue/home-map.spec.js`,
`test/verify-behavior/handoff-worker.spec.js` and `test/verify-behavior/integrated-plan.spec.js` exercise
the map update, the handoff to a worker holding fresh clones at other paths, and the integrated plan.

During specification, a `routine` verdict lets `draft-spec` draft through its `design`
directory without approval. Ask about timing only if the verdict is `significant` and timing
is open. Pass the approved draft to `draft-spec` as `design-context`. If the team defers,
pass `deferred=yes` instead. At implementation, repeat the assessment and draft immediately
when it is significant. `build-issue` decides a routine seam the issue doesn't list, records it
as a `Decided:` commit trailer and reports it under **Decided in the build**. When the `needs-tech-design` label is the only significance
(`requested`), ask a person whether to draft anyway or clear the label.

Use a fresh output path distinct from all inputs. An existing output can be overwritten.
Bring the repository's `Checks:` line into each worker for verification. Review needs a harness
that can launch sub-agents.

## Results and decisions

Read the **last line** of each reply for the result and preserve it verbatim. Parse the report
separately for the verdict that determines the next step.

- `done` or `done: <path or URL>` means the call completed. Inspect the result before advancing.
  For example, `check-ready` starts with the readiness kind, then `Bug: yes` or `Bug: no`.
  Only a bug has a `Spec review:` line. A verification report can record failing checks even
  when the call ends in `done: <path>`.
- `decision needed: <question>` sends the question and the two preceding lines, `Options:` and
  `Recommendation:`, to a person. Record the answer and call the same skill again. After design
  approval, `implement-issue` answers a `build-issue` `decision needed` itself, by the nearest
  settled rule, as an `(implementer)` answer.
- `blocked: <reason>` stops that chain. Report the reason. If you're routing an initial request,
  pass a blocked readiness line to `triage-request` as `readiness` so it can route missing specs
  or reproduction work.

Pass answers only through `decisions`, inline or as a file. Use one line per answer.

```text
Generate a formal model of this design? -> no (Sam)
```

The last answer for a question holds. A `(provisional)` answer lasts only until a person answers.
An `(implementer)` answer is the implementer's own choice after design approval. It settles a
finding or a build question, but never replaces a person's answer or stands in for a person's go-ahead.
When reading published Markdown, skills unwrap one outer code fence and ignore backslashes before
punctuation. Other nonblank lines that don't match the format yield `blocked: decisions is malformed`.

## Review and PRs

Route on scripted results, observed E2E failures and `Outcome:` from the review ledger.
`accepted` after successful checks and scenarios opens the PR ready for review. `revision needed` returns
findings to the implementer. So does `decision needed`: after design approval, `address-findings`
decides each flagged choice by the nearest settled criterion, ADR or standard and records it as
`F<n>: <question> -> <choice>, per <rule> (implementer)` in the finding's reason. Add those lines to
`decisions`; the PR lists them as decisions of the change. Unavailable required evidence alone opens it as a draft with the risk and reasons shown.

For each cycle, reserve its number before authorizing edits. Run `address-findings` on the last
ledger with a fresh output path, passing decisions, prior attempts (`history`), the current `cycle`
and the cycle's start SHA. Each defect class gets up to three internal correction attempts per outer
cycle (persisted in `attempts.md` even when uncommitted attempts fail, and recovered across retries
and replacement IDs). Fix related IDs together per owner, require passing targeted checks before
marking a fix as fixed, and keep separate reasons. Run scripted verification on the final SHA and
recheck affected scenarios with `previous-evidence`, then re-review using the previous reviewed
commit as `since` and the **addressed** ledger as `ledger`. Reconcile round measurements in
`attempts.md` via `rounds.mjs complete` before routing again (any missing or inconsistent record
withholds the completion marker). The local flow allows three outer cycles after initial
verification. Before cycle 2 or 3 edits (including on resume), match blockers against prior open and
closed findings across ID, location and repo changes, record the reassessment in `attempts.md`, and
validate it via `rounds.mjs reassess`. Resume from that record and the existing markers.

Before the first build the flow records the verification boundary (requirements, obligations,
representative cases, limits) in `attempts.md`. Before reserving each cycle it appends a decision
pinned to the heads: `continue` names every open blocker, the stamped reports and current ledger it
rests on, and a specific in-scope correction, with no approval asked; `pause` records the kind
(`scope`, `expansion`, `no-credible-fix`), attempts, remaining budget, a recommendation and one
question, and withholds every cycle and publication. A fix worker that finds only an expanding fix
records an `expansion` attempt, which pauses the same way; a proven conflict with an approved rule
stays a terminal `scope-conflict`. A blocker that lacks an obligation, evidence or consequence takes
`clarify`: it is answered and re-reviewed at the same head once, never starting a cycle. The pause
survives sessions in `attempts.md`; only a recorded Engineer resolution releases it, after which the
flow re-reads requirements, commits and evidence and decides again. `rounds.mjs begin` refuses a
cycle whose decision is missing, stale, malformed or older than the boundary. If a
blocker remains at the cap or hits an approved-scope conflict, report outstanding IDs, attempted
corrections, measurements and SHA before any publication.

After publication `implement-issue` records each URL and its first publication time with
`repair-pr`'s `scripts/monitor.mjs published`. It then hands the PR, or the linked set, to `repair-pr`
in the same session. The handoff carries each PR's checkout, base, branch, verified head and evidence,
the original input, and the unfinished step when publication stopped partway. `/repair-pr <URL>` (or a
PR number, or no argument on its branch) enters the same loop on request. It reconstructs the scope
when no Katana run left one.

`scripts/monitor.mjs` owns each run's limits, in `<git-dir>/katana/<branch>/repair-pr/run-<n>.json`.
A run lasts 30 minutes from first publication, or from a fresh request, and allows three repair cycles
for the work item. Observation uses no cycle. Pass `--now` to drive its clock from a runner.

- `start` makes the session the writer, or joins as an observer while another session's writer
  lease (three minutes since its last call, fifteen while a repair is under way or due, or a verification
  or description refresh is owed) holds. Once that lease lapses, the next session resumes
  the run with its deadline, used cycles and retired PRs. After a run ends, only an explicit request
  starts a fresh, numbered run; an automatic handoff never does. An explicit request also takes up a
  head that moved (`adopted`): it drops that PR's evidence, sets any local repair aside and asks for
  a fresh verification of it and of every PR resting on it. A fresh run carries over what the previous
  one verified at the same head, settles that run's unrecorded writes against the live head
  (`reconciled`), and verifies any head no run here verified. An untrusted record is never used: an
  explicit request starts a run beside it and reports it under `prior`.
- `observe` takes one `{url, verdict, snapshot}` row per watched PR from `assess-pr` and the snapshot.
  It retires merged and closed PRs. On an unexpected head it pauses that PR and every sibling verified
  with it. A PR that needs a repair or cannot be read is blocked. It answers `repair` (with the URLs
  to repair while cycles remain), `verify` (heads owed an independent verification, recorded with
  `record-verification`), `refresh` (a landed push's description), `poll`, `final-assessment` or
  `handoff`. A push whose outcome was unknown is settled here against the observed head: its own
  commit means it landed, the starting head means it did not. Success needs every
  remaining PR clean, at an unchanged head and with no new automated feedback for two minutes, then
  an assessment taken after that window. A due or active repair holds that window back.
- `reserve-cycle` takes one of the three cycles for a coordinated attempt across the PRs it names,
  before any edit, a conflict repair included. `decline` blocks a PR whose failure the change did not
  cause, without a cycle, keeping its reason, `--need` and `--restore` until the head moves; with
  `--unverifiable` (an unreadable head, or a checkout `align` refused) it also holds back a verification
  the head owes. `check-write --head <sha>` clears one write right before it and records the
  commit it leaves: the session holds the run, time is left, the PR is still in the active cycle (or
  owes a refresh), was observed open at its expected head within the last minute, and has no earlier
  push of unknown outcome; a push also needs the PR to owe no verification its cycle's gate did not
  cover. It prints the head and deadline the write's own guard (`open-pr`'s) must
  confirm on the host. `record-write` keeps what each write came to (`pushed`, `refreshed`, `withheld`,
  `failed` or `uncertain`), even after a merge or the deadline; a push makes the pushed commit the head to assess next and moves what linked PRs rest
  on. `close-cycle` ends the cycle as `pushed`, `kept-local` (another cycle may try) or `stopped`.
- `handoff` lists each PR's revisions, outcome, review status, attempts with their outcomes, writes,
  risks (a repair kept local included), evidence and next action, that is a final status or the
  blocker, remedy and command. Overall success is withheld while any PR is paused, blocked,
  unverified, unpublished or closed unmerged.

A repair changes only the PR's own head branch: `scripts/merge-base.mjs` merges the PR's actual base
into it (never a rebase, never into the base) and concludes a resolved conflict or abandons it, and
`scripts/gate.mjs` passes a push only when every report is stamped for the commits to push and shows
no failure or missing evidence. After a moved head, `scripts/recover.mjs inspect` lists the commits and
files since the expected head, and `align` moves a checkout to the new head only by a fast-forward, or by
keeping the run's own unpushed repair under `refs/katana/preserved/<branch>/`; otherwise it leaves the
checkout untouched. No review status changes, and nothing runs after the session ends.

### Reviewing and publishing across repos

One work item over several repos keeps one round history and gets one outcome. The local
`implement-issue` flow does this in `repos/publish.md`. Your runner can follow the same steps.

1. **Review the combined change.** On the verifier, call `review-change` with the round's `handoff`,
   `participants`, `workspace`, the integrated report as `verification`, `issue`, `prd`, `adrs` and
   `standards`. Each changed repo gets a Standards review with the shared decisions and its own
   conventions. One Spec, Correctness and Security review covers every diff, with each shared contract
   checked against its counterparts at the tested revisions. Each finding names its owning `Repo` and
   reviewed `Revision`.
2. **Count rounds per item.** `implement-issue`'s `scripts/rounds.mjs` pins every repo's head in
   each round (`begin <run> <n> <repo>=<sha>...`, then `complete` with the verified heads). The
   initial round and three fix cycles are shared by all repos, and a resumed run continues the
   active cycle. `route` makes one decision for the item and lists `owners` (failed checks and
   blocking findings by repo, as `checks` and `findings`) and `unattributed` failures (journeys,
   contracts, handoff rejections). At the cap, `blockers` lists outstanding IDs and reasons.
3. **Fix in the owning repo.** Run `address-findings` once per owning repo, each in its worktree from
   the reviewed revision. Rebuild a repo whose checks failed. Trace an unattributed failure to the
   repo whose change causes it. Recheck with a new handoff, the previous integrated report as
   `previous-evidence`, and the previous handoff as the review's `since`.
4. **Publish one PR set.** Pipe the route, the handoff, the targets' worktrees and bases, the home
   branch when the map changed, and the tracker's closing and non-closing link text (**PR link** with
   closing `yes` and `no`) to `scripts/pr-set.mjs plan`. It refuses unless the route is `open-pr`,
   so a remaining failure in any repo withholds every PR. Otherwise it prints one PR per changed repo,
   plus a home PR only when the map changed, all with the route's `draft`: ready for review, or every
   one a draft when required evidence has gaps. It refuses a worktree that is not at its verified
   head. A target on another code host takes its own link text as `references`. Each PR carries a `## Work item` section with its
   siblings, the tested revisions and the combined outcome, including each evidence gap. With
   several PRs, each uses the non-closing reference and no close footer. A single PR keeps the closing
   reference. Open each with `open-pr`, then plan again with the URLs: each PR now carries its `pr`
   and verified head as `expected-head`, so `open-pr` refreshes it behind its guard, keeping its review
   status, and it links its siblings.

To have your own integration post the PR, call `open-pr` with `describe-only: yes` and the
required `base`, `title`, `ledger`, `verification` and `output`. Pass `coverage`, and `draft=yes`
to request a draft. It writes the description
without pushing, contacting a code host or requiring `gh` or `glab`. An installed `visual-pr`
adds its block in file mode. If that fails, `open-pr` reports the block and leaves the plain
description at `output`. Calling `visual-pr` directly takes either an existing PR or an `output`
file, never both.

## Creating a verification pack

A repository gets its first pack from the `create-verification-map` flow, run by a person, since
approval is its gate. Inside a single repo or a monorepo, it covers that repository and the pack lives
there. Run from a factory repo, it writes one **product map** for the whole product, kept in the
factory repo's own `docs/verification` (or under its knowledge base): one runbook and feature index
across the child repos the product runs from, with a `## Repositories` table and every source path
and shared dependency qualified as `<repo>:<path>`. The child repos get no commit, no branch and no
katana block. Existing packs in child repos stay where they are; the flow does not migrate them.

The flow reads the code first and asks only for facts the code can't tell, such as which surfaces
are in scope or a credential source's name. It drafts the pack on a detached candidate worktree in
the run folder, so no checkout and no `Verification:` line changes while the draft is proved. From a
factory repo, it first resolves the workspace with `resolve-workspace` and pins each participating
child repo at the full revision of its fetched default branch, unchanged dependencies included. It
reads them at those revisions with `git show` and `git grep`, never through their checkouts. A child
repo that is not on disk stays out of the pins, and the cases that need it end as named gaps.

The proof is a handoff to `verify-behavior` run in the candidate: first a feature run with one
representative journey per surface, then again with every remaining indexed feature. Each call binds
`verification-map` to the candidate's pack, with its own `output` and `evidence` in the run folder,
and, for a product map, `participants` at the pinned revisions. `verify-behavior` starts each
participant from a detached worktree of its own at exactly that revision and removes it at teardown.
Its report names the map revision and every participating code revision. The flow accepts a proof
only when both reports stamp the sealed candidate SHA and pin every participant at its revision,
every indexed surface has a journey and every indexed feature a row, a journey has evidence, no case
failed and every gap names its obstacle. It allows three draft corrections after the first proof.

On approval it rechecks what the proof ran against: the original HEAD, branch and clean checkout of
the repo that records the pack, and for a product map each participant's default branch, fetched
again. It then commits the pack and the `Verification:` line on the current branch, for you to push
and open as a PR. A moved input, a rejection or an exhausted budget leaves the reports, evidence and
a draft patch in the run folder and records nothing.

Candidate proof is not PR evidence. Once the pack is merged, bind `verification-map` from the
`Verification:` line in each call above, and verify every PR at its own reviewed HEAD.
`setup-katana-skills` offers the flow as an optional pick but never runs it. `setup-factory-repo`
leaves each child repo's existing pack in that repo and never launches a child product.

## Persistence and re-entry

Treat a worker's run directory as disposable. Keep the branch, reviewed commit IDs, stage
results and any files required by the next stage in durable storage. Persist each repo's identity
and role in the item's `## Repository scope`, never workspace bindings: their paths belong to one
machine, so every worker resolves them again from its own checkouts. One arrangement is to
keep the card, PRD and approved design in the tracker, the decisions in one fenced issue
comment edited in place, the reproduction report in another comment, and the exact findings
ledger in one PR comment once the PR exists. Keep ledger versions and their commit IDs paired. Save the active or completed cycle number
with its attempt history before dispatch or re-entry.

After a pause, fetch the current issue, branch and decisions again. Restart the chain, reusing
a completed step only if its inputs and commit still match. A skill asking for a decision
must run again with the answer. `build-issue` can resume from its commits. Regenerate missing
area notes, model reports and verification evidence as needed. A stale verification stamp
blocks review, and a malformed ledger must be restored before proceeding.

## Scheduled verification map maintenance

`maintain-verification-map` audits a verification pack for drift that happened outside Katana:
changes merged without a pack update, renamed entry points, a runbook that no longer launches the
product, journeys no case covers. It ships no scheduler and no wrapper flow. Your CI job, cron entry
or factory stage owns the cadence, retries, escalation and publication. The same call works when a
person runs it directly.

1. **Prepare.** Check out the branch to audit in a fresh clean checkout, usually a maintenance branch
   cut from the default branch. Provide the pack's prerequisites and named credential sources in the
   environment, as the runbook lists them. A missing credential is a gap, and a gap blocks the run.
2. **Call.** Invoke the skill with the bindings you need. Omit `surfaces` for a whole-repository claim.
   Pass `surfaces` to split a slow surface into its own job. Keep the last line and the report.
3. **Route on the last line and `Outcome:`.**

**From a factory repo.** The product map lives in the factory repo, so the stage runs once, on a clean
checkout of the factory repo's branch the repair should land on. The audit pins each child repo the
map lists at its remote default branch, after a fetch, or at the revisions you pass as
`participants`. It reads their code at those revisions and drives the product through
`verify-behavior` at the same pins. No child checkout is read or changed, uncommitted work included.
The churn sweep covers each child since the map last changed. A repair is one pack-only commit on the
factory repo's branch: push it and open the PR there. A child that is not on disk is unpinned, its
cases are gaps, and the run ends `blocked: incomplete coverage`. Fix the environment and rerun.


| Result | Meaning | Caller action |
| --- | --- | --- |
| `done` with `Outcome: clean` | Every in-scope case held its expectation and nothing needed repair. | Record the coverage. There is no commit. |
| `done` with `Outcome: changed` | One pack-only commit (`Repair:`) is on the checked-out branch, proved live at that commit and, for a product map, at the pinned child revisions. | Push the branch and open a PR for review, or discard it. The skill never pushes. |
| `blocked: <reason>` | A suspected regression, a repair that escaped the pack or could not be proved, incomplete coverage, or an unsafe checkout. | Keep the report and its evidence paths. File a bug for a suspected regression, or fix the environment and rerun. There is no repair commit. |

A suspected regression is product behaviour that contradicts an expectation in the pack with no
tracked decision record authorizing the change. The skill keeps the expectation, so the next run
reports it again until the product or an approved decision settles it. Evidence and live-pass reports
sit under the run's `$TMPDIR`. Copy them to durable storage before the worker is discarded.

## Warp build and verification stages

Keep the stage definitions and routing in the factory repo. Start each worker with its own
checkout and transfer artifacts through caller-owned storage. When the item spans several repos,
each worker resolves its own workspace bindings (with `resolve-workspace`, or written by the stage
itself) from the checkouts it holds. Transfer the item's `## Repository scope`, never another
worker's bindings.

1. **Implementer.** Check out the issue branch and fetch the issue and decisions. Call
   `build-issue`, then `check-change` with the build report as `checks-report` (and, with an `E2E:`
   command, `criteria` and `evidence` for the changed eval scenarios). Finish with a clean commit,
   passing required checks and a completed mutation run if configured. Publish the commit and transfer the full HEAD and base SHAs and checks report.
   Across repos, do this once per target, in parallel where the targets are independent, then update
   the home's map and compose the build handoff, as in [Building across repos](#building-across-repos).
   Push every target branch, and the home branch when the map changed, so the verifier can fetch each
   handed-off revision.
2. **Verifier.** Check out the exact transferred SHA in fresh context. Reuse matching scripted
   results and use `check-change` without evidence to fill missing or stale results. Call
   `verify-behavior`, and `review-change` with its report; with a second worker, start
   `review-change` beside it with `evidence-pending: yes` and reconcile when the report lands. Return the
   stamped report, evidence, cross-repo coverage and ledger. On recheck, bind the previous SHA,
   addressed ledger and prior evidence artifacts explicitly. Across repos, start from the handoff
   instead: fetch each repo, resolve this worker's bindings, run `handoff.mjs resolve` and the
   integrated `verify-behavior` run (step 6 above). On a recheck, pass the previous integrated report as
   `previous-evidence`: results whose code, dependency or map revisions or cited artifacts no longer
   match are rerun, and only the rest carry forward. A repo whose commands changed is rejected by
   `resolve` first, so its checks run again before any result is reused.
3. **Caller.** Preserve the last result line from each skill. Persist the current cycle and
   artifacts and route as above. Ask for decisions only when needed and pass answers back
   via `decisions`. When ready, use `open-pr` in description-only mode and the code-host
   integration to open or refresh the PR, as a draft only on an evidence gap. Keep the ledger and its reviewed SHA together.

### Caller-owned storage across repos

Workers share nothing but what the caller stores. Per item, keep in durable storage (an artifact
store, a tracker comment or a run bucket the stage owns):

| Artifact | Written by | Read by |
| --- | --- | --- |
| `## Repository scope` of the issue | Spec stages | Every worker, to resolve its own bindings |
| `handoff-<n>.md` and each repo's `checks-<n>.md` | Implementer | Verifier, reviewer |
| `integrated-<n>.md` and its `evidence-<n>/` directory | Verifier | Caller, reviewer, the next recheck |
| Pushed target branches and the home branch, when the map changed | Implementer | Verifier, PR stage |
| `review-change-<n>.md`, `coverage-<n>.md` and the round pins (`round-<n>.start`, `round-<n>.complete`) | Reviewer, caller | Implementer, next review, PR stage |
| Each PR's URL | PR stage | The refresh that links the siblings |

Never store workspace bindings, worktree paths or pinned worktrees: each worker recomputes its
paths, checks its commands with `handoff.mjs resolve` and pins its own worktrees.

### What is proven, and where

The repository proves these stages offline with local fixtures, not with Warp. The specs above and
`test/verify-behavior/handoff.spec.js` run the handoff between two sets of clones at different paths
at the CLI boundary, and the mandatory evaluation scenarios drive the integrated run on fixture repos.
The review, round and PR-set steps are proven the same way: `test/review-change/ledger-across-repos.spec.js`,
`test/address-findings/address-across-repos.spec.js`, `test/implement-issue/rounds-across-repos.spec.js`
and `test/implement-issue/pr-set.spec.js`.
They show the contract holds; they do not show a Warp factory running it. A live prototype of katana
in a Warp factory's build and review stages is tracked separately. Until it reports, treat Warp
compatibility as designed for, not demonstrated.
