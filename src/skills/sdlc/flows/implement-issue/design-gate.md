# The design gate

Applies to the draft or formal model question after `verdict: significant`, and to a scope change. [SKILL.md](SKILL.md) bindings apply. A `routine` verdict has no gate.

## Label only

When `needs-tech-design` is the only significance, show the routine choices with their reasons and ask
**draft anyway / clear the label**. Draft anyway runs `draft-design` as for any significant verdict. Clear
the label swaps the labels and moves the item as in step 3 of the approval below, with no design or PRD
change, then continues as `routine`.

## Formal-model question

`draft-design` raises it only when a model is necessary. Ask once with the trigger in code terms, what
the model checks, the recommendation, and tool from `Formal model:`. Record `Generate a formal model of this design? -> <yes|no> (<who answered>)` in
`decisions` and rerun `draft-design` (passing `model=<run>/model/` if `yes`).

## The gate

Show changes from the approved design, the draft (including `## Artifact lifecycle`, and `## Alternatives`
and its recommendation when present), each new or conflicting choice or `open:` lifecycle row (options +
recommendation), any adapter text fallbacks, and body-limit warnings. Resolve every `open:` lifecycle row
and open choice before approval: if the Engineer resolves open choices or selects an alternative other than
the drafted recommendation, append the answers (noting rejected alternatives) to `decisions`, redraft with
`draft-design` so the chosen design becomes the draft and rejected alternatives appear as alternatives
considered in `## Proposed ADRs`, and show the updated draft. If formally modelled, show model, result,
bounds/assumptions/omissions (a pass covers the model, not the system), and added criteria; revise any
counterexample before approval — the gate closes only on a passing model. Number each draft shown
(`r1`, `r2`, …), listing changes from the last. Stop until approved: the Engineer answers yes to its own question
`Approve design revision r<n>?` for the latest, recorded in `decisions`.

On approval:
1. Merge `## Key interfaces`, `## Coupling` and `## Artifact lifecycle` alongside it, `## Testing seams`, `## Rollout` (before
   `## Out of scope`), new `AC`s, and new `R`s in `Covers:` into the issue — or for epic-as-issue, into
   its PRD in place (`## Implementation decisions`, `## Coupling`, `## Artifact lifecycle`, `## Further notes`, `R` numbers). Omit
   `## Alternatives` from the saved issue or PRD. Persist the settled answers and applicable
   `## Proposed ADRs` with Engineer approval, rationale, alternatives considered (including every rejected
   alternative from `## Alternatives`) and the criteria they cover. Retain valid prior decisions and mark
   replaced proposals superseded.
2. **Comment** `Original before implement-issue, <date>` with the original body, then **Update an item**.
3. Replace `needs-tech-design` with `ready-for-agent` (epic-as-issue only drops `needs-tech-design`),
   **Move an item** to `ready` if `States:` ([Tracker lines](../issue-tracker/SKILL.md#tracker-lines)) maps
   it (report item + state if move fails), and patch any amended PRD (**Epic PRD**).
4. If tracker is unreachable, hand back the text; step 9 puts design in the PR. Keep updated issue/PRD in
   context.

## Scope change

From [scope.md](repos/scope.md), before any branch exists: a new or dropped target, or a `resolve-workspace`
`decision needed`. Ask that question only, with the repo's evidence, the options
(`target | dependency | unrelated`) and the recommendation. Append
`Is <repo> a change target of this item? -> <answer> (<who answered>)` to `decisions`, write the row into
the issue's `## Repository scope` with `decision: <answer> (<who answered>)` evidence (or drop it for
`unrelated`), save as in step 2 of the approval above, and return to [scope.md](repos/scope.md).

## After approval

No implementation choice returns to this gate after design approval; only a [scope change](#scope-change)
does. The implementer decides a `build-issue` decision
([step 6](SKILL.md#6-build)) or a decision-needed finding ([fix rounds](fix-rounds.md#fix-within-a-cycle))
by the nearest settled rule and records it `(implementer)`. The PR lists each one among the settled
decisions, for the person to validate with the change.
