---
"katana-sdlc-skills": patch
---

- `build-issue` takes an optional `verification-map` and keeps the verification pack current in the PR. It updates the feature files the change touches, and adds a feature file and index row for each new user-facing feature even without a knowledge base. These go in their own commit before the final checks, and the report's Docs line lists them.
- `review-change` takes an optional `verification-map` and treats the pack as a standard. A changed user-facing surface whose coverage is missing, stale or weakened without an approving criterion, design decision or ADR raises an Important Standards finding.
- `implement-issue` now passes its `Verification:` line to `build-issue` and `review-change` as well as `verify-change`.
