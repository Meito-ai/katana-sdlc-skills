# Grilling branches

Clarify the product questions even when no technical design is needed. Follow
[deferred.md](deferred.md) before any design timing or technical question; `draft-design` owns all
design questions. Settle **Level** last.

- **Beneficiary & measure**: who gains; which KPI, DORA metric, fitness function, or obligation moves, and
  baseline.
- **Scope boundary**: rejected ideas go to `Out of scope` only — never file a separate tracker item from
  a "yes" to a scoping question. Offer a separate tracker item for a rejected idea only as its own explicit
  question in a grilling round (numbered, with options and a recommendation worded so "yes" accepts), and
  write it only on a yes.
- **Rollout**: user migrations/installs/reruns and interim breakage, checked against KB release/compatibility
  rules.
- **UI design**: record `Does this need a UI design? -> <settled (<link>) | needed | none>` (`settled`
  cites link; `needed` adds `needs-ui-design` in step 5, blocking build but not slicing until a designer
  removes it).
- **Level** (last): can one fresh agent session finish and verify end to end? Multiple demoable slices,
  multi-seam decisions, or >1 session -> **epic**.
