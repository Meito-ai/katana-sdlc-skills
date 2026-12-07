---
"katana-sdlc-skills": minor
---

Atomic skills that can end `decision needed` (`build-issue`, `draft-design`, `draft-issue`, `draft-prd`, `outcome-framing`) now follow contract v2, and so do the flows that call them. An orchestrator reads the result from the last line of the reply and hands every answer back the same way.

- The reply ends with `Options: <A> | <B>`, then `Recommendation: <option> - <why>`, then `decision needed: <question>`. Before, `build-issue`, `draft-issue` and `outcome-framing` opened the block with `decision needed:`, and `draft-prd` passed `draft-design`'s on as it was.
- Answers arrive only through the `decisions` input: `<question> -> <answer> (<who answered>)` lines, where the last line for a question holds. It replaces `outcome-framing`'s `answers` and the `formal-model` input of `draft-design`, `draft-prd` and `draft-issue`, which are removed. `build-issue` reads an answer from `decisions` instead of waiting for an edit to the issue.
- The formal-model question's answer is a `decisions` line, such as `Generate a formal model of this design? -> no (the epic's design is agreed)`. `draft-prd` and `draft-issue` hand their `decisions` to `draft-design`.
- `build-up-spec`, `implement-issue`, `slice-spec` and `bug-intake` pass answers this way, so they keep working unchanged for you.

If you call these skills from your own orchestrator, stop passing `answers` and `formal-model`: append the answer to your `decisions` file and run the skill again.
