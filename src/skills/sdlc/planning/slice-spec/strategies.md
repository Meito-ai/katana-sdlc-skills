# Slicing strategies

## Resolve the strategy

| Where | Line |
|---|---|
| The epic's card | `Slicing: <strategy> · Toggles: <setting>` |
| `### Slicing` in the `## Katana skills` block | `Slicing: <strategy>` and `Feature toggles: <solution or link to its conventions>, <setting>` |

A strategy is `vertical, balanced`, `vertical, coarse`, `horizontal` or `none` (build the epic whole). A
setting is `per feature` or `per epic`.

1. **Strategy**: the one the user names now, else the epic's line, else the saved preference. When what you
   reach is missing or unrecognised, use `vertical, balanced`.
2. **Toggle setting**: the one the user names now, else the epic's line, else the saved setting. When what
   you reach is missing or unrecognised, use `per feature` for vertical and `per epic` for `horizontal` and
   `none`.
3. **Toggle solution**: only the saved line names one. No line, or `Feature toggles: none`, means the repo
   has none; plan toggles by [toggles.md](toggles.md) either way.

Tell the user which strategy and setting apply and where each came from, naming every default you fell back to.

## Vertical

Cut by value. Aim for a **Minimum Lovable Feature**
([A Tale of Slicing and Imagination](https://agilealliance.org/resources/experience-reports/a-tale-of-slicing-and-imagination/)):
one coherent outcome its audience would be glad to have, complete through every layer it needs, that can be
released, or verified behind its toggle, on its own. Let the work show which parts belong together
([Map the Scopes](https://basecamp.com/shapeup/3.3-chapter-12)). Ask of every candidate:

> If this were the only increment delivered, would it be worth releasing or validating with its audience?

On a no, merge it into the slice it completes or prepares. A data model, an endpoint, validation or an error
message is part of a slice.

- **`balanced`**: the smallest set of slices that all pass. Fold in one that passes but is too small to earn
  its own planning, review and release.
- **`coarse`**: one slice per business capability. An enhancement folds into the capability it extends.

A small epic usually gives 1-4 slices and a complex one 5-7. This is guidance, never a target. For more than
seven, explain in the breakdown why the extra slices are worth their overhead, and say whether the epic covers
several business capabilities and might be several epics.

**Example.** An epic lets customers send money: a simple flow, an enhanced flow, account and amount selection,
an email notification and detailed error handling. `balanced` gives the core transfer, notifications, and
enhanced error handling, or folds the last two in when they are small. `coarse` gives one slice, because both
extend the same capability, so the epic needs no slicing.

## Horizontal

Cut by architecture: one ticket per boundary the epic changes, meaning a repo, or an app, service or
infrastructure area in a monorepo. Split a boundary further only for a concrete reason, stated in the
breakdown, such as a part another team owns. Verify each ticket at its own boundary, against the contract its
neighbours rely on.

## Record the choice

The user's choice, or their approval of a breakdown, allows this write. **Update an item**: put the line first
on the epic's card (after any `Spec:` line), replacing an earlier `Slicing:` line and leaving the rest of the
body as it is. Leave out `· Toggles: <setting>` where the repo has no toggle solution.

- **`none`**: also write the rollout plan when [toggles.md](toggles.md) plans a toggle. Add `ready-for-agent`
  and move the epic once [moves.md](moves.md) allows it. Then name `/implement-issue <id>`, or the gate still
  open (a designer who removes `needs-ui-design` as the last one also adds `ready-for-agent`).
- **Any other strategy**: remove `ready-for-agent` from the epic, so nobody builds it whole beside its tickets.
