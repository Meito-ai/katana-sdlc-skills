# When to settle technical design

## Check whether any decision is open

Once the intended behaviour is clear, run `draft-design` with `mode=triage`. Pass `item`
(scope, expected behaviours, existing design and labels), `decisions`, and any `level`,
`area-notes`, `prd`, accepted `adrs` and `label-map`. Recheck after a material scope or
criteria change. Ask about UX independently and decide issue versus epic last.

- **Blocked**: report the reason and stop. Missing product detail goes back to grilling.
- **Design: settled**: show the evidence in the preview. Skip timing, Interfaces, technical
  rollout, formal modelling and design approval. Pass `deferred=no` and the usual `design`
  directory to `draft-spec`. Keep existing test coverage and approved decisions. Add no
  design placeholders or `needs-tech-design`. Continue to the spec gate.
- **Design: needed**: explain the specific gap, then resolve timing below.

## Ask only when design is needed

Honor an explicit timing choice in the request or a settled answer in `decisions`. Otherwise
ask once before engineering questions. Do not ask for a name or role or infer timing from one.

> Do you want to settle the technical design now or leave it for an Engineer later?

Record `When to settle technical design? -> <now|later> (<who answered>)` in `decisions`.
Use `user` for attribution if no name is available. A provisional choice still needs
confirmation. Both handoff and implementation mean later.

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
