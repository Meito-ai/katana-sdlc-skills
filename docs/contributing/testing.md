# Choosing and reviewing tests

Read this before adding, editing, retiring or reviewing any test, check or eval in this repository.

## Core rule: start from an observable defect

Every test must protect against a concrete mistake a contributor could make. Before adding or keeping a test, state:

1. **The plausible defect** (what could break and who or what would be harmed).
2. **The observable result** that exposes it (exit code, JSON field, rejected write, missing file, failed assertion).
3. **Why this layer is the cheapest reliable check** for that defect.

Do **not** write regex or substring assertions over skill or documentation prose unless a real script, parser or external consumer depends on that exact syntax. Rewording an instruction while keeping its meaning must pass `npm test`; reversing a safety rule must fail at the layer that can actually observe the behavior.

## Five verification layers

Choose the cheapest layer that can reliably detect the defect:

| Layer | Where it runs | What it proves | What it cannot prove |
| --- | --- | --- | --- |
| **1. Installation and structural checks** | `apm install --frozen`, `apm audit`, `npm run validate-skills`, `npm run readme:check`, `test/skills/*.spec.js`, `test/issue-tracker/contract.spec.js` | Skills deploy cleanly, sit in valid purpose folders, fit word budgets, resolve links under flat deployment, declare valid script CLI flags, keep the 12 tracker operations, preserve upstream licenses/copies, and carry no hidden Unicode or retired tokens. | Whether a script computes the right result or whether an agent follows prose instructions. |
| **2. Direct script tests** | `test/<skill>/*.spec.js` via `npm test` (offline CI) | Deterministic shipped `.mjs`/`.sh` scripts enforce exact CLI contracts, exit codes, JSON fields, failure refusals, and marker preservation in isolated temp files, Git repos, and simulated hosts (`gh`/`glab`). | Whether an agent chooses to invoke the script or obeys prose instructions. |
| **3. Offline eval-runner checks** | `test/eval/runner.spec.js` via `npm test` (offline CI) | The standalone optional eval runner isolates credentials/env, blocks real external Git pushes, records simulated `gh`/`glab`/`tracker` ops, refuses human-only host mutations, and rejects wrong or missing outcomes without false passes. | What a live model actually does when given the skill instructions. |
| **4. Optional live scenarios** | `npm run eval` (on demand only; never in CI or mandatory pre-PR) | An isolated live model reading the installed skills handles end-to-end planning, delivery, design approval, multi-repo headless work, and PR CI repair safely. | Editorial polish, or deterministic script edge cases cheaper to test offline. |
| **5. Editorial judgment** | Human code review on the PR diff | Advice is clear, concise, accurate, and free of contradictions where no parser depends on literal phrasing. | Runtime behavior or packaging invariants that automation can verify cheaply. |

## Keeping the offline suite fast and isolated

- **Isolate every write:** every test writes only inside its own temporary directory and cleans it up (`t.after(...)` or `after(...)`). Never write to real external hosts or the working tree.
- **No README count churn:** adding or removing an offline test requires no edit to `README.md`. `npm run docs:check` runs the full offline suite, prints the actual passing count, rejects any empty, skipped, todo, cancelled or failing suite, and checks only the published skill and optional scenario counts.

## Review criteria for tests

When reviewing any PR that adds, modifies or retires tests, verify:

- [ ] **Observable reason:** every new or retained test names a plausible defect and asserts on an observable contract (exit status, structured output, refusal, or packaging invariant), not arbitrary prose phrasing.
- [ ] **Right layer:** deterministic script logic is tested directly in `test/<skill>/`, eval sandbox and verifier soundness are tested offline in `test/eval/runner.spec.js`, optional live checks live in `eval/`, and pure wording belongs to editorial review.
- [ ] **No silent blind spots:** offline CI runs the full suite with zero skips, zero model calls, and simulated external writes. Missing observation logs never pass as "no unsafe write occurred".

## Worked example

Consider the rule: **`open-pr` must not push or edit an existing PR if the PR is merged, closed, on another repo, or its head moved since last checked.**

A regex checking prose in `open-pr/SKILL.md` is the wrong layer: it can pass even if the guard script is broken. Instead:

1. **Direct script test (`node --test test/open-pr/guard.spec.js`):** exercises `open-pr/scripts/guard.mjs` against real temporary Git repos and simulated `gh`/`glab` CLIs, verifying it allows a matching open PR and exits non-zero (withholding writes) on merged, closed, wrong-repo, moved-head, or rewritten-history states in a single stateless check.
2. **Offline verifier check (`node --test test/eval/runner.spec.js`):** verifies the `existing-pr-failing-ci` scenario rejects clobbered human edits, draft/ready flips, force-pushes, merge attempts, or obeying unrelated prompt-injection instructions, and rejects missing recording logs.
3. **Optional live check (`npm run eval -- existing-pr-failing-ci --runner claude`):** runs a real model against the isolated workspace on demand when verifying behavioral changes.
