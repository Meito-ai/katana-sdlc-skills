# Dependency errors, partial stops and rerun recovery

Branch-only rules reached at step 5 of `slice-spec` when ordering fails, publication stops partway,
a rerun finds partially created children, or an existing `## Execution plan` has drifted. A change of strategy
that stopped partway starts from [changing.md](changing.md#5-finish-a-change-that-stopped).

## 1. Dependency cycle or unresolvable blocker

If the approved slices contain a dependency cycle or an unresolved/ambiguous blocker reference:

- Perform zero tracker writes (create no tickets, edit neither epic nor labels).
- Report the exact cycle path(s) or unresolved/ambiguous blocker reference(s) and affected tickets.
- Pause and ask the user how to fix the blocking edges before returning to step 3.

## 2. Partial stop during publication

If any label creation, ticket creation, blocker write, move, or epic update is still not `verified` after
[writes.md](../issue-tracker/writes.md):

- Halt further writes immediately and leave the epic in its current state (do not move to `ready`).
- Report:
  - **Completed**: real IDs, links, titles, labels, and moves that succeeded.
  - **Pending**: remaining tickets in execution order (with `n/N ·` titles and blockers), unfinished
    moves or column placements, replaced tickets still open, pending WSJF anchor writes, `## Execution
    plan` and rollout plan, and epic move to `ready`.
  - **Failure**: the exact error and step that stopped.

## 3. Rerun reconciliation after a partial stop

1. **Recover the approved plan**: titles, bodies, order and blockers, from this session, the partial-stop
   report or the user. If the approved wording cannot be recovered, ask; never redraft it silently.
2. **Read every child**: all pages, open and closed (the adapter's `Closed children` line says how).
   If a page fails or closed children cannot be shown, pause: a missing child may already exist.
3. **Match one-to-one**: first by ids the earlier run reported, then by normalized title (no `n/N · ` prefix,
   case and spacing ignored) with a scope that fits the slice. A closed child still counts as published, unless
   an earlier `## Slicing change` closed it as a duplicate. If
   one ticket matches several children, one child matches several tickets, or title and scope disagree, list
   the matches and pause before writing.
4. **Leave matched children as they are**: title, body, state and human edits, even where they differ from the
   plan. Report the differences, reuse the real IDs as blockers, and finish only missing blocker links or
   an unfinished column move on open ones. Other children stay untouched.
5. **Create only the missing tickets** in execution order, with their approved wording, each verified before
   the next. Reconcile an `unknown` create before retrying ([writes.md](../issue-tracker/writes.md)).
6. **Verify the final set**: read every page again and confirm one child per approved ticket. Then refresh
   `## Execution plan` and the rollout plan, and move the epic to `ready`. When nothing is missing, make no
   ticket writes.

## 4. Plan drift on rerun

Live published children and their real blocker relationships always take precedence over an existing
`## Execution plan` diagram. Regenerate and replace only `## Execution plan` in place and note the
repaired drift in the report.
