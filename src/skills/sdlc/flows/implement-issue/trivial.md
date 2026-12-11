# Trivial changes

Read this when `check-ready` reports `ready: trivial`. [SKILL.md](SKILL.md)'s bindings and routing
apply, with `base` set to the branch's base.

Take steps 3 and 4 with a branch that has no key, make the change and commit it. Then verify and review
it once:

- Run `verify-change` with `base` and `output` at `<run>/verify-change.md` (without `evidence` or
  `criteria`). A failing check is fixed, committed and verified again.
- Run one round of `review-change` as step 8's round 0 does, without `issue` or `prd` (so it skips the
  Spec axis), with `output` at `<run>/review-change-0.md`.

When an Important finding is open after that round, the change was not trivial: stop and name
`/build-up-spec` or `/bug-intake`. Otherwise open the PR as in step 9, without `closing-reference`, and
with `triage-line` set to `Trivial: <what changed, and why it touches no behaviour>`. When the change
turns out to touch behaviour before then, stop the same way.
