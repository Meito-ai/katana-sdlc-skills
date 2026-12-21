# An epic

Applies when grilling chooses **epic**:

- **Step 5**: draft the epic card and PRD with `draft-spec` (respecting the adapter's `Epic label:`
  setting, and preserving existing `R` numbers when refining).
- **Step 6**: run `outcome-framing` on the epic card. Hold any open framing question for step 8's
  preview (marked provisional). Assemble the card per [templates](../draft-spec/templates.md)
  (`Spec:` if separate doc + framed description + `## WSJF` when scored or preserved on refinement;
  if the user rejects the rewrite at preview, keep the draft).
- **Step 8**: attach the PRD (**Epic PRD**; point `Spec:` at doc if separate) and move per
  [moves.md](moves.md). When published and not `needs-tech-design` (design is routine or approved),
  ask **once** whether to slice it now:
  - **Yes**: hand off to `slice-spec` in this conversation passing area notes and settled decisions.
  - **No**: stop and name `/slice-spec <id>`.
