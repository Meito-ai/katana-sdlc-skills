# An epic

Applies when grilling chooses **epic** ([SKILL.md](SKILL.md) bindings apply).

- **Step 5**: run `draft-spec` (`level=epic`, `epic-label` from adapter's `Epic label:` for the `Tracker:`
  tier, `prd=<tmp>/prd.md`, plus `current`/`current-prd` if refining). Writes card to `<tmp>/draft.md` and
  PRD to `<tmp>/prd.md`.
- **Step 6**: run `outcome-framing` (`epic=<tmp>/draft.md`, `output=<tmp>/framing.md`). On `decision needed`,
  hold question for step 8's preview, append `<question> -> <option> (provisional)` to `decisions`, rerun,
  and mark framing provisional. Assemble card per [templates](../draft-spec/templates.md) (`Spec:` if
  separate doc + framed description + `## WSJF`; if user rejects rewrite at preview, keep draft).
- **Step 8**: attach PRD (**Epic PRD**; point `Spec:` at doc if separate), move per [moves.md](moves.md).
  When published (has id) and not `needs-tech-design` (design is routine or approved), ask **once** whether
  to slice it now:
  - **Yes**: hand off to `slice-spec` in this conversation passing `area-notes` and `decisions`.
  - **No**: stop and name `/slice-spec <id>`.
