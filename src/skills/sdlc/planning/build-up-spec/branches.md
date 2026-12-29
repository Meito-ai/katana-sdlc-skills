# Grilling branches

Clarify the product questions even when no technical design is needed. Follow
[deferred.md](deferred.md) before any design timing or technical question; `tech-design` owns
significant technical design questions. Settle **Level** after every other branch.

- **Beneficiary & measure**: who gains; which KPI, DORA metric, fitness function, or obligation
  moves, and baseline.
- **Scope boundary**: rejected ideas go to `Out of scope` only — never file a separate tracker item
  from a "yes" to a scoping question. Offer a separate tracker item for a rejected idea only as its
  own explicit question in [interview.md](interview.md) format, and write it only on a yes.
- **Recovery walk** (before design): for each wait, timeout, retry limit, failure, interruption, or
  handoff the requirements raise, settle who can continue, what they do, where they re-enter, and
  what carries over, or that the outcome is terminal. Each path becomes a requirement or an
  `Out of scope` line; ask each unsettled one with a recommendation.
- **Rollout**: user migrations/installs/reruns and interim breakage, checked against knowledge-base
  release/compatibility rules.
- **UI design**: settle UX timing independently of technical design per [ux-design.md](ux-design.md)
  (four paths when `ux-design` is installed; manual `settled (<link>)`, `needed`, or `none` when
  absent). Deferred or unapproved UX adds `needs-ui-design` in step 5, blocking build (not slicing)
  until a designer removes it.
- **Level**: one independently valuable outcome is an **issue**, whatever its size; more than one is an
  **epic**. `implement-issue` divides large work itself.
