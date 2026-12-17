# The design gate

Applies to significant drafts, formal-model questions and scope changes. [SKILL.md](SKILL.md) bindings apply.

## Label only

When only `needs-tech-design` makes it significant, show routine choices and reasons; ask **draft anyway / clear the label**. Clearing swaps labels and moves the item per approval step 3, changes no design or PRD, and continues as `routine`.

## Formal-model question

When `draft-design` requires a model, ask once with the code trigger, what it checks, recommendation and `Formal model:` tool. Record `Generate a formal model of this design? -> <yes|no> (<who answered>)` in
`decisions` and rerun `draft-design` (passing `model=<run>/model/` if `yes`).

## The gate

Show changes from the approved design, the draft (including `## Artifact lifecycle`, `## Alternatives`
and its recommendation), each new/conflicting choice or `open:` row (options + recommendation), adapter
text fallbacks, and body-limit warnings. Resolve all open rows and choices before approval. For choices
against the recommendation, append answers and rejected alternatives to `decisions`, redraft with
`draft-design` (putting rejected alternatives in `## Proposed ADRs`) and show it. For a formal model, show
it, the result, bounds/assumptions/omissions and added criteria (a pass covers the model, not the system);
revise counterexamples until it passes. Number each draft shown (`r1`, `r2`, …), listing changes. Stop until approved: the Engineer answers yes to `Approve design revision r<n>?` for the latest, recorded in `decisions`.

On approval:
1. Merge `## Key interfaces`, `## Coupling`, `## Artifact lifecycle`, `## Testing seams`, `## Rollout`
   (before `## Out of scope`), new `AC`s and `R`s in `Covers:` into the issue — or for epic-as-issue, its
   PRD (`## Implementation decisions`, `## Coupling`, `## Artifact lifecycle`, `## Further notes`, `R`
   numbers). Omit `## Alternatives`. Persist settled answers and `## Proposed ADRs` with approval,
   rationale, alternatives considered (rejected ones included) and covered criteria. Keep valid prior
   decisions; mark replaced proposals superseded.
2. **Comment** `Original before implement-issue, <date>` with original body, then **Update an item**.
3. Replace `needs-tech-design` with `ready-for-agent` (epic-as-issue only drops `needs-tech-design`),
   **Move an item** to `ready` if `States:` ([Tracker lines](../issue-tracker/SKILL.md#tracker-lines)) maps
   it (report item + state on failure), and patch amended PRD (**Epic PRD**).
4. Tracker unreachable: hand back text; step 9 puts design in the PR. Keep issue/PRD in context.

## Scope change

Before branching, a new or dropped target or `resolve-workspace` decision from [scope.md](repos/scope.md)
needs a question. Ask that question only, with evidence, options (`target | dependency | unrelated`) and recommendation. Append
`Is <repo> a change target of this item? -> <answer> (<who answered>)` to `decisions`, write the row into
the issue's `## Repository scope` with `decision: <answer> (<who answered>)` evidence (or drop it for
`unrelated`), save as in step 2 of the approval above, and return to [scope.md](repos/scope.md).

## After approval

No implementation choice returns to this gate after design approval; only a [scope change](#scope-change) does: [step 6](SKILL.md#6-build) and [fix rounds](fix-rounds.md#fix-within-a-cycle) decide the rest.
