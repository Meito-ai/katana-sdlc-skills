# An epic

Applies when drafting an epic (adapts steps 2–4 of `SKILL.md`). Follow [templates.md](templates.md).

## 2. Body

- **Card**: title on line 1, then `## Goal`, `## Scope`, `## Out of scope`, and
  `## Success measures / DoD` (omitting `Spec:`, `Slicing:` and `## WSJF` so `outcome-framing` can
  frame it).
  Preserve any existing `## WSJF` block unchanged at the end (for re-scoring when `wsjf` is
  installed, or untouched when `wsjf` is absent).
- **PRD**: `## Problem` (user view + current behaviour), `## Requirements` (`R1`, `R2`, … false
  today, traced to decisions/sources; preserve existing numbering when refining),
  `## Implementation decisions`, `## Testing seams`, `## Further notes`, and `## Sources`.

## 3. Design

Follow step 3 of `SKILL.md` for deferred, approved (`tech-design`), or routine designs. Map each
requirement to its existing, approved, or routine testing seam. Put rollout notes in
`## Further notes`.

## 4. Labels

Apply the epic rules in step 4 of `SKILL.md` (`Epic` unless native epic type, `needs-tech-design`
if deferred, `needs-ui-design` if needed, type label; `ready-for-agent` only when the card records
`Slicing: none` and nothing is waiting).
