---
"katana-sdlc-skills": minor
---

`implement-issue` now runs from design approval to an open PR without asking you about implementation choices; only a change of repository scope still comes back to you. You decide at the spec and design gates; the PR is where you validate the result.

- `address-findings` no longer escalates a decision-needed finding. It decides the choice by the nearest settled criterion, ADR, standard or prior art, fixes or answers the finding, and records `F<n>: <question> -> <choice>, per <rule> (implementer)` in its reason. The ledger script accepts that as settled. Only a fix it cannot make is escalated. If you call `address-findings` from your own orchestrator, expect decided findings where you used to get escalations.
- A `build-issue` `decision needed` is decided the same way, and `build-issue` records the answer as a `Decided: <question> -> <answer> (implementer)` commit trailer. An implementer answer never replaces one a person gave: a build that cannot follow an approved decision stops instead.
- `open-pr` lists every implementer decision with the settled decisions and the rule it followed. They are facts of the change, not questions.
- `review-change` marks a finding `Decision needed: no` when its fix follows by direct analogy from a criterion, accepted ADR or standard, and names that rule.
- `draft-spec` lists every entry path of a failure-case (EARS *Unwanted*) criterion, such as setup, reconfigure, refresh, retry or resume. It covers each path or puts it under Out of scope, so a gap becomes a question at the spec gate.
- `(implementer)` is a new answerer in `decisions`. The go-ahead rules in `check-ready`, `bug-intake` and `draft-spec` still reject it, as they reject any agent.
