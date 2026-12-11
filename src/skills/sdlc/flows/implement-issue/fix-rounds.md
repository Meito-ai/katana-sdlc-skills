# Fix rounds

Applies when a review round leaves an Important finding open or reports a decision-needed finding.
[SKILL.md](SKILL.md) bindings apply (`<review-change dir>` is where `review-change` is deployed); failing
verification returns to step 6 as in step 7.

- **Decision-needed findings**: send immediately to [design-gate.md](design-gate.md#back-to-the-gate). The
  finding stays open; next round's `address-findings` marks it `escalated` and the PR records the choice.
- **Fix rounds** (max 3, `<n>` from 1, while non-decision-needed Important findings stay open or a gate
  decision was built since last review):
  1. Run `address-findings` (`ledger=<run>/review-change-<n-1>.md`, `output=<run>/address-findings-<n>.md`,
     `issue`, `adrs`, `checks`, `standards`), then verify ownership (stop on failure):
     ```bash
     node <review-change dir>/scripts/ledger.mjs check --before <run>/review-change-<n-1>.md --after <run>/address-findings-<n>.md --by implementer
     ```
  2. Run `verify-change` (`base`, `output=<run>/verify-change.md`; omit `evidence`/`criteria`).
  3. Run `review-change` as in round 0 with `since` from `<run>/review-change-<n-1>.commit`,
     `ledger=<run>/address-findings-<n>.md`, `output=<run>/review-change-<n>.md`; save reviewed SHA to
     `<run>/review-change-<n>.commit`.
- **After round 3**: open Important findings go to [design-gate.md](design-gate.md#reconsider-the-approach).
