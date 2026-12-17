# Dependency errors, partial stops and rerun recovery

Branch-only rules reached at step 7 of `slice-spec` when ordering fails, publication stops partway, a
rerun finds partially created batch children, or an existing `## Execution plan` has drifted.

## 1. Dependency cycle or unresolvable blocker

If `execution-plan.mjs order` exits non-zero (`cycle`, `unresolved`, or `ambiguous`):

- Perform zero tracker writes (create no tickets, edit neither epic nor labels).
- Report the exact cycle path(s) or unresolved/ambiguous blocker reference(s) and every affected ticket.
- Pause and ask the user how to fix the blocking edges before returning to step 4.

## 2. Partial stop during publication

If any label creation, ticket creation, blocker write, move, or epic update fails partway:

- Halt further writes immediately and leave the epic in its current state (never move it to `ready`).
- Report:
  - **Completed**: real IDs, links, titles, labels and moves that succeeded.
  - **Pending**: remaining tickets in execution order (with `n/N ·` titles and blockers), unfinished
    moves or column placements, pending WSJF anchor writes, `## Execution plan` refresh, and epic move
    to `ready`.
  - **Failure**: the exact error and step that stopped.

## 3. Rerun reconciliation after a partial stop

When `execution-plan.mjs reconcile` runs on a rerun with live children:

- If `reconcile` exits non-zero (`ambiguous-match`), list the conflicting existing children and pause
  before writing.
- Keep pre-existing children from earlier runs completely untouched (title, body, relations, state).
- For `completed` items that belong to this interrupted batch: never recreate or edit their titles/body,
  reuse their real IDs as blockers for `pending` tickets, and finish only missing blocker links
  (`missingBlockers` via **Update an item**) or an unfinished column move (`state` via [moves.md](moves.md))
  before creating `pending` tickets.
- Create only `pending` tickets in publication order, then refresh `## Execution plan` and move the epic
  to `ready`.

## 4. Plan drift on rerun

When `execution-plan.mjs validate` reports drift (missing/stale ticket IDs or changed direct blocker
edges), live published children and their real blocker relationships take precedence over the existing
diagram. Regenerate and replace only `## Execution plan` via `execution-plan.mjs upsert` and note the
repaired drift in the report.
