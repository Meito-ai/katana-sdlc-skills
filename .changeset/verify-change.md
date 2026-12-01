---
"katana-sdlc-skills": patch
---

New atomic skill `verify-change`: runs the repo's checks against a committed branch and writes a
verification report stamped with the commit it ran on. Nothing calls it yet; call it directly or from
your own orchestrator.

- **Reads** the `Checks:`, `Mutation:` and `E2E:` lines of your katana block. It ends
  `blocked: missing Checks line` without a `Checks:` line, and `blocked: uncommitted changes` on a dirty tree.
- **Report**, written to the `output` path you pass: the commit, each check's result, the surviving
  mutants when a `Mutation:` command is recorded, and, when you pass an `evidence` directory, each
  user-visible criterion's e2e evidence, saved there as `<AC id>.<ext>`, or its gap and the reason.
- **Ends `done`** whatever the report holds: a failing check, a surviving mutant or a missing piece of
  evidence is recorded, not a stop.
- **Setup:** `/setup-katana-skills` offers it. Rerun it to install `verify-change`.
