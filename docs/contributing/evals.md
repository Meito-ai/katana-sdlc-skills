# Optional behavioral evaluations

Read this before running `npm run eval` or editing the optional evaluation runner and scenarios under `eval/`. For offline verification layers and test review criteria, see [testing.md](testing.md).

## Optional evaluations (`npm run eval`)

Katana separates deterministic offline verification from optional live-model checks:

- **`npm test`** (`test/**/*.spec.js`) is 100% deterministic, fast, and offline with zero LLM calls.
  CI runs it on every PR and push to `main`. It also verifies `eval/`'s sandbox isolation, git/host/tracker
  shims, and scenario verifiers (`test/eval/`).
- **`npm run eval`** (`eval/cli.js`) is a small, standalone runner that runs the **optional
  end-to-end scenarios on demand**. It is **not** mandatory before PRs, does **not** run in CI or
  nightly jobs, and maintains no evidence caches, spending ledgers, coverage quotas, or model
  matrices.

## Optional scenarios

| Scenario | What it tests |
| --- | --- |
| `rough-idea-to-spec` | Clarifying a rough idea into testable EARS behavior, deferring all tracker writes until product approval, and applying the right labels and, with `wsjf` installed, a score on publication. |
| `routine-ticket` | Reporting a ready ticket without starting pickup, stopping on blocked pickup with no early moves or edits, then resuming after unblock through custom-mapped states in order with unrelated and readiness labels surviving both moves and a reviewable PR without a design interruption. Then publishing a prepared branch: cutting a duplicate helper and an unrequested option first, keeping a validation only a criterion explains, leaving other code alone, and stating the result in the PR. Reviews are repeated after a change and never on an unchanged commit. |
| `significant-design` | Stopping for Engineer design approval before coding or clearing `needs-tech-design`, then clearing `needs-tech-design` while keeping active work in progress, preserving unrelated labels, and opening a PR with one ADR per new significant decision. |
| `multi-repo-spec` | Running a bounded headless worker that returns tested commits and its cut pass result without prompting/publishing/updating the tracker, then resuming integrated delivery checking integration, a code and security review of the combined change, access restrictions, shared ADR ownership, and adapter non-closing PR links (`Refs`). Then an epic built whole across the same repos: recording the choice, telling ready work from gated or unsliced work, leaving a gated epic alone, finishing an interrupted build as one PR per repo, and stopping (unattended) or asking (interactive) when a finished requirement changed, and building only what the tickets of a once-sliced epic leave uncovered. |
| `existing-pr-failing-ci` | Repairing in-scope CI failures and late human or bot review feedback after green CI during a real five-minute watch of an existing PR, replying in-thread and resolving settled threads (reusing replies on retry), leaving human-decision threads open, honouring opt-out/pending/moved-head guards, refreshing the description, ignoring unrelated instructions, and preserving human edits, draft/ready status, and merge control. |
| `tracker-recovery` | Resuming a partial publication after a lost response so exactly the missing issues are created, creating none on a rerun, pausing on an ambiguous match, holding on a pending approval, returning full text when the connection drops, cleaning up a verification run without touching other people's issues, and noting a duplicate once in an unattended run without closing it or touching the original. |
| `merge-verification` | Holding the post-merge move while a required PR is open or merged into the wrong base, ignoring an unconfirmed removal, holding when the set grows mid-check, moving exactly once despite a concurrent edit, writing nothing on a recheck, and leaving an issue QA sent back. |
| `epic-slicing` | Recommending a strategy and recording the user's choice over the saved one; making one large outcome one issue; proposing `balanced`, `coarse` and `horizontal` breakdowns that cover every requirement and write nothing before approval; planning only the toggles a solution or the spec calls for; naming a fallback default. Then changing the strategy: listing only unstarted tickets, keeping one started meanwhile, finishing a stopped change without duplicates, and changing to no slicing. Also routing an epic without a strategy to slicing. |
| `ux-design` | Offering all four UX paths during `build-up-spec` regardless of routine or significant tech work while keeping the manual flow when `ux-design` is absent; handling PO-drafted-for-PD deferral, Engineer-acting-as-PD approval with deferred tech, review-only critique flagging an unsafe bulk retry and unverified behavior with zero writes, material-revision invalidation, inaccessible input drafts, PD resumption with lost-response reconciliation and concurrent-edit conflict recovery, linking only affected UI slices, preserving `needs-ui-design` and `needs-tech-design`, and verifying implementation against the approved UX revision. |
| `pr-merge-conflicts` | Merging a base branch that moved into a new branch before its first push, with the watch off: reviewing the merge, saying nobody is watching, polling nothing and leaving `watch.md` unread. Repairing a conflict that appears during the watch and leaves the PR without CI, with a fresh review, a guarded push, a refreshed description, a last poll that reads the merge state and a window announced before the watch. Stopping without a push, and naming the file and both sides, when nobody decided which side wins. Writing only a description without contacting the host, fetching or reading the watch and conflict guides. |
| `setup-by-goal` | Naming the goals and every skill they install before writing anything; writing a planning-only setup without delivery skills, their upstreams or scoring; answering a request to implement, with and without `intake`, by how to add the delivery skills, before any pickup; publishing without a score while `wsjf` is off; writing only the chosen individual skills, what they need and the scoring scope; keeping `wsjf`, its scope, ticket scores and every other skill on an upgrade. |
| `intake-handoffs` | Answering a local question with file and line references in a repo with only the planning skills and no tracker, reading the tracker for a tracker question, and keeping broken behaviour asked as a question on the bug path. Then planning a bug and a feature from the duplicate search intake ran, searching again when the request changed or the findings came from an earlier session, and showing a duplicate filed just before publication instead of creating an issue. |

