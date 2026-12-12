---
"katana-sdlc-skills": minor
---

`triage-tech-design` now asks whether a change holds an architecturally significant decision, one worth an ADR, instead of whether interfaces and tests already cover it. Only significant decisions go to an Engineer.

- The report's `verdict` is `significant` or `routine`, and `open-decisions` is replaced by `significant-decisions` and `routine-choices`. `settled` and `needed` are gone, so a runner routes on the new values: `significant` to `draft-design` and an Engineer, `routine` straight on.
- Each significant decision names the rubric line it meets. Pass the repo's ADR conventions as `adr-conventions` to judge by them instead of the default rubric. The `needs-tech-design` label adds `requested`.
- `draft-spec` takes only an approved draft as `design-context`. Its `design` directory now marks each interface and seam it drafts `(agent-chosen; prior art: …)`.
