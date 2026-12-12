# Grilling branches

Clarify the product questions even when no technical design is needed. Follow
[deferred.md](deferred.md) before engineering questions. Settle **Level** last.

- **Beneficiary & measure**: who gains; which KPI, DORA metric, fitness function, or obligation moves, and
  baseline.
- **Scope boundary**: rejected items go to `Out of scope`.
- **Rollout**: user migrations/installs/reruns and interim breakage, checked against KB release/compatibility
  rules.
- **Interfaces** (design needed now only): modules, types, contracts touched.
- **Formal model** (design needed now only, for concurrency, distributed state, a protocol or complex state machine):
  ask once as `Generate a formal model of this design?` (default tool: TLA+).
- **UI design**: record `Does this need a UI design? -> <settled (<link>) | needed | none>` (`settled`
  cites link; `needed` adds `needs-ui-design` in step 5, blocking build but not slicing until a designer
  removes it).
- **Level** (last): can one fresh agent session finish and verify end to end? Multiple demoable slices,
  multi-seam decisions, or >1 session -> **epic**.
