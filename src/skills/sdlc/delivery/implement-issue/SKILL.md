---
name: implement-issue
description: "Implement a direct request, a ticket, or a whole spec, test and review the integrated change, and hand off to open-pr. Works interactively or on a bounded headless task."
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering: tdd, diagnosing-bugs, code-review"
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement; https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/implement-spec"
  adapted-license: "MIT, Matt Pocock, see LICENSE-mattpocock-skills; MIT, Matt Pocock, see LICENSE-mattpocock-skills"
---

# Implement Issue

Deliver a request, a single ticket, or a whole spec. Humans review and merge every PR; significant technical decisions require approval before coding.

## Requirements

- Upstream (`mattpocock/skills` >= v1.3.2, in `apm.yml`): `tdd`, `diagnosing-bugs`, `code-review`.
- Katana: `tech-design`, `security-review`, `open-pr`, and `issue-tracker` (for tracked items).
- **On GitHub**: `visual-pr` (used by `open-pr`).
- **In a factory repo** (`<!-- factory-repo:start -->` in `AGENTS.md`): `resolve-workspace` ([multi-repo.md](multi-repo.md)).
- **When installed:** `bare-clone-workflow` (bare-clone repos).
- **Bounded headless worker:** follow [headless.md](headless.md) (overrides tracker moves, pushes, and PR handoff unless explicitly assigned).

## Steps

1. **Read the work.** Fetch any referenced ticket and spec via `issue-tracker`, state the title, and clarify ambiguity. A ticket scopes work to that ticket; a spec covers its dependency graph. Move tracked work to **In Progress** where supported (skip in bounded headless mode unless assigned); report failures and continue when safe.
2. **Check patterns and design.** Check existing code, conventions, and approved decisions. Follow routine patterns directly. For significant open choices, use `tech-design` to compare options and get approval before coding; save decisions on the item and revisit only material changes.
3. **Implement, verify, and commit.** Use a dedicated branch (or parallel worktrees off each repo's integration branch per [multi-repo.md](multi-repo.md)). Use `tdd` where practical and `diagnosing-bugs` for bugs or hard failures. Include one ADR per new significant approved decision (context, alternatives, rationale, consequences; repo convention or `docs/architecture/adr/`; link existing ADRs). Run focused tests and typechecking while coding, then the full suite, runbooks, and required checks. Commit the verified change before review so `base...HEAD` reflects the actual implementation.
4. **Review and fix.** Run `code-review` against the base and committed `HEAD` plus original request or spec, checking correctness, regressions, and failure paths, and distinguishing blockers from suggestions. Run `security-review` on the committed diff for changes affecting authn/authz, secrets, cryptography, sensitive data, untrusted input, queries, shell execution, endpoints, webhooks, trust boundaries, CI/infra privileges, or security-sensitive dependencies. Fix in-scope blockers, recheck affected behavior, commit fixes, and re-run `code-review` and `security-review` on the updated `HEAD`. Stop and explain the blocker if failures recur without a credible new approach.
5. **Publish.** In interactive mode, run `open-pr` with the clean, reviewed commits. In bounded headless mode, stop here and return the prose summary per [headless.md](headless.md).
