# Dependency errors, partial stops and rerun recovery

Branch-only rules reached at step 5 of `slice-spec` when ordering fails, publication stops partway,
a rerun finds partially created children, or an existing `## Execution plan` has drifted.

## 1. Dependency cycle or unresolvable blocker

If the approved slices contain a dependency cycle or an unresolved/ambiguous blocker reference:

- Perform zero tracker writes (create no tickets, edit neither epic nor labels).
- Report the exact cycle path(s) or unresolved/ambiguous blocker reference(s) and affected tickets.
- Pause and ask the user how to fix the blocking edges before returning to step 3.

## 2. Partial stop during publication

If any label creation, ticket creation, blocker write, move, or epic update fails partway:

- Halt further writes immediately and leave the epic in its current state (do not move to `ready`).
- Report:
  - **Completed**: real IDs, links, titles, labels, and moves that succeeded.
  - **Pending**: remaining tickets in execution order (with `n/N ·` titles and blockers), unfinished
    moves or column placements, pending WSJF anchor writes, `## Execution plan` refresh, and epic
    move to `ready`.
  - **Failure**: the exact error and step that stopped.

## 3. Rerun reconciliation after a partial stop

When rerunning against live children fetched from the epic:

- If a batch ticket ambiguously matches multiple existing children, list the matches and pause
  before writing.
- Keep pre-existing children from earlier runs completely untouched (title, body, relations, state).
- For already-created tickets from an interrupted batch (matched by normalized title without the
  `n/N · ` prefix): never recreate or edit their title/body; reuse their real IDs as blockers for
  pending tickets and finish only missing blocker links or an unfinished column move before creating
  the remaining tickets.
- Create only pending tickets in execution order, then refresh `## Execution plan` and move the epic
  to `ready`.

## 4. Plan drift on rerun

Live published children and their real blocker relationships always take precedence over an existing
`## Execution plan` diagram. Regenerate and replace only `## Execution plan` in place and note the
repaired drift in the report.
