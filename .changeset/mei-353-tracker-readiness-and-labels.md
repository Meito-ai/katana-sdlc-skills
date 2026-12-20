---
"katana-sdlc-skills": patch
---

- `implement-issue` now applies `check-ready` (and inline readiness rules for standalone installs) before moving or coding on tracked issues, reporting missing info, incomplete specs, pending UX design, or open blockers while continuing independent ready tickets in a whole spec and preserving direct free-text work. `setup-katana-skills` now brings `check-ready` when picking `implement-issue`.
- `build-up-spec`, `draft-spec`, `slice-spec`, `bug-intake`, and `tech-design` now defer tracker writes until approval, apply `ready-for-agent` only to eligible issues (never epics or UX-pending items), leave `needs-ui-design` clearing to designers, keep active work in progress after design approval, and prioritize waiting labels (`needs-info`, `needs-spec`, `needs-ui-design`) ahead of `needs-tech-design` during moves.
- `issue-tracker` and `open-pr` now enforce incremental label updates (`addLabels`/`removeLabels` in Linear), preserve unrelated labels, types, parents, blockers, and readiness labels across moves, respect labels-only (`States: none`) workflows, move items to mapped `in-review` only when every expected PR is open and non-draft, and generate PR references through the adapter's **PR link** operation (`Refs` for shared work and `Closes` for the PR completing an item in Linear).
