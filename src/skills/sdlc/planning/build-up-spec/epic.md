# An epic

Applies when grilling chooses **epic**:

- **Step 5**: draft the epic card and PRD with `draft-spec` (respecting the adapter's `Epic label:`
  setting, and preserving existing `R` numbers when refining).
- **Step 6**: run `outcome-framing` on the epic card. Hold any open framing question for step 8's
  preview (marked provisional). Assemble the card per [templates](../draft-spec/templates.md)
  (`Spec:` if separate doc + any existing `Slicing:` line + framed description + `## WSJF` when
  present; if the user rejects the rewrite at preview, keep the draft).
- **Step 8**: attach the PRD (**Epic PRD**; point `Spec:` at doc if separate) and move per
  [moves.md](moves.md). When published and not `needs-tech-design` (design is routine or approved),
  ask **once** whether to slice it now, build it whole (only without children) or decide later; skip
  the question when the card already records `Slicing: none`:
  - **Slice now**: hand off to `slice-spec` in this conversation passing area notes and settled decisions.
  - **Build it whole**: the answer approves this one write. **Update an item**: add the line
    `Slicing: none` to the card ([templates](../draft-spec/templates.md)) and leave the rest of the
    body as it is. When no `needs-*` label and no
    `[add ...]` placeholder under `## Requirements` remains, also add `ready-for-agent` and move the epic per
    [moves.md](moves.md). Then name `/implement-issue <id>`, or the gate that is still open (a designer
    who removes `needs-ui-design` as the last one also adds `ready-for-agent`).
  - **Decide later**: stop and name both ways on: `/slice-spec <id>`, or adding `Slicing: none` to the
    card (and `ready-for-agent` when nothing is waiting) to have it built whole.
