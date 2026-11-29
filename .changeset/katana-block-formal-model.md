---
"katana-sdlc-skills": patch
---

`implement-issue` and `build-up-spec` now record and use three more lines of the `## Katana skills` block.

- `implement-issue` records `E2E:` and `Mutation:` beside `Checks:`, confirming them with you once. A repo with no such tool gets `none`.
- When a design involves concurrency, distributed state, a protocol or a state machine whose invariants tests can't cover well, both skills ask you once whether to generate a formal model. On a yes they draft it in TLA+ (or the tool a `Formal model:` line names) and check it before the gate. A passing check adds an acceptance criterion per invariant, covered by a property test; a counterexample is told as steps in the code's words, shown at the gate, and the design revised before approval.
- The gate states each invariant as one plain sentence with the harm it prevents, and shows the check's scope: bounds, assumptions and what it leaves out.
- You are never asked which tool to use. Write a `Formal model:` line to replace the TLA+ default.
