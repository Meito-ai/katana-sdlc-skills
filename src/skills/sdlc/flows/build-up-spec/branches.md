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
- **UI design**: does the feature change what a person sees or operates, and is a design for it
  settled? The answer is `settled (<link>)` (the design exists: its link is in the decisions line, which the drafts cite as a source),
  `needed` (a designer still has to produce it) or `none` (nothing visible changes). Written to the
  decisions file as `Does this need a UI design? -> <answer>`. `needed` labels the item `needs-ui-design`
  (step 5's label plan), which stops the build but not the slicing; only a designer removes it.
- **Level**, asked last: _can one fresh agent session finish it end to end and verify it?_ More than
  one slice that demos alone, decisions across several seams, or more work than a session holds make an
  epic.
