# Fix rounds

Read this when a review round leaves an Important finding open, or reports one marked decision-needed.
[SKILL.md](SKILL.md)'s bindings and routing apply; `<review-change dir>` is where `review-change` is
deployed. A verification report with a failing check goes back to step 6 as in step 7, and the round's
`review-change` then reviews the fix.

**Decision-needed findings.** A finding marked decision-needed goes to step 5's gate as soon as a round
reports it, as a back to the gate ([design-gate.md](design-gate.md)). The finding itself stays open: the
next fix round's `address-findings` records it `escalated`, and the PR lists it with the choice that was
made.

**Fix rounds.** While an Important finding that is not decision-needed stays open, or a decision approved
at the gate has been built since the last review, run a fix round, at most three. Round `<n>`, from 1:

1. `address-findings` with `ledger` at `<run>/review-change-<n-1>.md`, `output` at
   `<run>/address-findings-<n>.md`, `issue` (inline), `adrs`, `checks`, and `standards`. Then confirm it
   changed only the implementer's columns with
   `node <review-change dir>/scripts/ledger.mjs check --before <run>/review-change-<n-1>.md --after <run>/address-findings-<n>.md --by implementer`;
   a failure stops the run, naming what the script names.
2. `verify-change` with `base` and `output` at `<run>/verify-change.md` (no `evidence` and no `criteria`
   needed), which step 6 and this round's review read.
3. `review-change` as in round 0, with `since` set to the commit the previous round reviewed, read from
   `<run>/review-change-<n-1>.commit`, `ledger` at `<run>/address-findings-<n>.md`, and `output` at
   `<run>/review-change-<n>.md`. Write the commit it reviewed to `<run>/review-change-<n>.commit`.

**Still open after round 3.** When Important findings stay open after the third round, take them to
step 5's gate as _reconsider the approach_ ([design-gate.md](design-gate.md#reconsider-the-approach)).
