---
"katana-sdlc-skills": patch
---

`implement-issue` now checks that each fix still serves the approved requirements before it spends another fix cycle, and pauses for the engineer when it cannot say how the next fix will make progress:

- Before the first build it records what the checks must demonstrate: the obligations, representative passing and failing cases, and the limits of those checks (for example, the supplied examples rather than every paraphrase).
- Before each fix cycle it records a decision. It continues without asking when a specific fix fits the approved scope. It pauses with one concrete question, the evidence, the attempts so far, the remaining budget and a recommendation when scope is unclear, an obligation would change, or no credible fix exists.
- Work that would add a new capability, a broader guarantee or a departure from the approved design pauses before it starts; only the engineer can approve it.
- A pause holds across sessions: `rounds.mjs status` reports it, `begin` refuses to reserve the next cycle, and `route` returns `pause` instead of publishing. An answer reopens the question but never closes findings; a terminal scope conflict or an exhausted budget still stops the run.
- Reassessment before cycles 2 and 3 records the open-blocker trend. When blockers grow or a cause recurs, it also records what supporting code grew and whether a simpler design would meet the same obligations.
