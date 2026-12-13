---
"katana-sdlc-skills": patch
---

The skills before and after the build now take an optional `verification-map` input. When a repo's `Verification:` line is unset or `none`, nothing changes.

- `build-issue` keeps the verification pack current in the PR. It updates the feature files the change touches, adds a feature file and index row for each new user-facing feature even without a knowledge base, and commits them in their own commit before the final checks. The report's Docs line lists them.
- `review-change` treats the pack as a standard. A changed user-facing surface whose coverage is missing, stale or weakened without an approving criterion or decision raises an Important Standards finding.
- `survey-area` area notes gain a `## Verification map` section that cites the relevant feature IDs, entry points and testing seams.
- `reproduce-bug` reproduces through the matching mapped journey and reports the result, or the exact blocker, after teardown.
- `intake`, `build-up-spec`, `bug-intake`, `slice-spec` and `tech-design` resolve `Verification:` and pass it to `survey-area` and `reproduce-bug`. `implement-issue` also passes it to `build-issue` and `review-change`.
