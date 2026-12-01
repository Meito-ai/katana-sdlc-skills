---
"katana-sdlc-skills": minor
---

`wsjf` is now an **atomic skill**: it never reads or writes your backlog, and never asks you anything.
`build-up-spec`, `slice-spec` and `bug-intake` fetch the reference items for it, show its scores in their
preview and write the blocks back after their gate.

- **New path:** `sdlc/atomic/wsjf` (was `sdlc/feature-management/wsjf`). **Rerun `/setup-katana-skills`**, or edit the
  path in your `apm.yml` by hand.
- **New inputs:** the paths of the `targets` and `reference-items` files, the `level` (`epic` or
  `issue`), today's date, and `output`, the path to write the result to. An `overrides` file carries
  inputs you changed after seeing a score.
- **Results:** `done: <output>`, the result file holding each target's inputs with rationales, rank and
  block, the problems it found (malformed, stale or past-dated references) and, on a cold start, proposed
  anchors with their scores. Or `blocked: missing reference items` when none is passed.
- **Standalone `/wsjf` no longer writes scores back.** Backlog scores are written only by the three flows
  above.
