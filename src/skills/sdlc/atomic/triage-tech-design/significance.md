# Significance

When `adr-conventions` defines which decisions are significant or need an ADR, judge by it
instead of the default rubric, and name its criterion in a few words without a colon. Even
when those repository rules classify an order-sensitive, retry, interruption or
concurrent-change choice as routine, still identify the affected operations and the
interaction risk.
Otherwise a choice is significant when it meets a line of the default rubric:

- `new pattern`: a new pattern, library or module boundary.
- `reversal`: a reversal of an accepted ADR.
- `alternatives`: several defensible alternatives.
- `lasting`: consequences that outlive the authors or are hard to reverse.
- `cross-module`: an effect on more than one team or module.
- `contested`: a trade-off the team will be tempted to revisit.
- `constraining`: a commitment that constrains future options.
- `coupling`: a strong integration added or tightened across a distance in a volatile (core) area.
- `state interaction`: ordering, interruption, retries or concurrent changes across operations
  can affect correctness and no approved decision settles the behaviour.

Every other choice is routine — including transitions that follow settled behaviour. Give its reason:

- `existing pattern`: it follows prior art in the code, even when it adds an interface, such as
  a new endpoint shaped like its neighbours or a regression assertion at an existing seam.
  Name the prior art.
- `accepted ADR`: an accepted ADR, an approved proposal awaiting its ADR commit or a person's
  answer in `decisions` decides it, unless the evidence has changed.
- `local and reversible`: it stays inside one module and a later change can undo it cheaply.

A decision that conflicts with code or an accepted ADR is open again. Neither item size, the
author's role nor a timing preference makes a decision significant.
