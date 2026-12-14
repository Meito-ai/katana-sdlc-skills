---
"katana-sdlc-skills": patch
---

`implement-issue` now updates the factory repo's product map and verifies the combined product when one work item spans several code repos:

- After every target repo's checks pass, it updates the map once, against all their diffs together, in a map-only commit on the item's branch in the factory repo. When no mapped feature changed, the factory repo gets no commit and no branch.
- A fresh sub-agent then verifies the combined product at exactly the handed-off revisions, as an independent worker would. A journey that fails across repos blocks publication even when every repo passed its own checks, and an unavailable dependency becomes a named evidence gap.
- `build-issue` takes an optional `code-diffs` input for this map-only run. Its new `scripts/code-diffs.mjs` qualifies each changed file as `<repo>:<path>` and lists the map features those files touch.
- `verify-change` takes an optional `handoff` for an integrated `e2e-only` run from a factory checkout at the map's candidate. It compares the map at its own base and candidate, selects journeys from both versions by every repo's diff, and pins each repo at its handed-off revision. Its report lists each tested revision. On a recheck it reruns the journeys whose code, dependency or map revisions changed.
- `verify-change`'s `scripts/handoff.mjs` adds the map's base and candidate to the build handoff. Its new `resolve` command checks a handoff against another worker's own checkouts and commands, then prints the `participants` lines for that worker.

Single-repo runs are unchanged. No action is needed.
