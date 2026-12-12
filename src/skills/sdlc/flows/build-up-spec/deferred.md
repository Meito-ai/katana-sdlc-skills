# When to settle technical design

Use the responsibility the person explicitly takes for this item. Never infer it from their idea.
Honor an explicit choice in the request or a settled answer in `decisions` without asking again.
A person choosing to settle the design acts as Engineer or delegate. Keep an already approved,
unchanged design when refining a spec. A design placeholder alone is not an approved choice.

For an open decision, do this in grilling round 1, before Interfaces or Formal model:

- **Product Owner (PO) or Product Designer (PD)**: defer to an Engineer. Ask only about the
  product, including required UX. Do not ask technical questions.
- **Engineer or delegate**: ask once, “Settle technical design now or leave it for later?”
- **Unknown role**: ask once, “Are you settling technical design as the Engineer now, handing it
  to an Engineer, or leaving it for implementation?” Holding multiple roles is fine.

Record `When to settle technical design? -> <now|later> (<who answered>)` in `decisions`.
A provisional choice still needs confirmation. Both handoff and implementation mean later.
Ask about UX independently. Decide issue versus epic last.

- **Now**: cover Interfaces and any formal model question. Resolve open technical choices
  before publication. Include applicable proposed ADRs in the preview.
- **Later**: skip Interfaces, technical rollout and formal modelling. Keep product rollout
  questions. Pass `deferred=yes` without `design` to `draft-spec`. Preserve accepted requirements.
  Publish design placeholders and `needs-tech-design` instead of `ready-for-agent`.

After publishing a deferred item suggest `/tech-design <id>` for a separate design session.
If missing, point to `/setup-katana-skills` to add it. This does not block spec publication.
An issue can instead settle design during `/implement-issue <id>` once the spec, required UX
and blockers are clear. For an epic, explain that design must precede slicing, even if the
author originally expected to defer until implementation. Do not start either flow here.
