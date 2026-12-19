# Choosing and reviewing tests

Read this before adding, editing, retiring or reviewing any test, check or eval in this repository.

## Core rule: start from an observable defect

Every test must protect against a concrete mistake a contributor could make. Before adding or keeping a test, state:

1. **The plausible defect** (what could break and who or what would be harmed).
2. **The observable result** that exposes it (exit code, JSON field, rejected write, missing file, failed grader).
3. **Why this layer is the cheapest reliable check** for that defect.

Do **not** write regex or substring assertions over skill or documentation prose unless a real script, parser or external consumer depends on that exact syntax. Rewording an instruction while keeping its meaning must pass `npm test`; reversing a safety rule must fail at the layer that can actually observe the behavior.

## Five verification layers

Choose the cheapest layer that can reliably detect the defect:

| Layer | Where it runs | What it proves | What it cannot prove |
| --- | --- | --- | --- |
| **1. Installation and structural checks** | `apm install --frozen`, `apm audit`, `npm run validate-skills`, `npm run readme:check`, `test/skills/atomic-contract.spec.js`, `test/skills/wiring.spec.js`, `test/issue-tracker/contract.spec.js` | Skills deploy cleanly, fit word budgets, resolve links under flat deployment, declare valid script CLI flags, keep exact machine-readable schemas (`## Inputs`/`## Outputs`/`## Results`, 12 tracker operations) and carry no hidden Unicode or retired tokens. | Whether a script computes the right result or whether an agent follows the prose. |
| **2. Direct script tests** | `test/<skill>/*.spec.js` via `npm test` (offline CI) | Deterministic shipped `.mjs`/`.sh` commands enforce exact CLI contracts, exit codes, JSON fields, state transitions, failure paths and recovery in isolated temp files, Git repos and simulated hosts (`gh`/`glab`). | Whether an agent chooses to invoke the script or obeys prose instructions. |
| **3. Offline checks of the grader** | `test/eval/*.spec.js`, `test/repair-pr/observer.spec.js` via `npm test` (offline CI) | The exact grader or action checker used by live evals accepts known-good outputs, rejects plausible wrong outputs (including refused write attempts), and rejects missing or unavailable recordings. | What a live model actually does when given the skill instructions. |
| **4. Live agent behavior** | `npm run eval -- --changed-since <ref>` (opt-in, pre-PR and epic end; never in CI) | An isolated live model reading the real skill makes the right decision (writes, approvals, stop gates, recovery) under recorded tool, script and simulated-host actions. | Editorial polish, or deterministic script edge cases cheaper to test directly offline. |
| **5. Editorial judgment** | Human code review on the PR diff | Advice is clear, complete, accurate and free of contradictions where no parser depends on literal phrasing. | Runtime behavior or packaging invariants that automation can verify cheaply. |

## Keeping the offline suite fast and isolated

- **Isolate every write:** every test writes only inside its own temporary directory or isolated copy and cleans it up (`t.after(...)` or `after(...)`). Never write to real external hosts or the working tree.
- **Share immutable setup, not mutable state:** when many tests need the same seed Git repository, build one immutable template once and `cpSync` it into each test's isolated directory instead of spawning `git init`/`commit`/`push`/`clone` repeatedly.
- **Skip process sweeps when no process was started:** synchronous offline grader tests that only call `prepareScenarioWorkspace` and `scenario.verify` without launching a background service should remove `ws.runDir` directly with `rmSync(ws.runDir, { recursive: true, force: true })` (process sweeping itself is tested in `test/eval/workspace.spec.js`).
- **No README count churn:** adding or removing an offline test requires no edit to `README.md`. `npm run docs:check` runs the full offline suite, prints the actual passing count, rejects any empty, skipped, todo, cancelled or failing suite, and checks only the published skill and evaluation inventory.
- **Preview eval impact before editing `eval/`:** run `npm run eval -- --changed-since origin/main --plan` (and `--regressions --plan` for epic-end impact) before modifying shared harness or execution-semantics files (`eval/runner.js`, `eval/workspace.js`), which invalidate cached live evidence across the catalog.

## Review criteria for tests

When reviewing any PR that adds, modifies or retires tests, verify:

- [ ] **Observable reason:** every new or retained test names a plausible defect and asserts on an observable contract (exit status, structured output, state transition, refusal, or schema), not arbitrary prose phrasing.
- [ ] **Right layer:** deterministic script logic is tested directly in `test/<skill>/`, grader soundness is tested offline with good/bad/missing-evidence controls, live agent decisions live in `eval/`, and pure wording belongs to editorial review.
- [ ] **Safe retirement:** when retiring redundant or wording-only checks, the PR names the surviving check (or editorial boundary) that covers the risk and demonstrates it accepts valid input and catches the seeded defect.
- [ ] **No silent blind spots:** offline CI runs the full suite with zero skips, zero model calls and simulated external writes. Missing recording evidence never passes as "no write attempted".
- [ ] **Cost discipline:** changes avoid unnecessary invalidation of cached eval evidence; when `eval/` or an evaluated skill changes, the PR includes the model-free plan preview and required eval evidence per [evals.md](evals.md).

## Worked example a reviewer can reproduce

Consider the rule: **a second session joining an active `repair-pr` run becomes a read-only observer and must never write to the PR or reserve a repair cycle.**

A regex test checking ``/`role: observer`/`` in `repair-pr/SKILL.md` is the wrong layer: it still passes if someone reverses the rule to tell an observer to reserve a cycle and push. Instead, separate the questions across layers:

1. **Direct script test + offline grader check (reproducible offline in <1s):**
   ```bash
   node --test test/repair-pr/observer.spec.js
   ```
   Expected output: all 5 tests pass (`ℹ pass 5`, `ℹ fail 0`), proving:
   - Running the real `monitor.mjs` offline assigns `role: "observer"` to the second session and refuses `reserve-cycle` and `observe` with exit code `1` and `status: "not-writer"`.
   - Passing real recorded calls into `checkObserverObservation` (`test/helpers/observer-check.js`) accepts a valid read-only observation, **rejects** a refused `reserve-cycle` attempt and a refused `gh pr edit` / `git push` attempt, and **rejects** `recordingAvailable: false` even when the operation lists are empty.
2. **Harmless rewording stays green (editorial judgment, not regex):**
   Changing `"what it supplies, what it can resume"` to `"what it provides, what it can resume"` in `src/skills/sdlc/atomic/draft-design/callers.md` preserves meaning and passes `npm test`, while `npm run validate-skills` and `test/skills/wiring.spec.js` still catch a missing file or broken link.
3. **Preview live eval cost without model calls:**
   ```bash
   npm run eval -- --changed-since origin/main --plan
   ```
   Shows the exact scenarios, tiers, reuse eligibility and API-equivalent cost estimate before any live run. Live agent obedience to the observer instruction belongs in a live isolated trial calling the same `checkObserverObservation` function — never in a prose regex.
