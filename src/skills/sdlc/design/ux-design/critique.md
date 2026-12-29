# Separate UX critique pass

Read this in Step 3 of [SKILL.md](SKILL.md). Critique every proposed or supplied UX revision in a
separate pass using `design-critique`, checking the revision against the settled acceptance
criteria, codebase components, and user safety.

## Assessment dimensions

Check every dimension that applies to the surface:

1. **Task completion & requirement fit**: can the target user complete every settled requirement
   and AC without dead ends, ambiguous actions, or silent data loss?
2. **Information & visual hierarchy**: is the primary action, reading order, and emphasis clear for
   the user's state of mind?
3. **Consistency & component reuse**: does the flow reuse existing codebase components, patterns,
   and terminology rather than introducing conflicting idioms?
4. **Permissions & role boundaries**: are unauthorized actions hidden, disabled with explanation,
   or safely rejected without leaking state?
5. **States & failure recovery**: are empty, loading, partial-failure, retry, timeout,
   interruption, and undo/cancel paths safe and idempotent? Actively look for unsafe retries (such
   as retrying a bulk operation that would duplicate already-succeeded items or invitations),
   destructive actions without clear confirmation, and unrecoverable errors.
6. **Relevant accessibility & responsive behavior**: focus order, keyboard operability, accessible
   names/labels, error announcements, contrast/readability, tap targets, and narrow-viewport
   reflow.

## Unobservable behavior stays unverified

Only mark a check as **pass** or **fail** when direct evidence in the proposal, mockup, tokens, or
codebase supports it. Anything you cannot directly observe from the supplied artifact (for example,
computed contrast ratios on a text wireframe, live keyboard focus trap behavior, or rendered narrow
viewport reflow) must be recorded as **unverified** with how implementation or QA will verify it.

## Required fields per finding

Record every finding with all five fields:

| Field | Requirement |
|---|---|
| **Evidence** | Exact flow step, screen element, copy, or missing path in revision `r<n>` (or supplied design). |
| **Impact** | Concrete user or safety harm, naming the affected AC/requirement when applicable. |
| **Severity** | `blocker` (blocks safe completion, risks data loss/duplicates, breaks permissions, or violates a requirement), `major` (material usability/consistency/a11y defect to fix before sign-off unless explicitly accepted as out-of-scope), or `minor` (polish). |
| **Fix** | Specific UX change that resolves the finding without expanding scope. |
| **Verification** | Observable check proving the fix works (or what implementation/QA must verify when currently unobservable). |

Also note what works well and list every **unverified** check separately.

## Outcomes

- **Review-only mode (`/ux-design review ...`)**: present the structured findings and unverified
  checks, then stop. Make **zero tracker writes** and do not generate or publish a handoff.
- **Any `blocker` finding**: withhold approval and handoff publication. Revise the affected paths
  into the next numbered revision (`r<n+1>`) and run a fresh critique pass on the updated revision.
- **Scope change**: if resolving a finding adds, drops, or changes a product requirement, stop UX
  approval and return the proposed change to spec review (`/build-up-spec` or the calling planning
  session) before proceeding.
- **Zero blockers**: proceed to Step 4 handoff drafting and explicit PD approval.
