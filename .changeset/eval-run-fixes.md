---
"katana-sdlc-skills": patch
---

- `review-change` no longer ends `blocked: needs sub-agents` when the harness caps how many sub-agents run at once. It launches reviewers and validators in batches up to that limit and blocks only when it cannot start any. Its coverage report now names what each axis examined: criteria by number, each standards file and rule, the code paths, and the entry points and trust boundaries, each section with its own `Gaps:` line, and the reply repeats its `Validator dispatches:` line.
- `verify-behavior` names what selected each affected map journey (the touched file, entry point or dependency), not just a category. A source that only concerns the same area, without naming a weakened map expectation, no longer leaves it undetermined: the base expectation is kept and checked.
- `address-findings` runs a fix's checks on the uncommitted change and commits only when they pass.
- `assess-pr` takes actionable findings only from failing checks, bot feedback and the merge state. It never reviews the code itself.
- `build-issue` runs only its `checks` input as checks, never a `Checks:` line found in a shared standards file.
- `open-pr` writes nothing when it blocks in step 1.
- `maintain-verification-map` passes the absolute participant lines from its plan to every later step, so a recheck run from the candidate worktree still finds the code repos. A live pass that finds a failing case still runs `confirm` before its report, and a suspected regression counts only when that full live pass observed it.
