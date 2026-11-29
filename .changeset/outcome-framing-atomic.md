---
"katana-sdlc-skills": minor
---

`outcome-framing` is now an **atomic skill**: it never asks you anything, and `build-up-spec` is the one
place the framing is approved and written.

- **New path:** `sdlc/atomic/outcome-framing` (was `sdlc/flows/outcome-framing`). **Rerun
  `/setup-katana-skills`**, or edit the path in your `apm.yml` by hand.
- **New invocation:** it takes `epic` (a file with the epic's title and description) and `output` (the
  path to write to), and optionally `answers`. It writes the framed title and card with the list of what
  changed to `output`, and only when it ends `done`.
- **Results:** `done: <output>`, `blocked: <reason>`, or `decision needed` with a question, its options
  and a recommendation. It returns `decision needed` when the epic does not settle a node of the type
  tree, or states no beneficiary. Its verification round is gone.
- **In `build-up-spec`:** a `decision needed` is shown in the preview with the framing as provisional.
  Your answer runs `outcome-framing` again, and nothing reaches the tracker before you publish.
