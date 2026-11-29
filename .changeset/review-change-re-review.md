---
"katana-sdlc-skills": patch
---

`review-change` can now re-review. Pass `since` (the commit the previous round ran on) and `ledger`
(the previous ledger, with the implementer's `Status` and `Reason` filled in).

- **Only what changed**: it reviews `git diff <since>..HEAD` plus the ledger, never reports a finding
  already in it, and names the class of a bug rather than one line.
- **Closes only what holds up**: a `fixed` finding closes only if the diff shows the fix, an `answered`
  one only if a validator accepts the reason. A finding with no status, or `escalated`, stays open.
- **`blocked: since is not in history`** when `since` is not an ancestor of the current commit, and
  `blocked: missing ledger` when `since` comes without one, and `blocked: malformed ledger` when the script rejects it.
- **New ledger check**: `ledger.mjs check --before <ledger> --after <ledger> --by review|implementer`
  fails, naming the finding, when a verdict, a round or any other column its author does not own
  changed, or when a finding went missing. Run it with `--by implementer` on the implementer's edit.
