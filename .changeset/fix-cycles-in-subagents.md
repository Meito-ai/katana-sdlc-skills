---
"katana-sdlc-skills": patch
---

- `implement-issue` runs each fix cycle, in every repo of the work item, and each eval failure's diagnosis in a fresh subagent, so long review rounds no longer fill the session's context. Each fix is checked with the single-test command your `Checks:` line names, and the full Checks run once per cycle.
- `address-findings` checks each fix with the specs that cover the files it touched, using the `checks` you pass.
