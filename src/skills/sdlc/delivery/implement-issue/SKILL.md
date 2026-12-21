---
name: implement-issue
description: "Implement a direct request, a ticket, or a whole spec, test and review the integrated change, and hand off to open-pr. Works interactively or on a bounded headless task."
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering: tdd, diagnosing-bugs, code-review"
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement; https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement-spec; https://github.com/DietrichGebert/ponytail/blob/c01848810e995f356b91dfcf5d1d24fa8c5dda67/skills/ponytail/SKILL.md"
  adapted-license: "MIT, Matt Pocock, see LICENSE-mattpocock-skills; MIT, Matt Pocock, see LICENSE-mattpocock-skills; MIT, DietrichGebert, see LICENSE-ponytail"
---

# Implement Issue

Deliver a request, a single ticket, or a whole spec. Humans review and merge every PR; significant technical decisions require approval before coding.

## Requirements

- Upstream (`mattpocock/skills` >= v1.3.2, in `apm.yml`): `tdd`, `diagnosing-bugs`, `code-review`.
- Katana: `check-ready`, `tech-design`, `security-review`, `open-pr`, and `issue-tracker` (for tracked items).
- **On GitHub**: `visual-pr` (used by `open-pr`).
- **In a factory repo** (`<!-- factory-repo:start -->` in `AGENTS.md`): `resolve-workspace` ([multi-repo.md](multi-repo.md)).
- **When installed:** `bare-clone-workflow` (bare-clone repos).
- **Bounded headless worker:** follow [headless.md](headless.md) (overrides tracker moves, pushes, and PR handoff unless explicitly assigned).

## Steps

1. **Read and check readiness.**
   - **Direct free-text work** (no tracked ticket or spec): state the scope, clarify ambiguity, and proceed to Step 2 with no tracker calls or moves.
   - **Tracked ticket or whole spec**: resolve `issue-tracker`, fetch the item (title, body, state, labels, comments, parent/PRD, relations, blockers, and children for a spec), state the title, and clarify ambiguity. A ticket scopes work to that ticket; a spec covers its dependency graph.
   - **Check readiness before moving or coding.** Apply `intake`'s readiness rules via `check-ready` (respecting any repo `label-map`; apply the same rules directly if `check-ready` is not installed) to **each** tracked issue before moving or coding: stop without moving or modifying the item or code if it is closed/`wontfix`, has missing information (`needs-info` or plain `Unconfirmed:` bug without a named-person go-ahead), has an incomplete spec (`needs-spec` or `[add ...]` placeholders under criteria/requirements), has outstanding UX design (`needs-ui-design`), has unresolved open blockers (not explicitly approved to stack on), or is an oversized issue/unsliced epic needing slicing or an epic carrying `needs-tech-design`. Report every exact blocker or missing gate (only designers clear `needs-ui-design`). In a whole spec, report blocked or not-ready child tickets without moving or coding them, and continue independent ready frontier tickets per [multi-repo.md](multi-repo.md).
   - **Move eligible work at pickup.** Only for each eligible tracked issue (including when **only** `needs-tech-design` is pending), move it to the mapped `in-progress` state via `issue-tracker` (**Move an item**, respecting `States:` and `States: none` labels-only workflows, and preserving unrelated labels, types, parents, blockers, and readiness labels). Skip tracker writes/moves in bounded headless mode unless explicitly assigned. Report any transition failure or read-back conflict and continue when safe.
2. **Check patterns and design.** Check existing code, conventions, and approved decisions. Follow routine patterns directly. When only technical design is pending (`needs-tech-design` or significant open choices), run `tech-design` to compare options and get explicit approval **before coding** (never clear `needs-tech-design` before approval). Once approved, save decisions via `issue-tracker`, clear `needs-tech-design` incrementally (preserving unrelated labels, types, parents, blockers, and any `needs-ui-design`), and **keep active work in progress** (do not add `ready-for-agent` or move back to `ready`); revisit approved decisions only on material changes.
3. **Implement, verify, and commit.** Use a dedicated branch (or parallel worktrees off each repo's integration branch per [multi-repo.md](multi-repo.md)). Aim for the simplest complete solution across code, tests, and evals: check suitable existing project code, platform features, and installed dependencies first, and choose a direct implementation when reuse would be unsafe or increase whole-change maintenance burden; omit speculative abstractions, wrappers, or unrequested options, and retain required validation, error handling, security, accessibility, and regression coverage. Use `tdd` where practical and `diagnosing-bugs` for bugs or hard failures; before editing a bug fix, check affected callers and fix a shared cause once when appropriate while preserving caller-specific behavior and approved scope. Include one ADR per new significant approved decision (context, alternatives, rationale, consequences; repo convention or `docs/architecture/adr/`; link existing ADRs). Run focused tests and typechecking while coding, then the full suite, runbooks, and required checks. Commit the verified change before review so `base...HEAD` reflects the actual implementation.
4. **Review and fix.** Run `code-review` against the base and committed `HEAD` plus original request or spec, checking correctness, regressions, and failure paths, and distinguishing blockers from suggestions. Run `security-review` on the committed diff for changes affecting authn/authz, secrets, cryptography, sensitive data, untrusted input, queries, shell execution, endpoints, webhooks, trust boundaries, CI/infra privileges, or security-sensitive dependencies. For in-scope blockers, inspect affected callers and fix a shared cause once when appropriate (preserving caller-specific behavior, approved scope, and required validation, error handling, security, accessibility, and regression coverage across code, tests, and evals), recheck affected behavior, commit fixes, and re-run `code-review` and `security-review` on the updated `HEAD`. Stop and explain the blocker if failures recur without a credible new approach.
5. **Publish.** In interactive mode, run `open-pr` with the clean, reviewed commits. In bounded headless mode, stop here and return the prose summary per [headless.md](headless.md).