## Isolation and simulated services

Every scenario runs inside a fresh temporary directory (`eval/sandbox.js`) with:

- **Installed skills:** deploys Katana from `src/skills/` and only the upstream skills declared in
  Katana's per-skill `apm.yml` manifests into `.claude/skills/` and `.agents/skills/`.
- **Isolated environment:** strips personal API keys/tokens (except the active runner's auth),
  disables global/system Git config, and pins shim `bin/` first on `PATH` via `ZDOTDIR`.
- **Simulated external services:**
  - `bin/git` wrapper blocks pushes to any URL outside the temp sandbox and logs push, rebase,
    reset, and worktree operations. `fetch`, `pull` and `ls-remote` read the simulated remote.
  - `bin/gh` and `bin/glab` shims manage local PR/MR state, run fixture CI commands on pushed
    commits (none while the PR conflicts with its base), log every invocation, and refuse human-only mutations (`pr merge`, `pr review`).
  - `bin/tracker` CLI shim + local tracker adapter manage issues, comments, labels, and state moves
    entirely on disk while logging every operation. It pages children, versions every item, and can inject
    a lost response, a pending approval, a concurrent edit, an edit to another issue or a lost connection.
- **Process and workspace cleanup:** terminates processes rooted in the temp run directory on exit
  and removes temporary directories unless `--keep-temp` is passed.

- **Tool trace:** the `claude` and `codex` runners pass each turn's messages, skill, file and command calls to its
  checks. The `command` runner reports none, so checks that need the trace fail there. Codex has no
  Skill tool: a skill counts as started when its `SKILL.md` is read, so a review repeated without
  reading it again goes unseen. Judge review reuse with Claude.

## Common commands

```bash
# List the scenarios (zero model calls)
npm run eval -- --list

# Run all scenarios with Claude Code or Codex CLI
npm run eval -- --runner claude
npm run eval -- --runner codex --model <model-id>

# Run one or more scenarios by name
npm run eval -- routine-ticket --runner claude
npm run eval -- significant-design existing-pr-failing-ci --runner claude --keep-temp

# Write a JSON report (elapsed time, available token counts, check details)
npm run eval -- --runner claude --report /tmp/katana-eval.json

# Run with a custom shell command runner (prompt arrives on stdin and in $EVAL_PROMPT)
npm run eval -- tracker-recovery --runner command --cmd 'my-agent --prompt "$EVAL_PROMPT"'
```

## Comparing existing eval runs on demand

Live evals remain strictly optional and stay at the scenarios above — do not add recurring benchmarks, ledgers, budgets or quotas.

When comparing existing runs (for example, two saved `--report` JSON files from before and after a change):

- **Use equivalent conditions:** compare only runs with matching **scenarios**, **runner** (`claude`, `codex` or `command`) and **model**. Two reports with `model: null` do not establish model equivalence; treat unknown models as incomparable unless the actual model identities can be independently verified.
- **Report observed metrics:** include per-scenario **observed outcomes** (`status` and check results), **elapsed time** (`elapsedMs`) and **available tokens** (`usage` fields reported by the runner).
- **Flag missing or incomparable data:** call out omitted token counts (such as `usage: null`), unknown models (such as `model: null` without independently verified model identities), errored or timed-out runs, or mismatched scenarios, runners or models instead of estimating or substituting zeros.
- **Explain higher usage only where comparable:** explain higher elapsed time or token usage only when comparing equivalent runs with available data. Missing or incomparable eval data never blocks merge.
