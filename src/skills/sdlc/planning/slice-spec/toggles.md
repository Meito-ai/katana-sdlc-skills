# Feature toggles and the rollout plan

Applies when the repo records a toggle solution or the spec names a toggle.
[strategies.md](strategies.md#resolve-the-strategy) gives the solution and the setting.

## Plan the toggles

- **Named in the spec**: keep every one, with its name and scope. It is the toggle for what it covers, so plan
  no second one there.
- **A solution is recorded**: add one toggle per user-facing feature (`per feature`, where one toggle can cover
  several slices) or one for the epic (`per epic`), named by the solution's conventions.
- **No solution is recorded**: plan only the toggles the spec names, and make each slice verifiable on its own.

Slices behind one toggle are released together. Block one on another only when it cannot be built or verified
first: a shared release is no reason for a blocking link.

## The rollout plan

Show it for approval, then write it under the PRD's `## Further notes` (**Epic PRD**), replacing an earlier one:

```markdown
### Rollout plan

| Toggle | Covers | Released together | Removed |
|---|---|---|---|
| `<name>` | <feature> (R1-R4) | <ticket ids, or the whole epic> | <condition a person can check> |
```

Take the removal condition from the spec or the solution's conventions. Where neither gives one, propose one and
mark it as yours, for example "two weeks after every customer has it". Create no ticket for the removal.

## Tickets behind a toggle

Each ticket names its toggle under `## Key interfaces` and points to the rollout plan. The first ticket that
needs the toggle builds it. Give that ticket a `(guard)` criterion for what users see while the toggle is off.
