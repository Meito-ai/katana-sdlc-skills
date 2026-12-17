# Ordering, reconciliation and execution plan

Applies at step 7 of `slice-spec` after tickets are drafted and scored (or skipped for WSJF).

## 1. Order the batch and guard against broken dependencies

Build `<tmp>/batch.json` holding `existingChildren` (live children from step 1) and `tickets` in
approved order (`ref`, `title`, `blockedBy`, numeric `wsjf` or `null` when unscored, and target `column`
resolved via [moves.md](moves.md)). Run:

```bash
node <skill-dir>/scripts/execution-plan.mjs order --input <tmp>/batch.json
```

- **Order rule**: dependencies first (blockers before blocked tickets). Among currently available
  tickets, scored entries sort by descending WSJF; unscored tickets keep their approved positions and
  WSJF ties stay in approved order.
- **Title numbering**: each new ticket gets `n/N · <title>` in publication order for **this batch**
  (`N` counts only new tickets in this batch, never pre-existing children).
- **Pause before writing**: if `order` exits non-zero (`cycle`, `unresolved`, or `ambiguous`), report
  the exact cycle or unresolved blocker and every affected ticket, and pause without creating tickets
  or editing the epic.

## 2. Reconcile before creating tickets

Before creating any ticket (essential on reruns after a partial stop), re-fetch the epic's live
children (**Fetch an item**), write `<tmp>/reconcile.json` (`orderedBatch` + live `existingChildren`),
and run:

```bash
node <skill-dir>/scripts/execution-plan.mjs reconcile --input <tmp>/reconcile.json
```

- If `reconcile` exits non-zero (`ambiguous-match`), name the conflicting existing children and pause
  before writing.
- Keep `completed` children untouched (no title edits, no duplicates) and reuse their real tracker IDs
  when linking blockers on `pending` tickets.
- Create only `pending` tickets, in publication order, so every blocker ID exists before any ticket
  that depends on it.

## 3. Create, move, place and handle partial stops

1. Create missing labels per [labels.md](labels.md) before the first ticket.
2. For each pending ticket in publication order:
   - **Create an item** with `prefixedTitle` (`n/N · <title>`), `parent=epic`, real blocker IDs, labels
     (`needs-info` when `<tmp>/design-<n>/design.md` has placeholder criteria or open choices, else
     `ready-for-agent`), and its WSJF block (or `Inherits <epic>'s priority.` for tasks).
   - Move the ticket per [moves.md](moves.md).
3. **Column placement**: group the batch's published tickets by target column in their publication order
   (`byColumn` from `order`) and apply the tracker adapter's column placement under **Move an item**
   where supported. If the adapter reports placement unavailable or placement fails, keep the published
   tickets and report the `n/N ·` numbering fallback (with the reason).
4. **Partial stop**: if any create, label or required write fails partway through:
   - Stop further writes immediately and leave the epic unmoved (do not move it to `ready`).
   - Report **Completed** (real IDs, links, titles, moves) and **Pending** (remaining tickets in
     execution order, unfinished moves/placements, epic `## Execution plan` refresh, epic move to
     `ready`) along with the failure reason. On rerun, step 2 reconciles existing children before
     creating any missing tickets or refreshing the plan.

## 4. Refresh the epic's `## Execution plan`

After all tickets exist:

1. Re-fetch the epic body and **all** live published children (existing + newly created) with their real
   IDs, titles and direct blocking relations (**Fetch an item**). Published blocker relationships always
   override any diagram already in the epic body.
2. Write the live epic body to `<tmp>/epic.md` and live children (`[{ id, title, blockedBy }]`) to
   `<tmp>/children.json`.
3. Detect drift against any existing diagram:

   ```bash
   node <skill-dir>/scripts/execution-plan.mjs validate --description <tmp>/epic.md --children <tmp>/children.json
   ```

4. Generate the updated epic body with one `## Execution plan` Mermaid `flowchart LR` diagram (real IDs,
   short titles, direct child-to-child dependencies only; independent tickets stay parallel with no
   artificial edges):

   ```bash
   node <skill-dir>/scripts/execution-plan.mjs upsert --description <tmp>/epic.md --children <tmp>/children.json
   ```

   `upsert` replaces only `## Execution plan` when present; when missing, it inserts before `## WSJF` or
   `# Spec` (whichever comes first), else appends — preserving the card, WSJF table and embedded PRD.
5. Write the updated description to the epic via **Update an item** (verified read-back per
   `issue-tracker`), write any cold-start anchor WSJF blocks, and move the epic to `ready` per
   [moves.md](moves.md).
