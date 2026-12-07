# Grilling branches

Read this in step 4: the design tree must reach each of these branches.

- **Beneficiary and measure**: who gains, which KPI, DORA metric, fitness function or obligation
  moves, and from what baseline.
- **Scope boundary**: what the user turns down goes in `Out of scope`.
- **Rollout**: what existing users must change, install, migrate or rerun once this ships, and what
  breaks until they do, settled against the release or compatibility rules the knowledge base states.
- **Interfaces**: the modules, types and contracts touched. When design is deferred, skip it.
- **Formal model**, for concurrency, distributed state, a protocol or a state machine tests can't
  cover well: ask once, in these words: `Generate a formal model of this design?` The tool is
  `draft-design`'s default, TLA+.
- **Level**, asked last: _can one fresh agent session finish it end to end and verify it?_ More than
  one slice that demos alone, decisions across several seams, or more work than a session holds make an
  epic.
