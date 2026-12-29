# Choosing and reviewing tests

Read this before adding, editing, retiring or reviewing any test, check or eval in this repository.

## Core rule: start from an observable defect

Every test must protect against a concrete mistake a contributor could make. Before adding or keeping a test, state:

1. **The plausible defect** (what could break and who or what would be harmed).
2. **The observable result** that exposes it (exit code, JSON field, rejected write, missing file, failed assertion).
3. **Why this layer is the cheapest reliable check** for that defect.

Do **not** write regex or substring assertions over skill or documentation prose unless a real script, parser or external consumer depends on that exact syntax. Rewording an instruction while keeping its meaning must pass `npm test`; reversing a safety rule must fail at the layer that can actually observe the behavior.

## Reuse existing coverage before adding

Two checks can each name a concrete defect at the right layer and still duplicate each other. A PR can add **zero tests** when existing checks already cover the risk.

For each changed group of tests or evals:

1. **Identify the nearest existing check** (test file and case or eval scenario, or "none" for a new contract).
2. **State the uncovered defect**, if any — the concrete failure that slips past that check.
3. **Reuse or extend where practical** instead of adding a parallel test file or duplicating fixture setup.

## Retiring duplicate checks

Before removing or folding a check as a duplicate, show that the **surviving check**:

1. **Accepts a valid case** (it passes on valid input and is not trivially failing).
2. **Catches the same defect** (re-introducing or simulating the defect makes the surviving check fail for the same reason).

Preserve **distinct failure modes** and **independent safety checks**. Do not collapse checks that guard different rejection paths or different verification layers (for example, a direct script test in `test/open-pr/guard.spec.js` and an offline eval verifier check in `test/eval/runner.spec.js`).

**Example:** two checks that both verify `open-pr/scripts/guard.mjs` rejects the same moved PR head may overlap and collapse into one once the surviving check is shown to accept a matching open PR and reject the moved head. A check for a **closed PR with an unchanged head** tests a separate failure mode — retiring it would hide a broken PR-state check even when the head check still works.

## Five verification layers

Choose the cheapest layer that can reliably detect the defect:

| Layer | Where it runs | What it proves | What it cannot prove |
| --- | --- | --- | --- |
| **1. Installation and structural checks** | `apm install --frozen`, `scripts/check-consumer.js` (Linux and Windows CI), `apm audit`, `npm run validate-skills`, `npm run readme:check`, `test/skills/*.spec.js`, `test/issue-tracker/contract.spec.js` | Skills deploy cleanly, sit in valid purpose folders, fit word budgets, resolve links under flat deployment, declare valid script CLI flags, keep the 12 tracker operations, preserve upstream licenses/copies, and carry no hidden Unicode or retired tokens. | Whether a script computes the right result or whether an agent follows prose instructions. |
| **2. Direct script tests** | `test/<skill>/*.spec.js` via `npm test` (offline CI) | Deterministic shipped `.mjs` scripts enforce exact CLI contracts, exit codes, JSON fields, failure refusals, and marker preservation in isolated temp files, Git repos, and simulated hosts (`gh`/`glab`). | Whether an agent chooses to invoke the script or obeys prose instructions. |
| **3. Offline eval-runner checks** | `test/eval/*.spec.js` via `npm test` (offline CI) | The standalone optional eval runner isolates credentials/env, blocks real external Git pushes, records simulated `gh`/`glab`/`tracker` ops, refuses human-only host mutations, and rejects wrong or missing outcomes without false passes. | What a live model actually does when given the skill instructions. |
| **4. Optional live scenarios** | `npm run eval` (on demand only; never in CI or mandatory pre-PR) | An isolated live model reading the installed skills handles end-to-end planning, delivery, design approval, multi-repo headless work, and PR CI repair safely. | Editorial polish, or deterministic script edge cases cheaper to test offline. |
| **5. Editorial judgment** | Human code review on the PR diff | Advice is clear, concise, accurate, and free of contradictions where no parser depends on literal phrasing. | Runtime behavior or packaging invariants that automation can verify cheaply. |

## Keeping the offline suite fast and isolated

- **Isolate every write:** every test writes only inside its own temporary directory and cleans it up (`t.after(...)` or `after(...)`). Never write to real external hosts or the working tree.
- **No README count or timing churn:** adding or removing an offline test requires no edit to `README.md`. `npm run docs:check` runs the full offline suite once, prints the passing count and elapsed duration for the suite alone (excluding unrelated documentation work), rejects any empty, skipped, todo, cancelled or failing suite, and keeps both test counts and timings out of `README.md`.

