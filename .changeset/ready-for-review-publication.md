---
"katana-sdlc-skills": minor
---

- `implement-issue` now opens a verified PR ready for review when the review accepts it and no required evidence is missing. One decision covers the whole publication: a single PR, a trivial change, every linked PR of a work item across repos and the home repo's map PR. An evidence gap keeps the whole set in draft with each gap named. A failed check or a blocking finding still withholds every PR.
- `open-pr` refreshes a known PR when you pass its URL as `pr`, the head its branch should hold as `expected-head`, and optionally a `deadline`. Before each write (the push, the description and the visual block) its new `scripts/guard.mjs` confirms the PR belongs to `origin`, is still open on this branch, and that it and `origin`'s branch are at the expected head in time. If any of these fails, the run ends `blocked: refresh withheld on <url>: <reason>`. A refresh keeps the PR's review status: it never turns a ready PR back into a draft, never opens a replacement PR and never recreates a deleted branch.
- `open-pr` now settles the code host, its CLI and any open PR before it pushes. On GitHub it requires `visual-pr` and ends `blocked: missing visual-pr` before any push when it is missing. A failed visual refresh now ends `blocked: visual-pr on <url>: <reason>`. GitLab merge requests and `describe-only` work as before.
- `setup-katana-skills` brings `visual-pr` with `implement-issue` or `open-pr` when `origin` is on GitHub. Rerun setup after upgrading so it installs `visual-pr` before your next GitHub PR.
