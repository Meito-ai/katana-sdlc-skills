---
"katana-sdlc-skills": patch
---

- `survey-area` takes an optional `verification-map`. Its area notes gain a `## Verification map` section that cites the relevant feature IDs, entry points and testing seams.
- `reproduce-bug` takes an optional `verification-map`. It reproduces through the matching mapped journey and, after teardown, reports the result or the exact blocker.
- `intake`, `build-up-spec`, `bug-intake`, `slice-spec` and `tech-design` read the `Verification:` line and pass it to `survey-area` and `reproduce-bug`. When the line is unset or `none`, they run as before.
