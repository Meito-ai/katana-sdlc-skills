---
"katana-sdlc-skills": minor
---

A review's verdict and a PR's description are now outputs a stage can use without reading findings or calling `gh`.

- `review-change`: the ledger it writes opens with an `Outcome:` line under its marker, computed by the script: `decision needed` when an open finding needs a decision, otherwise `revision needed` when an open `Important` finding remains, otherwise `accepted`. Route on that line instead of deriving it from each finding.
- `review-change` and `address-findings` now end `blocked: malformed ledger` when the `Outcome:` line disagrees with the findings. A ledger written before this release has no such line and is still accepted; `address-findings` adds it to the ledger it writes.
- `open-pr`: new optional input `describe-only` (`yes` or `no`, default `no`). With `yes` it writes the description to `output`, pushes nothing, opens no PR and ends `done: <output>`, on a machine without `gh` or `glab`.
- `visual-pr`: new optional port `output`. With it the block goes into that file, stamped with local `HEAD`, and no PR is read or changed; the CLI is `write --output <path>`. Without it, nothing changes.

If you read a ledger yourself, `Outcome:` now sits between the marker and the first `## F` block.
