---
"katana-sdlc-skills": patch
---

- `verify-change` now uses a configured verification pack in `combined` and `e2e-only` evidence runs to exercise each user-visible criterion through its matching feature case (falling back to direct or scripted driving when unmatched) and to regression-check existing journeys whose entry points, source paths, or shared dependencies the diff touches. Criteria and `Feature: <feature-id>/<case-id>` regression rows stay in `## Evidence` so `open-pr` draft risk warnings surface every gap unchanged; repositories with no pack configured keep existing behavior, and an unreadable configured pack records a `gap` while falling back for criteria.
- `verify-change` rechecks with `previous-evidence` now rerun prior failures, gaps, and any case whose expectation, recipe, dependencies, relevant code, environment, or artifact changed or cannot be confirmed, while invariant-derived criteria cite property tests or scripted results instead of bounded model results alone.
- `implement-issue` now resolves `Verification:` and passes `verification-map` to `verify-change`, preserves any existing `Verification:` line when recording repo facts, and routes mapped `fail` rows through the existing three fix cycles before stopping prior to publication.
