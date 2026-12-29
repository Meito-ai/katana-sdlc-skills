# UX handoff and publication

Read this in Steps 4–5 of [SKILL.md](SKILL.md) once critique blockers are resolved. Adapt upstream
`design-handoff`'s engineering checklist into one concise Katana block under `## Sources` (omit
unobservable pixel/animation tables; never call plugin connectors or create subtasks). All writes go
through `issue-tracker` (**Safe writes** and `writes.md`).

## Primary handoff block (standalone issue or shared epic PRD)

Store under `## Sources`:

```markdown
### UX handoff

- **Revision:** `r<n>` (approved by <name>, acting as PD, on <YYYY-MM-DD>)
- **Source:** <design/mockup/wireframe link or "in-spec wireframe r<n>">
- **Affected tickets:** <standalone issue ID, or UI: yes epic slice IDs / "epic built whole">
- **Component reuse:** <existing components/tokens reused, plus any justified new primitive>
- **Copy:** <exact labels, headings, CTAs, empty/error/confirmation copy, or link to copy table>
- **Flow & layout:** <numbered flow summary and concise wireframe/layout intent when layout matters>
- **States & transitions:** <default, empty, loading, partial, error, disabled, success, transitions>
- **Recovery & safety:** <retry semantics, idempotency, cancel/undo, permission guards>
- **Responsive & accessibility:** <breakpoints/reflow, keyboard/focus, ARIA/announcements, contrast/targets; mark unobservable checks unverified-until-implementation>
- **Mapped criteria:** <AC1 / R1 -> flow step or state, covering every affected criterion>
- **Critique resolutions:** <each resolved blocker/major finding -> change in r<n> and verification>
```

## Affected slice pointer (sliced epic only)

Keep the full `### UX handoff` **once** on the shared epic PRD; link each affected (`UI: yes`) slice
with one pointer line under `## Sources`:

```markdown
- **UX handoff:** <epic link or ID> (`r<n>`, approved by <name> on <YYYY-MM-DD>) — covers <slice's affected flow/states>
```

## Standalone publication

Publish **only** after explicit PD approval for the exact revision (`r<n>`) and destinations:

1. **Write primary once with version guard:** target `## Sources` on the standalone issue or shared
   epic PRD (**Epic PRD** / **Update an item**, passing `--if-version` / `updatedAt`). Replace any
   existing `### UX handoff` in place (creating `## Sources` if absent) without touching other
   sections, sources, comments, labels, relations, parent, blockers, or state.
2. **Verify before dependent writes:** read the primary item back (**Fetch an item**) and confirm
   `### UX handoff` matches `r<n>` with no duplicates and intact unrelated content/metadata
   (`verified`). On `unknown`, `pending`, conflict, or lost access, stop per
   [recovery.md](recovery.md) — **never** link slices until primary is `verified`.
3. **Link affected slices only:** for each approved `UI: yes` slice (skipping `UI: no` and
   closed-unbuilt slices), replace or add its single `- **UX handoff:**` line in place under
   `## Sources` with its version guard, and read back to verify. Repeating publication updates in
   place with zero duplicates or subtasks.
4. **Preserve labels and gates:** **never remove `needs-ui-design` automatically**, never add
   `ready-for-agent` or move the item, and preserve `needs-tech-design` and unrelated labels. Report
   verified links, remind the designer to remove `needs-ui-design`, and name any remaining gates.
