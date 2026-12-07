---
"katana-sdlc-skills": minor
---

`outcome-framing`, `draft-design`, `draft-prd` and `draft-issue` now return a `decision needed` as three lines, with the result line last, and take every answer through `decisions`. An orchestrator reads the result from the last line of the reply and hands each answer back the same way.

- The reply ends with `Options: <A> | <B>`, then `Recommendation: <option> - <why>`, then `decision needed: <question>`. Before, `draft-issue` and `outcome-framing` opened the block with `decision needed:` and ended it with `Recommendation:`, and `draft-prd` passed `draft-design`'s on as it was.
- `outcome-framing`: the `answers` input is removed. Pass `decisions`, a file of `<question> -> <answer> (<who answered>)` lines, where the last line for a question holds.
- `draft-design`, `draft-prd` and `draft-issue`: the `formal-model` input is removed. Answer the formal-model question with a `decisions` line such as `Generate a formal model of this design? -> no (the epic's design is agreed)`. `draft-prd` and `draft-issue` hand their `decisions` on to `draft-design`.
- `build-up-spec`, `implement-issue`, `slice-spec` and `bug-intake` pass answers this way, so they keep working unchanged for you.

If you call these skills from your own orchestrator, stop passing `answers` and `formal-model`: append the answer to your `decisions` file and run the skill again.
