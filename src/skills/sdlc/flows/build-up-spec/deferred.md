# When to settle technical design

## Check whether any decision is open

Once requirements are settled, run `triage-tech-design`. Pass `item`
(scope, expected behaviours, existing design and labels), `decisions`, and any `level`,
`area-notes`, `prd`, accepted `adrs` and `label-map`. Recheck after a material scope or
criteria change. Ask about UX independently and decide issue versus epic last.

- **Blocked**: report the reason and stop. Missing product detail goes back to grilling.
- **`verdict: settled`**: show the evidence in the preview. Skip timing, Interfaces, technical
  rollout, formal modelling and design approval. Use the report as `design-context`
  for `draft-spec`. Keep existing test coverage and approved decisions. Add no
  design placeholders or `needs-tech-design`. Continue to the spec gate.
- **`verdict: needed`**: explain the specific gap, then resolve timing below.

## Ask only when design is needed

Honor an explicit timing choice in the request or a settled answer in `decisions`. Otherwise
ask once before engineering questions. Do not ask for a name or role or infer timing from one.

> Do you want to settle the technical design now or leave it for an Engineer later?

Record `When to settle technical design? -> <now|later> (<who answered>)` in `decisions`.
Use `user` for attribution if no name is available. A provisional choice still needs
confirmation. Both handoff and implementation mean later.

- **Now**: cover Interfaces and any applicable formal model question. After confirming the
  level, draft as below. Choosing now only starts the discussion.
- **Later**: skip technical questions and modelling. Keep product rollout questions.
  Pass `deferred=yes` to `draft-spec`. Preserve accepted requirements. Publish design
  placeholders and `needs-tech-design` instead of `ready-for-agent`.

## Draft only for needed design chosen now

Run `draft-design` with `item` (numbered requirements and any prior design), `level`,
`gaps` (the assessment), `decisions` and available `prd`, `area-notes`, `adrs`, `tool`
(from `Formal model:`). With a yes model answer pass `model=<tmp>/model/`.
On `decision needed` return to grilling, record the formal model answer and rerun.
On `blocked` stop. Show the draft, test coverage, proposed ADRs, model results and open
choices. Resolve choices with the Engineer or delegate in grilling, append answers to
`decisions` and redraft. Resolve any counterexamples before approval. Require explicit
Engineer approval of the final draft in grilling before using it as `design-context`.
A material edit invalidates that approval. Reassess the change before publication.

## After deferral

After publishing a deferred item suggest `/tech-design <id>` for a separate design session.
If missing, point to `/setup-katana-skills` to add it. This does not block spec publication.
An issue can instead settle design during `/implement-issue <id>` once the spec, required UX
and blockers are clear. For an epic, explain that design must precede slicing, even if the
author originally expected to defer until implementation. Do not start either flow here.
