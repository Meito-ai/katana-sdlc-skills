# Grilling branches

Clarify the product questions even when no technical design is needed. Follow
[deferred.md](deferred.md) before any design timing or technical question; `draft-design` owns all
design questions. Settle **Level** last.

- **Beneficiary & measure**: who gains; which KPI, DORA metric, fitness function, or obligation moves, and
  baseline.
- **Scope boundary**: rejected ideas go to `Out of scope` only — never file a separate tracker item from
  a "yes" to a scoping question. Offer a separate tracker item for a rejected idea only as its own explicit
  question in [interview.md](interview.md) format, and write it only on a yes.
- **Recovery walk** (before design): for each wait, timeout, retry limit, failure, interruption or
  handoff the requirements raise, settle who can continue, what they do, where they re-enter and what
  work or budget carries over, or that the outcome is terminal. Probe a later request after success, a
  changed external state (someone else's commit or edit: rerun checks and evidence from before it), a missing or interrupted
  session and an exhausted budget. Tell an automatic retry, a resumed run and a fresh request apart,
  each with its own budget rule; recovery must work without the original caller or
  local state and keep other contributors' work. Each path becomes a requirement or an `Out of scope`
  line; ask each unsettled one with a recommendation.
- **Rollout**: user migrations/installs/reruns and interim breakage, checked against KB release/compatibility
  rules.
- **UI design**: record `Does this need a UI design? -> <settled (<link>) | needed | none>` (`settled`
  cites link; `needed` adds `needs-ui-design` in step 5, blocking build but not slicing until a designer
  removes it).
- **Level** (last): can one fresh agent session finish and verify end to end? Multiple demoable slices,
  multi-seam decisions, or >1 session -> **epic**.
