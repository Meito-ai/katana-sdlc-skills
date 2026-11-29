---
"katana-sdlc-skills": patch
---

`implement-issue` and `build-up-spec` now record and use three more lines of the `## Katana skills` block.

- `implement-issue` records `E2E:` and `Mutation:` beside `Checks:`, confirming them with you once. A repo with no such tool gets `none`.
- When a design involves concurrency, distributed state, a protocol or a state machine, both skills draft a formal model in the tool the `Formal model:` line names and check it before the gate. A passing check adds an acceptance criterion per invariant, covered by a property test; a counterexample is shown at the gate and the design revised before approval.
- The gate states each invariant as one plain sentence with the harm it prevents, shows the check's scope (bounds, assumptions, what it leaves out) and tells a counterexample as steps in the code's words.
- With no `Formal model:` line, the design step proposes a tool for the question, with a reason and a recommendation, and records the one you confirm or name at the gate. Nothing to rerun: existing blocks keep working.
