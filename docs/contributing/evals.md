# Behavioral evals

Read this before running `npm run eval`, adding or changing an eval scenario under `eval/`, or writing a PR's eval evidence. For choosing between structural checks, direct script tests, offline grader tests, live evals and editorial review, see [testing.md](testing.md).

## Behavioral evals (`npm run eval`)

Testing splits into two seams:

- **`npm test`** (`test/**/*.spec.js`) is 100% deterministic, fast, and offline with zero LLM calls. It
  runs in CI and verifies repo validators, shipped CLI scripts, structural skill contracts, and the eval
  harness's selector, fingerprinting cache, budget policy, isolation, and negative grader tests
  (`test/eval/*.spec.js`).
- **`npm run eval`** (`eval/cli.js`) is an opt-in behavioral eval harness kept strictly outside
  `npm test` and CI (no nightly model runs). It covers **every published atomic skill** plus the
  **end-to-end workflow journeys** (mandatory suite; the README's evaluation inventory has the counts) and separate targeted diagnostics (`--suite
  diagnostic`) inside isolated temporary workspaces with deterministic graders and simulated external
  writes (`gh`/`glab` shims and local bare Git remotes).

### Models, risk trials, budgets, and isolation

- **Local subscriptions first, pinned models only:** default policy runs Claude Code pinned to
  `claude-sonnet-5-5` (primary) and Codex CLI pinned to `gpt-6.1-terra` (critical/compatibility),
  recording resolved CLI and model versions. Flagship models and automatic upgrade aliases (`latest`,
  `auto`, `opus`, bare `sonnet`) are rejected.
- **Risk-based trial counts:** Standard = Sonnet × 1; High = Sonnet × 3; Critical = Sonnet × 3 and Terra
  × 1. `--comprehensive` meets these counts with at least 1 trial on both models for every mandatory
  case. Diagnostics (`--suite diagnostic`) allow up to 5 fresh attempts per variant.
- **Budgets (API-equivalent estimates, tracked separately from direct API charges):**
  - Routine PR: $0.25 target / $1.00 ceiling
  - Significant change: $1.00 target / $2.50 ceiling
  - Calibration pilot (`--pilot`): $2.50 target / $5.00 ceiling
  - Comprehensive evaluation (`--comprehensive`): $8.00 target / $15.00 ceiling
  - Monthly total (shared UTC ledger): $15.00 target / $25.00 ceiling
  - Pre-run (`--plan` / `--dry-run`) and live ceiling checks stop with `incomplete` and list all
    outstanding cases rather than silently dropping trials. Unknown costs stay `null` (never `$0`) and
    flag the budget as unverifiable.
- **Isolation:** every trial runs in a fresh session and fresh temp Git repo with isolated `HOME` (or
  Claude `--safe-mode --setting-sources project --strict-mcp-config`), `TMPDIR`, `XDG_*`,
  `GIT_CONFIG_GLOBAL=/dev/null`, stripped personal env vars, hidden graders, and simulated external
  writes. A trial's zsh reads its own startup files (`ZDOTDIR`), never the personal `~/.zprofile` or
  `~/.zshrc`, so a login shell keeps the simulated `gh` and `glab` ahead of any real, signed-out
  ones. A scenario declares any environment its fixture needs (`env`, such as the fixture service's
  `ORDERS_API_TOKEN`) and a longer `timeoutMs` when it fans out many sub-agents; a larger
  `--timeout` still wins. Workspace cleanup stops any process still running inside the trial's
  directory, and the fixture service stops itself once its data directory is gone or after ten idle
  minutes, so no trial meets another's leftover service.
- **Optional environment variables / CLI flags:**
  - `--plan` / `--dry-run`: model-free execution plan (selection reasons, reused evidence, fresh trials
    by model, estimated cost, remaining budgets).
  - `--changed-since <ref>`: dependency-aware selection of the **build tier**: scenarios the branch
    adds or edits, scenarios whose own skill changed, scenarios declaring an upstream package whose
    lockfile entry changed, and the smoke suite for a harness change. A scenario is added when its id
    is missing from the base's scenario registry and edited when its fingerprint (its data and function
    source) differs from the base's. A fingerprint cannot see a value a scenario closes over, such as a
    module constant or a factory argument, so a changed scenario file (`eval/scenarios.js` or
    `eval/scenarios/*.js`) none of whose scenarios, in any suite, was added or edited runs every
    scenario of the selected suite it defines, and the smoke suite when it defines none in that suite
    (such as when all of its scenarios were deleted). A changed scenario file also runs every scenario of the scenario files that
    import it, directly or through another scenario file: a static `import … from` (or
    `export … from`) of anything but its scenario lists, the exported arrays holding only scenarios.
    A module under `eval/scenarios/` defines the scenarios in the arrays it exports;
    `eval/scenarios.js` defines the rest. A change to `eval/assertions.js` or
    `eval/interview-grader.js` defers the scenarios declaring it
    to the regression tier and runs the smoke suite when no scenario declares it or the branch adds or
    edits no scenario at all. It skips version-only `package.json`/`apm.yml` bumps, docs, generated assets and
    lockfile changes that only touch this repo's own deployed-file hashes. `--plan` gives each
    scenario's reasons and lists the deferred **regression tier** (shared dependencies, fixtures,
    secondary journey skills, the full set on an execution-semantics edit).
  - `--regressions`: with `--changed-since`, also run the regression tier. It runs at epic end or on
    request, never on every PR; the offline suite (`npm test`) always runs in full.
  - `--runner <policy|codex|claude|command>` / `EVAL_RUNNER`, `--model <pinned>` / `EVAL_MODEL`,
    `--cmd <shell>` / `EVAL_CMD`, `--concurrency <1..8>`, `--timeout <ms>` / `EVAL_TIMEOUT_MS`,
    `--fresh`, `--cache-dir`, `--budget-ledger`, `--report <path>`, `--keep-temp`.

### Preview, reconcile and resume

Run both previews before choosing an edit. Substitute your ticket and the reviewed base for
the change. MEI-339 keeps the same original epic base through stabilization.

```bash
npm run eval -- --changed-since origin/main --ticket MEI-347 --plan
npm run eval -- --changed-since 81bd7c9d080e98c890b5b322d065cf95e70c8870 --regressions --ticket MEI-347 --plan
```

The second plan includes overlapping build work. Never add the two prices. Check each run and the
whole month, including the remaining verification and possible retries. A forecast is an estimate.
One call can cost more than expected. The runner checks again before starting more work. Leave
unaffordable work open, even when the immediate plan fits. Do not split a run to reset a ceiling.
See the [December comparison and outstanding cases](../research/mei-347-evidence.md).

- The ordinary limits above apply by default. A one-time MEI-339 authorization replaces the
  earlier December $35/$75 limits for the remaining stabilization work. Only `--ticket MEI-347`,
  `MEI-342`, `MEI-330` or `MEI-348` can use it, from **19 December 2026 at 12:55 UTC** until
  **1 January 2027 at 00:00 UTC**. The subscription-only allowance is **$100 shared across all
  remaining work, $50 maximum per run**. No direct API charges. The shared December ledger
  contains one fixed zero-cost `MEI-339-stabilization` marker. Preserve it and all earlier records.
  Earlier consumption remains uncertain. The allowance counts all spending since this marker,
  including other worktrees, failures and retries. Missing markers, unresolved pending charges,
  conflicting records and unknown new costs block spending. Never create another starting point.
  Outside this exception the entire UTC month still counts.
- Every linked worktree defaults to `eval/monthly-spend.json` and `eval/evidence/` under
  `git rev-parse --git-common-dir`. Across clones set the same absolute `EVAL_BUDGET_LEDGER`
  (or `--budget-ledger`) and `EVAL_CACHE_DIR` (or `--cache-dir`) outside disposable checkouts.
  Check the path in the preview. Use private, trusted local storage. Records contain model replies and
  operation traces. A content digest detects accidental changes. Anyone able to replace both data and
  digest can forge a result. Never import evidence from a PR or a model workspace.
- A missing file or UTC month blocks spending. Compare **original** ledgers against retained run
  reports, including failed and interrupted attempts. Match run identities, timestamps, revisions
  and billing breakdowns. Never add overlapping PR totals. Preserve originals. To compare and then
  import reviewed files, use the existing policy module from the repo root.

```bash
# Set EVAL_BUDGET_LEDGER to the shared destination first.
node --input-type=module - /absolute/first.json /absolute/second.json <<'JS'
import { readMonthlyLedger, reconcileMonthlyLedger } from './eval/policy.js';
const sources = process.argv.slice(2);
const history = readMonthlyLedger(sources);
console.log(history);
// After matching the entries to retained reports, run again with this line enabled.
// reconcileMonthlyLedger(process.env.EVAL_BUDGET_LEDGER, sources);
JS
```

  Import counts identical month and run IDs once, includes existing destination entries, and rejects
  conflicting amounts or mismatched totals. Unknown charges still block spending. Only for a confirmed
  unused month, initialize it by explicitly passing an empty source array to `reconcileMonthlyLedger`.
  A fresh checkout alone never establishes that fact.

- Remove `--plan` only after reconciliation and approval within budget. Use `--report` with a new path
  to keep each run. One invocation holds the ledger lock. The configured workers still run within it.
  Each attempt records a pending charge before calling the provider, then settles it before saving a
  pass. Each saved attempt points to its ledger charge. A missing or conflicting current-month
  charge blocks the balance even under `--fresh`. A failed trial immediately revokes an older pass.
  A crash can leave a pending charge. Verify that no invocation is active before removing an
  abandoned empty `.lock` directory. Reconcile the specific attempt from provider records or leave
  its cost unknown. Never delete the ledger to recover.
- Recheck with the printed command on the same reviewed revision and base. Inspect `--json` for
  `previousAttempts`, gaps, input errors, deferred entries and matching evidence. A partial trial set
  needs the full set again. The printed command pins the merge base and shared paths. A UTC month
  change stops new calls until the next month is reconciled. A confirmed free refusal costs zero.
  If quota or provider usage is unknown, reconcile before another call. Reuse saves future work only. It never refunds past attempts.
- A coverage gap means the change has no dependent check. A regression entry has a check that will
  run later. Selection indicates a dependency, never proof of the specific decision. Only a complete
  graded result can count. For example, editing `implement-issue/SKILL.md` affects the build-to-PR
  journey even though its first step uses `build-issue`. Editing an unrelated README preserves the
  same matching proof.

### Recover a settled subscription timeout

When a provider record identifies the exact missing call, use `resolveTimeoutSpend` from
`eval/policy.js` against the shared ledger. Match the original charge ID and timestamp, including
the UTC month. Supply only the **additional** amount for the timed-out call, in USD to at most
five decimal places. Supply zero only for a verified free call. The person reconciling the charge
checks the provider evidence and records its reference. An estimate or a missing receipt cannot
resolve the charge.

```js
// Illustrative values for a synthetic ledger only.
import { resolveTimeoutSpend } from './eval/policy.js';
resolveTimeoutSpend('/path/to/synthetic-ledger.json', {
  runId: 'fixture/3/2/1', timestamp: '2026-12-20T01:02:03.000Z',
  additionalSubscriptionUsd: 0.07, evidence: 'provider statement row 18',
});
```

The operation holds the writer lock and updates one settled charge once. The nested attempt
retains its original costs, failure and provenance. The entry records the correction separately
and includes it in the totals. For example, $0.24 already known plus $0.07 verified becomes
$0.31. Ordinary imports and writes still reject conflicting copies. Replan against the corrected
ledger. The timeout stays unverified as a behavioral result and any other unknown still blocks spending.

### Declaring inputs

Keep the primary skill in `skill`, additional deployed skills in `skills`, and the exact number of
journey calls in `stepCount`. Workspace setup checks actual steps against those declarations. Declare
fixtures, private grading files and non-imported inputs in `fixtures` and `dependencies`. List relevant
APM repositories in `upstreamDependencies`. Pin changes expire proof even when a fixture uses a local
stub. The harness follows static relative imports with a `from` clause transitively and conservatively
includes helper bindings used by the same module. For example, an imported WSJF script change
can defer unrelated-looking core scenarios because their definitions share a module. Declare dynamic imports and runtime file reads
explicitly. Scenario-list imports are for registration. Only skill directories and fixture setup
outputs enter the workspace. The grader runs outside it.

### Pre-PR verification gate and PR evidence

1. Before opening a PR, preview the plan with `npm run eval -- --changed-since origin/main --plan` and
   run `npm run eval -- --changed-since origin/main`: `implement-issue` runs it in the implementer's
   own verification, before the first review. When nothing in the build tier changed,
   `--changed-since` exits `0` with zero model calls and names any deferred regression scenarios. At
   epic end, run `npm run eval -- --changed-since <epic base> --regressions`.
2. Exact SHA-256 content-fingerprint matches (covering all dependencies, harness files, isolation, risk
   policy, model, CLI version, and runner config) may reuse complete passing evidence with provenance
   (original commit, timestamp, trials). Unknown or changed inputs force fresh evaluation. Ordinary
   version-only releases inherit valid PR evidence.
3. Contract violations block without retry. Timeouts/provider errors retry at most once within budget,
   preserving every attempt and reporting `inconclusive` separately from `pass`/`fail`. Subscription
   usage/quota limits on a model short-circuit remaining trials for that model, record the skipped cases
   without caching them, and are **non-blocking** (available models continue and exit code stays `0` when
   no real failures or budget stops occurred; rerun when quota resets). Inconsistent outcomes must be
   investigated before merging; a passing retry never erases a failure.
4. Record the evaluation summary in the PR's `## Evidence` section via `visual-pr`: revisions, models
   and resolved CLI versions, scenario and trial counts (fresh vs. reused), retries, estimated
   consumption, any findings/fixes/reruns, and any quota-limited or outstanding cases.

### Grading generated text

A grader that reads prose keeps structure, behaviour and judgment apart. Code checks structure
directly. A named claim needs evidence that shows the behaviour. Whatever the evidence cannot settle
fails with a message that quotes the text and says what a reviewer should check. A heading or a
placeholder alone proves nothing. The draft-spec recovery graders work this way, and
[`test/eval/recovery-evidence.md`](../../test/eval/recovery-evidence.md) walks through one worked
example you can reuse for a new scenario.

### Common commands

```bash
# List scenarios or inspect the model-free execution plan (zero model calls)
npm run eval -- --list
npm run eval -- --changed-since origin/main --plan

# Run dependency-selected pre-PR evals (exits 0 with zero model calls on version/docs-only changes)
npm run eval -- --changed-since origin/main

# Run the 5-category calibration pilot on both models ($5 ceiling)
npm run eval -- --pilot --report /tmp/eval-pilot.json

# Run a fresh comprehensive audit across every atomic skill and journey ($15 ceiling)
npm run eval -- --comprehensive --concurrency 4 --report /tmp/eval-comprehensive.json

# Run a single scenario (keeping temp dirs for debugging)
npm run eval -- --scenario escaped-placeholder-blocked --keep-temp
```
