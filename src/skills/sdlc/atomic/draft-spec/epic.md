# An epic

Applies when `level=epic` (overrides Steps 2–4 of `SKILL.md`). Follow [templates.md](templates.md).

## 2. Body

- **Card** (`output`): title on line 1, then `## Goal`, `## Scope`, `## Out of scope`, and
  `## Success measures / DoD` (omitting `Spec:` and `## WSJF`, ready for `outcome-framing`). Preserve any
  existing `## WSJF` block from `current` unchanged at the end for re-scoring.
- **PRD** (`prd`): `## Problem` (user view + current behaviour), `## Requirements` (`R1`, `R2`, … false
  today, traced to decisions/sources; preserve `current-prd` numbering), `## Further notes`, and
  `## Sources`.

## 3. Design

Follow the main skill's step 3 for deferral, supplied context or requested drafting. Put implementation decisions,
coupling, artifact lifecycle and testing seams in the PRD (omit `## Alternatives`). Map each requirement to its existing, approved or drafted seam.
Give new requirements the next free `R` numbers and place rollout notes in `## Further notes`.

## 4. Labels

Pass `--level epic` and `--epic-label` to `labels.mjs` (it handles `Epic`, `needs-tech-design`,
`needs-ui-design`, type label, and keeps `ready-for-agent` off epics).
