# The design gate

Read this when step 5's `draft-design` returns a `decision needed` or a `Design: needed` draft, when a
step goes **back to the gate**, or when findings stay open after the third fix round.
[SKILL.md](SKILL.md)'s bindings and routing apply.

## The formal-model question

On `draft-design`'s `decision needed`, its one question is _generate a formal model of this design?_
Ask the user once, with the trigger it names in the code's words, what a model would check and its
recommendation; the tool comes from the `Formal model:` line. Record the answer in `decisions` as
`Generate a formal model of this design? -> <yes|no> (<who answered>)`, and run `draft-design` again
(passing `model` at `<run>/model/` when `yes`).

## The gate

Present the draft with every open choice, its options and its recommendation. With a formal model,
present the model, the check's result, its scope (the bounds and assumptions, and what it leaves out: a
pass covers the model, not the system) and the criteria they add. A counterexample left in the draft is
shown at the gate and the design revised before approval: the gate closes only on a model that passes.
Show every text fallback the adapter applies to what will be written and warn where a body exceeds its
body limit, and stop: nothing is written or committed until the user approves.

On approval, write each part where it will live: `## Key interfaces`, `## Testing seams`, `## Rollout`
(before `## Out of scope`) and the new criteria as the issue's next `AC` numbers, each new `R` number
added to the issue's `Covers:`. An epic built as the issue takes them into its PRD, in place:
`## Implementation decisions` for `## Key interfaces`, `## Further notes` for `## Rollout`, and `R`
numbers for its criteria. Post the original description as a comment (**Comment**:
`Original before implement-issue, <date>`), write the new one (**Update an item**), replace
`needs-tech-design` with `ready-for-agent` as `build-up-spec` does (an epic only loses `needs-tech-design`),
move the issue to `ready` (**Move an item**) when the `States:` line (read where
[Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives) maps `ready` — leaving the state
unchanged without a mapping, and reporting the item and state if a mapped move leaves it in place — and
patch an amended PRD (**Epic PRD**). While no tracker tool is reachable, hand the issue text back; step
9 carries the design into the PR. Keep the updated issue and PRD in context for step 6 onward.

The gate closes when the user has approved, and every write has succeeded or been handed back.

## Back to the gate

A `decision needed` from `build-issue` (step 6), or a finding marked decision-needed (step 8), comes
here with only the choice it needs: present that choice, its options and a recommendation as the gate
does, and write it on approval as the gate writes a design. Append the answer to `decisions` in context
as `<question> -> <answer> (<who answered>)`. Then build it at step 6: `build-issue` reads the answer
from `decisions`.

## Reconsider the approach

When Important findings stay open after the third fix round, present each finding with its status and
reason, what the rounds tried, and a recommendation between another approach and opening the PR with
them listed. Another approach, once approved, is built as a back to the gate and gets three more rounds
on the same ledger.
