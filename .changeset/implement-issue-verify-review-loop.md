---
"katana-sdlc-skills": minor
---

`implement-issue` now verifies and reviews the change with katana's own atomic skills instead of
`code-review` from `mattpocock/skills`.

- **The order is build, docs, verify, review.** `verify-change` runs your `Checks:` (with `Mutation:`
  and e2e evidence when recorded), then `review-change` reviews on Spec, Standards, Correctness and
  Security. While Important findings stay open, up to three rounds of `address-findings`, verify and
  re-review follow, then a final verification with evidence.
- **It comes back to you at the design gate** when a finding needs a choice, and when Important
  findings outlast the third round, as _reconsider the approach_.
- **The PR lists every finding left open**, and the final report's evidence and gaps, on every code
  host. On GitHub, `visual-pr` runs on the PR once it is open.
- **A trivial change** gets the checks and one review round without the Spec axis. An Important
  finding left open stops it and names `/build-up-spec` or `/bug-intake`.
- **The ledgers and reports live in `<git-dir>/katana/<branch>/`**, never in the working tree.

**What you must do:** re-run `/setup-katana-skills`, which installs `verify-change`, `review-change`
and `address-findings`. Until they are installed, `implement-issue` stops on its first step and names
the missing one. `engineering/code-review` is no longer installed for it; an entry you already have
stays.
