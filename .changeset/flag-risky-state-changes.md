---
"katana-sdlc-skills": patch
---

- `triage-tech-design` and `build-issue` now flag unresolved ordering, interruption, retry and concurrency interactions (`state interaction`) under default significance rules while keeping settled transitions routine, and still report affected operations and interaction risk when repository `adr-conventions` classify a choice as routine.
- `draft-slices` and `slice-spec` now split independent lifecycles while keeping interacting operations together, flag slices with 11 or more estimated acceptance criteria with advisory keep-together or split recommendations (no warning at 10 or fewer; count alone never forces a split), and recheck cap feasibility on initial and revised breakdowns without altering existing children.
- `build-issue`, `address-findings`, `implement-issue` and `open-pr` now record, recover, commit-verify and render `## Significant decisions` (alternatives, trade-offs, evidence and complete justification/bounds/results/limitations/uncertainty for optional focused formal models alongside executable sequence tests), omitting the section when none exist and refreshing it in place without duplication.
