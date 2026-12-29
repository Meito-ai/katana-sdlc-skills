# Refining in place

Applies when the input is a tracker item or an overlap question chooses to refine it instead.

- **Read (step 1)**: **Fetch an item** (title, description, comments, labels, parent, children, PRD).
  Pass the existing card/issue and PRD into step 5.
- **Preserved**: the card's `Slicing:` line (on an epic with tickets, only `slice-spec` changes the
  strategy), comments, assignee, state, cycle, parent, existing relations, `needs-ui-design`
  (only designers clear `needs-ui-design`), and unrelated labels (update labels incrementally per
  `draft-spec`'s label plan). Re-score existing `## WSJF` in step 7 when `wsjf` is installed;
  otherwise keep it unchanged.
- **`needs-tech-design` refinement**: when the user chooses to settle design **now**, run
  `tech-design` per [deferred.md](deferred.md), replacing design placeholders while keeping accepted
  requirements. Step 8 then removes `needs-tech-design` and adds `ready-for-agent` only on eligible
  items (no `needs-ui-design`, `needs-info`, `needs-spec`, or `wontfix`; on an epic only as
  [moves.md](moves.md) allows; keeping `needs-info` if criteria have placeholders).
- **Level change**:
  - *Issue -> epic*: mark epic per adapter `## Epics`, attach PRD, rewrite description as card (keep
    children for `slice-spec` coverage).
  - *Epic -> issue* (only if no children): keep PRD with first line `Superseded: folded into <issue
    link> on <date>` (never delete).
  - Existing epic without PRD gets one.
- **Write (step 8)**: **Comment** `Original before build-up-spec, <date>` with original
  title/description, then **Update an item**.
