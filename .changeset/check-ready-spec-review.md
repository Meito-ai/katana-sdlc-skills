---
"katana-sdlc-skills": minor
---

`check-ready` now says whether a bug's spec needs a person's review before it is published.

- On a bug it judges ready, the report carries a `Spec review:` line after the `Bug:` line: `Spec review: required (<reasons>)` or `Spec review: not required`. An item that is not a bug gets no such line, and the report's first line is unchanged.
- Review is required when `decisions` holds a question whose last answer is `(provisional)`, or when the expected behaviour is backed by neither the report, the docs nor the tests.
- New optional inputs: `decisions`, `area-notes` (from `survey-area`) and `reproduction` (from `reproduce-bug`). Pass them to get a judgment from more than the item alone.
- A `decisions` file with a line that is not `<question> -> <answer> (<who answered>)` ends `blocked: decisions is malformed`.

If you parse the report, read the reason from the line after `Spec review:` (or after `Bug:` when the item is not a bug) rather than from the third line.
