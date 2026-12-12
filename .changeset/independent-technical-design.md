---
"katana-sdlc-skills": patch
---

`tech-design` lets an Engineer approve and save an issue or epic design without rescoring, slicing or writing code. Update `setup-katana-skills` and rerun it to install the flow on its own or with `build-up-spec` or `slice-spec`.

- `build-up-spec` uses the same design check as implementation. It asks about timing only when design work remains and timing is open. Call `draft-design` with `mode=triage` to get just the verdict and evidence.
- `implement-issue` rechecks saved designs and carries applicable approved ADR proposals into the build, including designs approved in a previous session.
