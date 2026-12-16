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
  formal-model `decision needed`, ask in [interview.md](interview.md) format, record the answer in
  `decisions` and rerun. If `<tmp>/design/design.md` proposes an ADR for a decision absent from
  `routine-choices` or contains any `open:` row in `## Artifact lifecycle`, triage missed a gap:
  handle it as `significant` below (resolve timing; if settling now, run the design round and
  approval gate). Otherwise the preview shows `## Artifact lifecycle` with the agent's answers
  alongside each interface and seam as agent-chosen with its prior art, and any open choice with
  its recommendation, which publishing adopts. Add no `needs-tech-design`. Continue to the spec gate.
- **`verdict: significant`**: explain each significant decision and the rubric line it meets,
  then resolve timing below.

## Ask only when a decision is significant

Honor an explicit timing choice in the request or a settled answer in `decisions`. Otherwise
ask once before engineering questions. Do not ask for a name or role or infer timing from one.

> Do you want to settle the technical design now or leave it for an Engineer later?

Record `When to settle technical design? -> <now|later> (<who answered>)` in `decisions`.
Use `user` for attribution if no name is available. A provisional choice still needs
confirmation. Both handoff and implementation mean later.

- **Now**: after confirming the level, run `draft-design` first — before asking any engineering
  question — and resolve its design round below. Choosing now only starts the discussion.
- **Later**: skip technical questions and modelling. Keep product rollout questions.
  Pass `deferred=yes` to `draft-spec`. Preserve accepted requirements. Publish design
  placeholders and `needs-tech-design` instead of `ready-for-agent`.

## Draft a significant design chosen now

Run `draft-design` first, before asking any engineering question, with `item` (numbered requirements
and any prior design), `level`, `gaps` (the assessment), `decisions` and available `prd`,
`area-notes`, `adrs`, `workspace`, `tool` (from `Formal model:`). With a yes model answer pass
`model=<tmp>/model/`.

- **`decision needed` (formal model)**: `draft-design` raises it only when a model is necessary; ask it
  in [interview.md](interview.md) format, record the answer in
  `decisions`, and rerun `draft-design`.
- **`blocked`**: stop and report.
- **`done`**: show the draft (`## Key interfaces` or epic `## Implementation decisions`,
  `## Coupling`, `## Artifact lifecycle`, `## Alternatives` with recommendation when present,
  `## Testing seams`, `## Rollout`, `## Proposed ADRs`, and model results) alongside the **design
  round**.

`draft-design`'s `## Open choices` plus every `open:` row in `## Artifact lifecycle` form the
**design round**, asked in [interview.md](interview.md) format, continuing the session's `Q` numbers.
Ask no design question outside that round.

After answers from the Engineer or delegate in grilling, append them to `decisions` (recording
rejected alternatives) and rerun `draft-design` so the chosen design becomes the draft and rejected
alternatives appear as alternatives considered in `## Proposed ADRs`. If redrafting produces any new
open choice or `open:` row in `## Artifact lifecycle`, ask it in another design round and redraft
again.

Number each draft shown `r1`, `r2`, …; from `r2` on, list what changed since the last one shown.
Require the Engineer's explicit yes to `Approve design revision r<n>?`, asked as its own question for
the latest revision — with **no `open:` row in `## Artifact lifecycle`**, **no unresolved open
choice**, and every model counterexample resolved — and record
`Approve design revision r<n>? -> yes (<who answered>)` before using it as `design-context`. An answer
to any other question, `Yes to all` included, approves nothing. Never publish while an `open:`
lifecycle row or unresolved choice remains; return to the design round to settle it first. A material
edit makes the next revision and voids the earlier approval, keeping unrelated answers settled.
Reassess the change before publication.

## After deferral

After publishing a deferred item suggest `/tech-design <id>` for a separate design session.
If missing, point to `/setup-katana-skills` to add it. This does not block spec publication.
An issue can instead settle design during `/implement-issue <id>` once the spec, required UX
and blockers are clear. For an epic, explain that design must precede slicing, even if the
author originally expected to defer until implementation. Do not start either flow here.