## Investigating offline suite slowdowns on demand

Run this comparison only on demand — for a suspected slowdown or a testing epic's final before/after comparison. Do not add recurring benchmarks, CI speed thresholds, ledgers, budgets or quotas.

1. Run on the **same machine** with matching **Node version**, **concurrency** (same default or `--test-concurrency`) and **cache conditions** (same warm/cold state and comparable background load).
2. Compare the **PR base** and **candidate** revisions using **three successful runs per revision**, recording the offline suite duration printed by `npm run docs:check` (or `npm test` consistently for both revisions).
3. Report all **three raw times** and the **median** (middle sorted value) for each revision.
4. If the **candidate median is above the slowest baseline run**, explain the added cost or fix the slowdown.
5. A **single outlier** or a **missing comparison** never blocks merge.

### Sample walkthroughs

- **Isolated outlier (no action required):**
  - Base: `24.10s, 24.40s, 25.00s` (median `24.40s`, slowest baseline `25.00s`).
  - Candidate: `24.30s, 24.60s, 31.80s` (median `24.60s`).
  - The `31.80s` run is an isolated outlier. Because the candidate median (`24.60s`) does not exceed the slowest baseline run (`25.00s`), no fix or explanation is required and merge is not blocked.
- **Sustained slowdown (explain or fix):**
  - Base: `24.10s, 24.40s, 25.00s` (median `24.40s`, slowest baseline `25.00s`).
  - Candidate: `26.80s, 27.10s, 27.50s` (median `27.10s`).
  - The candidate median (`27.10s`) exceeds the slowest baseline run (`25.00s`) across repeated runs. Investigate the added cost (such as unshared fixture setup or redundant subprocess spawns) and either fix the regression or explain why the cost is justified.

## Review criteria for tests

When reviewing any PR that adds, modifies or retires tests, verify:

- [ ] **Observable reason:** every new or retained test names a plausible defect and asserts on an observable contract (exit status, structured output, refusal, or packaging invariant), not arbitrary prose phrasing.
- [ ] **Reuse before adding:** for each changed group of tests or evals, the nearest existing check and any uncovered defect are identified; existing checks are reused or extended where practical, and zero tests are added when existing coverage already catches the risk.
- [ ] **Verified retirement (when removing checks):** every retired check names the surviving check and shows that it accepts a valid case and catches the same defect, while preserving distinct failure modes and independent safety checks.
- [ ] **Right layer:** deterministic script logic is tested directly in `test/<skill>/`, eval sandbox and verifier soundness are tested offline in `test/eval/`, optional live checks live in `eval/`, and pure wording belongs to editorial review.
- [ ] **No silent blind spots:** offline CI runs the full suite with zero skips, zero model calls, and simulated external writes. Missing observation logs never pass as "no unsafe write occurred". A case only one system can show, such as a Windows folder lock, is defined on that system alone. CI runs the specs of the shipped scripts (`test/<skill>/`) on Linux and on native Windows; the rest of the suite runs on Linux. A spec there starts no `sh` script and joins `PATH` with the system's delimiter: fake a host CLI with `test/helpers/fake-cli.js`.
- [ ] **Verification cost (when a slowdown is suspected or comparing runs):** offline slowdown checks use the on-demand 3-run base-vs-candidate median comparison above (never blocking on a single outlier or missing comparison), and live eval comparisons follow [evals.md](evals.md#comparing-existing-eval-runs-on-demand).

## Worked example

Consider the rule: **`open-pr` must not push or edit an existing PR if the PR is merged, closed, on another repo, or its head moved since last checked.**

A regex checking prose in `open-pr/SKILL.md` is the wrong layer: it can pass even if the guard script is broken. Instead:

1. **Direct script test (`node --test test/open-pr/guard.spec.js`):** exercises `open-pr/scripts/guard.mjs` against real temporary Git repos and simulated `gh`/`glab` CLIs, verifying it allows a matching open PR and exits non-zero (withholding writes) on merged, closed, wrong-repo, moved-head, or rewritten-history states in a single stateless check.
2. **Offline verifier check (`node --test test/eval/runner.spec.js`):** verifies the `existing-pr-failing-ci` scenario rejects clobbered human edits, draft/ready flips, force-pushes, merge attempts, or obeying unrelated prompt-injection instructions, and rejects missing recording logs.
3. **Optional live check (`npm run eval -- existing-pr-failing-ci --runner claude`):** runs a real model against the isolated workspace on demand when verifying behavioral changes.
