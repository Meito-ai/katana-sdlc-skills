# When to settle technical design

Skip the timing question if an approved design still fits the spec. Honor an explicit
timing choice in the request or a settled answer in `decisions` without asking again.

If timing is open, ask once in grilling round 1 before any engineering questions.
Use the same question for everyone. Do not ask for a name or role or infer timing from one.

> Do you want to settle the technical design now or leave it for an Engineer later?

Record `When to settle technical design? -> <now|later> (<who answered>)` in `decisions`.
Use `user` for attribution if no name is available. A provisional choice still needs
confirmation. Both handoff and implementation mean later. Ask about UX independently.
Decide issue versus epic last.

- **Now**: cover Interfaces and any formal model question. Include applicable proposed ADRs
  in the preview. An Engineer or delegate approves the technical choices before publication.
  Choosing now only starts the discussion.
- **Later**: skip Interfaces, technical rollout and formal modelling. Keep product rollout
  questions. Pass `deferred=yes` without `design` to `draft-spec`. Preserve accepted requirements.
  Publish design placeholders and `needs-tech-design` instead of `ready-for-agent`.

After publishing a deferred item suggest `/tech-design <id>` for a separate design session.
If missing, point to `/setup-katana-skills` to add it. This does not block spec publication.
An issue can instead settle design during `/implement-issue <id>` once the spec, required UX
and blockers are clear. For an epic, explain that design must precede slicing, even if the
author originally expected to defer until implementation. Do not start either flow here.
