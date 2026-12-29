# UX handoff and publication

Read this in Step 4 and Step 5 of [SKILL.md](SKILL.md) once critique blockers are resolved. Adapt
Anthropic's `design-handoff` output into one concise, engineering-ready block stored under
`## Sources`. Every tracker write goes through `issue-tracker` (**Safe writes** and `writes.md`).

## Primary handoff block (standalone issue or shared epic PRD)

Place this subsection under `## Sources`:

```markdown
### UX handoff

- **Revision:** `r<n>` (approved by <name>, acting as PD, on <YYYY-MM-DD>)
- **Source:** <design/mockup/wireframe link or "in-spec wireframe r<n>">
- **Affected tickets:** <standalone issue ID, or list of UI: yes epic slice IDs / "epic built whole">
- **Component reuse:** <existing components/tokens reused, plus any new primitive justified>
- **Copy:** <exact labels, headings, CTAs, empty/error/confirmation messages, or link to copy table>
- **Flow & layout:** <numbered flow summary and concise wireframe/layout intent when layout matters>
- **States & transitions:** <default, empty, loading, partial, error, disabled, success, and transitions between them>
- **Recovery & safety:** <retry semantics, idempotency, cancel/undo, permission guards>
- **Responsive & accessibility:** <breakpoint/reflow decisions, keyboard/focus order, ARIA/announcements, contrast/targets; mark unobservable checks as unverified-until-implementation>
- **Mapped criteria:** <AC1 / R1 -> flow step or state, covering every affected criterion>
- **Critique resolutions:** <each resolved blocker/major finding -> what changed in r<n> and how to verify>
```

Keep every bullet concrete and tied to the approved revision. Omit decorative tokens or generic
filler, and never invent unverified measurements.

## Affected slice pointer (sliced epic only)

When an epic has child tickets, store the full `### UX handoff` block **once** on the shared epic
PRD, and link each affected (`UI: yes`) slice with one pointer line under `## Sources`:

```markdown
- **UX handoff:** <epic link or ID> (`r<n>`, approved by <name> on <YYYY-MM-DD>) — covers <slice's affected flow/states>
```

## Standalone publication

Publish **only** after explicit PD approval for the exact revision (`r<n>`) and destinations:

1. **Re-check version and write once to the primary item.**
   - Target `## Sources` on the standalone issue or shared epic PRD (**Epic PRD** / **Update an
     item**) with its fetched version guard (`--if-version` / `updatedAt`).
   - Replace any existing `### UX handoff` subsection in place (or append under `## Sources`,
     creating `## Sources` if absent), preserving all other sections, source bullets, comments,
     labels, relations, parent, blockers, and state.
2. **Verify before any dependent write.**
   - Read the primary item back (**Fetch an item**) and confirm `### UX handoff` matches `r<n>`
     with no duplicate block and unrelated edits, labels, relations, and state survived (`verified`).
   - On `unknown`, `pending`, conflict, or lost access, stop and follow [recovery.md](recovery.md) —
     **do not** link any slices until the primary write is `verified`.
3. **Link only affected slices (sliced epics only).**
   - For each approved affected (`UI: yes`) slice — skipping unaffected (`UI: no`) and
     closed-unbuilt slices — add or replace its single `- **UX handoff:** ...` pointer in place
     under `## Sources` via **Update an item** with its version guard, and read back to verify.
   - Repeating publication updates the primary block and slice pointers in place without duplicating
     content or creating subtasks.
4. **Preserve labels and gates.**
   - **Never remove `needs-ui-design` automatically**, never add `ready-for-agent` or move the item
     here, and preserve `needs-tech-design` and all unrelated labels.
   - Report every verified primary and slice link, remind the designer to remove `needs-ui-design`
     once satisfied, and name any remaining gates (such as `needs-tech-design` or open blockers)
     that still hold implementation.
