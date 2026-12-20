---
name: tech-design
description: "Distinguish routine patterns from significant open technical decisions, compare alternatives, obtain approval before coding, and record agreed decisions."
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/codebase-design"
  adapted-from: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/productivity/grilling"
  adapted-license: "MIT, Matt Pocock; see LICENSE-mattpocock-skills"
---

# Technical Design

Settle significant open technical decisions before coding. Run independently (`/tech-design <id or topic>`), during planning (`build-up-spec`), or during implementation (`implement-issue`). Do not write production code, open PRs, or rescore priority here.

## Requirements

- Upstream from `mattpocock/skills` >= v1.3.2 (declared in `apm.yml`): `codebase-design`.
- **`issue-tracker`** when reading or updating a tracked item.
- **In a factory repo** (`<!-- factory-repo:start -->` in `AGENTS.md`): `resolve-workspace`.

## 1. Check code, conventions, and prior decisions

Fetch the referenced ticket or spec if one exists (confirm its title and scope; if requirements are missing or unconfirmed, point back to `/build-up-spec`). In a factory repo, run `resolve-workspace` to locate affected repos, checkouts, conventions, and accepted ADRs.

Inspect existing code, tests, standards, and accepted ADRs. Carry forward decisions already approved during planning or earlier reviews; revisit an approved decision only when its premises materially change.

## 2. Separate routine from significant decisions

Follow the repository's own ADR conventions when they define significance. Otherwise, a choice is **routine** when it follows an existing pattern in the codebase, is settled by an accepted ADR, or is local and cheaply reversible. Routine changes need no design gate: name the prior art or ADR and let implementation proceed (if invoked standalone on an item with only a stale `needs-tech-design` label, offer to clear the label or design anyway).

A choice is **significant** when it introduces a new pattern, library, or cross-module/cross-repo boundary, reverses an accepted ADR, carries lasting or hard-to-reverse consequences, or has multiple defensible alternatives with meaningful trade-offs.

## 3. Compare options and get approval

For each open significant decision, design in `codebase-design` vocabulary (modules, interfaces, depth, seams, coupling):

- State the problem, constraints, and affected interfaces or repositories.
- Compare the genuine alternatives (typically 2-3 options) with concrete trade-offs and consequences.
- Recommend one option clearly and explain why.
- Identify the testing seams and any rollout steps.

In interactive sessions, ask for explicit human approval before coding using [interview.md](interview.md) (keep choices concise and grouped into rounds). In a bounded headless task, return the options, recommendation, and open decisions in prose without waiting or modifying the tracker unless assigned.

## 4. Record decisions and ADR expectations

Once approved:

- **When invoked inside `build-up-spec`:** do not write to the tracker, change labels, or move states here. Return the approved design, alternatives considered, rationale, consequences, and testing seams to `build-up-spec` so the combined spec and design are published only after product approval at its preview gate.
- **In a bounded headless task:** return the options, recommendation, or approved decisions in prose without modifying the tracker or PRs unless explicitly assigned.
- **Standalone (`/tech-design <id>`) or during `implement-issue`:** save the chosen design, alternatives considered, rationale, consequences, and testing seams on the tracked item or spec. Preserve product requirements, priority, and unrelated blockers (`needs-ui-design`, open dependencies). Clear `needs-tech-design`, and apply `ready-for-agent` (moving to `ready` where mapped) only when standalone on an unblocked issue with no remaining spec or UX gates.
- **ADR ownership for implementation**: do not commit ADR files during standalone design. Note each new significant approved decision so the implementation PR includes one ADR per decision (context, alternatives, rationale, consequences; repo convention or `docs/architecture/adr/`). Record **shared** cross-repo decisions in the factory repo and **local** decisions in the owning repo; link existing ADRs instead of duplicating them.
