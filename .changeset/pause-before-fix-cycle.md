---
"katana-sdlc-skills": patch
---

`implement-issue` now checks that each fix still serves the approved requirements before it spends another fix cycle, and pauses for the engineer when it cannot say how the next fix will make progress:

- Before the first build it records what the checks must demonstrate: the obligations, representative passing and failing cases, and the limits of those checks (for example, the supplied examples rather than every paraphrase).
- Before each fix cycle it records a decision. It continues without asking when a specific fix fits the approved scope. It pauses with one concrete question, the evidence, the attempts so far, the remaining budget and a recommendation when scope is unclear, an obligation would change, or no credible fix exists.
- Work that would add a new capability, a broader guarantee or a departure from the approved design pauses before it starts; only the engineer can approve it.
- A pause holds until the engineer answers, even across sessions: the run starts no further fix cycle and publishes no PR meanwhile. An answer reopens the question but never closes findings; a terminal scope conflict or an exhausted budget still stops the run.
- Reassessment before cycles 2 and 3 comes before that decision, so a pause carries it too, and records the open-blocker trend. When blockers grow or a cause recurs, it also records what supporting code grew and whether a simpler design would meet the same obligations.
- A continue decision must name every open blocking finding and cite the verification report and current review ledger it rests on, at the current commits. A decision made before the verification boundary changed, or resting on a report that changed or went missing, no longer starts a cycle. Cycles 2 and 3 cannot start without their reassessment.
- A blocking finding that names no obligation, evidence or consequence goes back to review once with `Status: clarify`, still open and without spending a cycle; if review keeps it open, the next decision fixes it or pauses.
- `address-findings` records `Result: expansion` when the only viable fix needs work beyond approved scope that nothing forbids; `implement-issue` then pauses for the engineer instead of stopping. Only a proven conflict with an approved rule or decision stays a terminal `scope-conflict`. `address.mjs apply --only <IDs>` answers just the findings sent back to review.
- A mistyped decision status blocks the cycle until a corrected decision is appended; it no longer opens a pause that only an engineer answer could clear.
- After a clarify, the next decision rests on the clarifying re-review's ledger, including any blocker it raises; a worker's `expansion` clears only with an engineer answer to a pause that names its finding; `address.mjs apply --only` refuses IDs that are not open.
- A pause raised during the first build needs no finding IDs or obligations, and a build choice that breaks a criterion pauses like an expanding one. After a pause is answered, the earlier reassessment no longer serves: a fresh one is appended, never edited in, and the latest one counts.
- A pause is asked only once `rounds.mjs status` lists it as pending, so a pause stated only in the reply can no longer be lost between sessions. A branch with run records but no commits yet resumes, so a fresh session finds a pause the first build raised. Once the engineer answers that pause, the build reruns with the answer. A build-pause record too malformed to read now holds round 0 instead of counting as no pause.
