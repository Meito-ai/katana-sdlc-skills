---
"katana-sdlc-skills": patch
---

`slice-spec`, `draft-slices` and `issue-tracker` now support pre-draft slice sizing, execution-order ticket publication, and an epic dependency diagram:

- `slice-spec` recommends a ticket count and granularity (`fine`, `balanced` default, or `coarse`) after analysing the epic and asks once for an optional positive whole-number maximum (for new tickets only) and granularity before drafting, passing sizing preferences through `decisions` on every draft.
- `draft-slices` respects session-only granularity and optional max-new caps while guarding requirement coverage, one-session verifiability, and unchanged existing children; infeasible caps return the smallest feasible breakdown with a clear explanation, and invalid caps block before writing.
- `slice-spec` orders approved tickets by dependencies and descending WSJF (keeping unscored positions and ties in approved order), pauses before writing on cycles or unresolved blockers, prefixes new batch titles with `n/N ·`, places tickets in execution order within each column where supported (reporting the numbering fallback otherwise), reconciles existing children on partial reruns, and refreshes one `## Execution plan` Mermaid diagram in the epic body while preserving card, WSJF and `# Spec` sections.
