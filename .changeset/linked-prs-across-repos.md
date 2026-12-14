---
"katana-sdlc-skills": patch
---

`implement-issue` now takes a work item that spans several code repos all the way to linked draft PRs, run from the factory repo:

- A fresh reviewer checks each changed repo against the shared standards and that repo's own conventions, then reviews all the diffs together, including every shared contract at the tested revisions. Each finding names the repo it belongs to and the revision it was reviewed at.
- Fixes go to the repo that owns each failure. All repos share one budget of three fix cycles, kept across sessions. A failure left in any repo withholds every PR of the item.
- It opens one draft PR per changed repo, plus a factory repo PR only when the product map changed. Each PR lists its sibling PRs, the tested revisions and the combined outcome, including any evidence gaps. With several PRs, each references the item without closing it. A single PR still closes it as before.

The atomic skills gain optional inputs for this, and single-repo calls are unchanged:

- `review-change` takes `handoff`, `participants` and `workspace`. Its ledger adds `Repo:` and `Revision:` to each finding only across repos, and `scripts/ledger.mjs stamp --handoff` checks the integrated report against the handed-off heads.
- `address-findings` takes `repo` and `checkout` to fix one owning repo's findings, from a checkout at or after the reviewed revision.
- `open-pr` takes `checkout` and `related`. `visual-pr` takes `checkout`, and its CLI takes `--checkout`.
- `issue-tracker`'s **PR link** gives non-closing link text for each tracker.

No action is needed.
