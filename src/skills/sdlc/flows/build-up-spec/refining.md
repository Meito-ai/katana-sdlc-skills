# Refining in place

Applies when the input is a tracker item or an overlap question chooses to refine it instead.

- **Read (step 1)**: **Fetch an item** (title, description, comments, labels, parent, children, PRD). Step 5
  passes `current` (card/issue) and `current-prd`.
- **Preserved**: comments, assignee, state, cycle, existing relations, and other labels (only
  `needs-tech-design` and `ready-for-agent` swap in step 8). Existing `## WSJF` re-scores in step 7.
- **`needs-tech-design` refinement**: when the answer is **now**, run `draft-design` first and resolve its
  design round per [deferred.md](deferred.md), replacing design placeholders while keeping accepted
  requirements. Then step 8 removes `needs-tech-design` and adds `ready-for-agent` (or `needs-info` if
  criteria have placeholders) on issues.
- **Level change**:
  - *Issue -> epic*: mark epic per adapter `## Epics`, attach PRD, rewrite description as card (keep
    children for `slice-spec` coverage).
  - *Epic -> issue* (only if no children): keep PRD with first line `Superseded: folded into <issue link>
    on <date>` (never delete).
  - Existing epic without PRD gets one.
- **Write (step 8)**: **Comment** `Original before build-up-spec, <date>` with original title/description,
  then **Update an item**.
