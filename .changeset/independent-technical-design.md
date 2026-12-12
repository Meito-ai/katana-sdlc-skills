---
"katana-sdlc-skills": patch
---

`tech-design` lets an Engineer approve and save an issue or epic design without rescoring, slicing or writing code. Update `setup-katana-skills` and rerun it to install the flow on its own or with `build-up-spec` or `slice-spec`.

- `build-up-spec` asks once whether to settle technical design now or leave it for an Engineer later. It respects an earlier choice.
- `implement-issue` rechecks saved designs and carries applicable approved ADR proposals into the build, including designs approved in a previous session.
