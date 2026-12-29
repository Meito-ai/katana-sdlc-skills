# Separate UX critique pass

Read this in Step 3 of [SKILL.md](SKILL.md). Run upstream `design-critique` in a separate pass and
layer Katana's SDLC checks, `unverified` rule, finding fields, and gate outcomes below.

## Katana checks layered on `design-critique`

Alongside `design-critique`'s craft dimensions (usability, visual hierarchy, consistency,
accessibility), verify:

- **Requirement & AC fit:** the user can complete every settled requirement without dead ends or
  silent data loss.
- **Component reuse:** reuses existing codebase components, tokens, and idioms.
- **Permissions & roles:** unauthorized actions are hidden, disabled with explanation, or safely
  rejected.
- **States & safe recovery:** empty, loading, partial-failure, retry, timeout, interruption, and
  undo/cancel paths are safe and idempotent — actively catch unsafe bulk retries that duplicate
  already-succeeded items, missing confirmations, and unrecoverable errors.
- **Responsive & accessibility:** focus order, keyboard operability, accessible labels/announcements,
  contrast, tap targets, and narrow-viewport reflow.

## Unobservable behavior stays unverified

Mark a check **pass** or **fail** only with direct evidence from the proposal, mockup, tokens, or
codebase. Never guess pass/fail on unobservable behavior (such as computed contrast on a text
wireframe, live focus traps, or rendered reflow) — record it separately as **unverified** with how
implementation or QA will verify it.

## Required fields per finding

Record what works well, list **unverified** checks separately, and give every finding all five fields:

- **Evidence:** exact flow step, element, copy, or missing path in `r<n>` (or supplied design).
- **Impact:** concrete user or safety harm, naming affected ACs/requirements.
- **Severity:** `blocker` (blocks safe completion, risks data loss/duplicates, breaks permissions,
  or violates a requirement), `major` (material usability/consistency/a11y defect), or `minor`.
- **Fix:** specific UX change resolving the finding without expanding scope.
- **Verification:** observable check proving the fix works (or the implementation/QA check when
  currently unobservable).

## Outcomes

- **Review-only (`/ux-design review ...`):** return findings and unverified checks, then stop with
  **zero tracker writes** and no handoff.
- **Any `blocker`:** withhold approval and publication; revise into `r<n+1>` and re-critique.
- **Scope change:** if fixing a finding adds, drops, or changes a requirement, stop UX approval and
  return to spec review (`/build-up-spec` or the calling planning session).
- **Zero blockers:** continue to Step 4 handoff drafting and explicit PD approval.
