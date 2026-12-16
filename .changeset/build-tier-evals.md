---
"katana-sdlc-skills": minor
---

- `check-ready` now applies the one-session test to issues as well as epics. An issue that spans several separate areas, seams or criteria groups ends `blocked: slice first (<what makes it too big>)`, and an epic's `slice first` names its reason the same way. An issue whose criteria sit at one seam stays `ready: issue`. `implement-issue` reports the reason and points to `/slice-spec <id>` for an issue as for an epic.
- `implement-issue` runs the changed evals before the first review. With `E2E:` configured, the implementer's own `verify-change` call collects evidence, so the scenarios a change adds or edits and those of changed skills run at hand-off. A failing scenario reruns the build, a budget block is a `gap` naming the plan's estimate, and the verifier receives that report as `previous-evidence`. Regression-only scenarios wait for the epic-end run or your request.
- `implement-issue` runs each fix cycle's `address-findings`, and each eval-failure diagnosis, in a fresh subagent that returns only its result line, commit SHAs and ledger path, or one `skill defect | grader defect | flake` line per failure. Each fix is checked with the single-test command; the full Checks run once per cycle.
- `address-findings` checks a fix with the specs that cover the touched files; the full checks run once, after the pass.
