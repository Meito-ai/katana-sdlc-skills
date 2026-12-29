# UX handoff structure

Read this in Step 4 of [SKILL.md](SKILL.md) once critique blockers are resolved. Adapt Anthropic's
`design-handoff` output into one concise, engineering-ready block stored under `## Sources`. Do
not call plugin connectors (`~~design tool`, `~~project tracker`) and never create subtasks.

## Primary handoff block (standalone issue or shared epic PRD)

Place this subsection under `## Sources` (replacing any existing `### UX handoff` subsection in
place so repeated publication never duplicates content, while preserving every other `## Sources`
entry):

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
PRD. On each **affected (`UI: yes`) slice** — and never on unaffected (`UI: no`) slices — add or
update one pointer line under `## Sources` in place:

```markdown
- **UX handoff:** <epic link or ID> (`r<n>`, approved by <name> on <YYYY-MM-DD>) — covers <slice's affected flow/states>
```

Updating the pointer replaces the existing `- **UX handoff:** ...` line in place so repeating
publication never duplicates pointers or copies the full handoff onto slices.
