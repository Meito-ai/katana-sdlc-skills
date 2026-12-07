---
"katana-sdlc-skills": minor
---

`build-issue` now reads an answer from its `decisions` input instead of waiting for an edit to the issue, and ends a `decision needed` with `Options:`, `Recommendation:`, then `decision needed: <question>`, the result line last. If you call it from your own orchestrator, append the answer to your `decisions` file (`<question> -> <answer> (<who answered>)`, the last line for a question holding) and run it again, rather than editing the issue.
