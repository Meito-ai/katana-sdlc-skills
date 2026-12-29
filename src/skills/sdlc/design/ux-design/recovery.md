# Drafts, resumption, and tracker write recovery

Read this when input is inaccessible, work is interrupted, a run is unapproved/unattended, or a
tracker write is uncertain, pending, conflicted, or loses access.

## Resumable draft (inaccessible input, interruption, or pending PD approval)

When a linked design/mockup cannot be read, required evidence is missing, the session stops before
approval, or the active user is not acting as PD, make no premature publication and return one
structured draft that a later session can pick up cleanly:

- **Target item & revision:** `<id or topic>`, draft revision `r<n>`, and last verified item
  version/timestamp (when tracked).
- **Settled inputs reused:** settled requirements/ACs and codebase components already inspected.
- **Current proposal / source:** numbered flow, wireframe or design link + revision.
- **Critique status:** resolved findings, outstanding findings (with evidence, impact, severity,
  fix, verification), and unverified checks.
- **Missing evidence / open decisions:** exact inaccessible links, unanswered UX questions, or
  required PD approval, identifying the **first unresolved decision** to resume at.

On resumption in a fresh session (`/ux-design <id>`):

1. Re-fetch the item and recheck the source revision and item version against the draft.
2. If settled requirements or the supplied design materially changed since the draft, name what
   changed and re-critique affected paths; invalidate any earlier approval.
3. Otherwise skip already-settled decisions and continue at the first unresolved decision.

## Uncertain writes, conflicts, and lost access

Follow `issue-tracker` (**Safe writes** and [writes.md](../issue-tracker/writes.md)):

- **`unknown` write (timeout or lost response):** read the target item back before any retry. If
  the exact `r<n>` handoff (or slice pointer) is already present with unrelated content intact,
  mark it `verified` and continue without writing again. If absent and the item version is
  unchanged, retry once. Otherwise treat it as a conflict.
- **`pending` write (proposal/approval queue):** report the proposal link and stop — do not retry
  or start dependent slice links until it settles and reads back `verified`.
- **Conflict (concurrent edit):** stop dependent writes, re-read the item, never overwrite the
  concurrent edit, and return the verified links so far plus the pasteable unsaved handoff/pointer
  and what changed concurrently so a person can reconcile or re-approve.
- **Lost connection / unreachable tracker:** stop all further tracker calls immediately (never fall
  back to an unconfigured client or HTTP call), explain what failed and how to reconnect, and
  return:
  1. Every already-**verified** item ID and link,
  2. Any **`unknown`** item that must be checked after reconnecting, and
  3. Complete **pasteable** unsaved handoff and affected slice pointer text so no UX work is lost.
