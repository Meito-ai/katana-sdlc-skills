# When to settle technical design

## Check whether any decision is significant

Once requirements are settled, run `triage-tech-design`. Pass `item`
(scope, expected behaviours, existing design and labels), `decisions`, and any `level`,
`area-notes`, `prd`, accepted `adrs`, `adr-conventions` (if the repo keeps ADRs) and `label-map`.
Recheck after a material scope or criteria change. Ask about UX independently and decide issue
versus epic last.

- **Blocked**: report the reason and stop. Missing product detail goes back to grilling.
- **`verdict: routine`**: draft the design without asking. Skip the timing question, technical
  questions and design approval. In step 5 pass `design=<tmp>/design/` to `draft-spec`. On its
  formal-model `decision needed`, ask in grilling, record the answer and rerun. If
  `<tmp>/design/design.md` proposes an ADR for a decision absent from `routine-choices`, triage
  missed a significant decision: handle it as `significant` below. Otherwise the preview shows each interface and seam as agent-chosen with
  its prior art, and any open choice with its recommendation, which publishing adopts. Add no
  `needs-tech-design`. Continue to the spec gate.
- **`verdict: significant`**: explain each significant decision and the rubric line it meets,
  then resolve timing below.

## Ask only when a decision is significant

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

## Draft a significant design chosen now

Run `draft-design` with `item` (numbered requirements and any prior design), `level`,
`gaps` (the assessment), `decisions` and available `prd`, `area-notes`, `adrs`, `tool`
(from `Formal model:`). With a yes model answer pass `model=<tmp>/model/`.
On `decision needed` return to grilling, record the formal model answer and rerun.
On `blocked` stop. Show the draft, `## Alternatives` (with recommendation, when present), `## Coupling`,
test coverage, proposed ADRs, model results and open choices. Resolve choices with the Engineer or
delegate in grilling, append answers (recording rejected alternatives) to `decisions` and redraft so the
chosen design becomes the draft and rejected alternatives appear as alternatives considered in
`## Proposed ADRs`. Resolve any counterexamples before approval. Require explicit Engineer approval of
the final draft in grilling before using it as `design-context`.
A material edit invalidates that approval. Reassess the change before publication.

## After deferral

After publishing a deferred item suggest `/tech-design <id>` for a separate design session.
If missing, point to `/setup-katana-skills` to add it. This does not block spec publication.
An issue can instead settle design during `/implement-issue <id>` once the spec, required UX
and blockers are clear. For an epic, explain that design must precede slicing, even if the
author originally expected to defer until implementation. Do not start either flow here.
