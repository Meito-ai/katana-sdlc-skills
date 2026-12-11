# Trivial changes

Applies on `ready: trivial` (`base` = branch base).

Run steps 3–4 (branch has no key), implement and commit, then verify and review once:
- `verify-change` (`base`, `output=<run>/verify-change.md`; omit `evidence`/`criteria`); fix and re-verify
  failures.
- One round of `review-change` (`output=<run>/review-change-0.md`; omit `issue`/`prd` so Spec is skipped).

If any Important finding remains or the change turns out to alter behaviour, stop and name `/build-up-spec`
or `/bug-intake`. Otherwise run step 9 without `closing-reference` and with
`triage-line: Trivial: <what changed and why it touches no behaviour>`.
