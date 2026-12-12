# Grilling branches

Resolve the timing question in [deferred.md](deferred.md) in round 1 before engineering
questions. Cover the applicable branches, settling **Level** last:

- **Beneficiary & measure**: who gains; which KPI, DORA metric, fitness function, or obligation moves, and
  baseline.
- **Scope boundary**: rejected items go to `Out of scope`.
- **Rollout**: user migrations/installs/reruns and interim breakage, checked against KB release/compatibility
  rules.
- **Interfaces**: modules, types, contracts touched (skip when design is deferred).
- **Formal model** (concurrency, distributed state, protocol, or complex state machine; skip if deferred):
  ask once as `Generate a formal model of this design?` (default tool: TLA+).
- **UI design**: record `Does this need a UI design? -> <settled (<link>) | needed | none>` (`settled`
  cites link; `needed` adds `needs-ui-design` in step 5, blocking build but not slicing until a designer
  removes it).
- **Level** (last): can one fresh agent session finish and verify end to end? Multiple demoable slices,
  multi-seam decisions, or >1 session -> **epic**.
