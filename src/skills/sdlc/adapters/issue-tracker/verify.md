# Verify a connection

Read this to verify a shipped or host adapter: when it is chosen, or later on the active one. Discovery
reads documentation and tool lists, never the tracker; verification calls the tracker, so an operation
discovery found stays `documented, untested` until a verification run calls it. Verification writes no
tracker line. Keep credentials as discovery does: names, never values.

## Levels

Offer three, leading with **Read-only**:

- **Skip**: no verification call and no test write. Save it unverified when every mandatory operation
  ([custom.md](custom.md#compatibility-report)) is documented: `native`, `fallback` or
  `documented, untested`. Flows still run the adapter's `## Check` before their first operation.
- **Read-only**: run `## Check`, then **List targets**; in one target the user picks, **Search** for open
  items, **Fetch** one with its comments, read its **Labels**, and list the workflow states (the
  adapter's `## Workflow`, or what **Move an item** reads), each where the adapter supports it. It
  creates, changes and deletes nothing.
- **End-to-end**: Read-only first, then the [test writes](#test-writes), only after the approval below.

## Before any test write

Explain, then ask:

- **The writes**: the test items and the test label to create, and each change the
  [test writes](#test-writes) make to them.
- **Side effects**: notifications to assignees, watchers or subscribers; webhooks, automation rules and
  integrations the destination may fire; and what cleanup cannot undo: an item the adapter cannot
  delete stays closed, a test label the adapter cannot delete stays, unless it exists only while an
  item carries it, and activity history and sent notifications remain.
- **The destination**: ask the user to choose the testing destination (a target from **List
  targets**). Recommend a sandbox, a test team, project or repository, when one is listed; otherwise
  say none was found.

Make no test write before the user's explicit yes to those writes in that destination. Anything else
keeps the Read-only results and ends the run there.

## Test writes

Work only in the approved destination, and only on items this run created. Title each
`[katana verification] <date and time>`, with a body saying it is a temporary test item, safe to
delete. Never edit, label, move or comment on an existing item. Exercise what the adapter supports, in order, keeping each item's link:

1. **Create an item**: the first test item, a plain one; then **Fetch** it back.
2. **Update an item**: edit its body.
3. **Labels**: create this run's test label `katana-verification-<YYYYMMDD-HHMM>` in the approved
   destination (its team, project or repository, not the whole workspace), add it to the first test
   item, then remove it. The name holds no space, since some trackers' labels reject one.
4. **Comment**: write one, then read it back.
5. **Epic PRD** and **Frontier**, only when the adapter's epics are items of the approved destination:
   create a test epic as its `## Epics` says, with an existing Epic label or epic type, and a test child
   under it; attach the epic's PRD, then run **Frontier**, `verified` only when it returns the child. An
   epic outside the destination (such as a group-level one), or no Epic label or type in it, leaves both
   `documented, untested`, with the reason.
6. **Close as duplicate**: create a second plain test item and close it as a duplicate of the first.
7. **Move an item**: move the first test item to a katana state `States:` maps. `States: none`, a workflow
   without the mapped state, a transition the workflow does not offer from the item's state, or a test
   item not on the `Board:` Project leaves it `documented, untested`, with the reason. An access error
   (a missing scope or permission, including an empty transition list for a user who lacks the
   permission to move items) makes it `failed`.

**PR link** writes only PR text, so it stays `documented, untested`.

## Cleanup

Clean up after the last test write, and right after a failure. For each test item, delete it where the
adapter can, else close it, and try every item even after one fails. Report each item left behind with
its link: closed (it could only be closed) or still open (cleanup failed, with the reason). Take each
test item off a `Board:` Project it was added to, or report its card. Delete this run's test label where the adapter can, never a label it did not create; else report it
with its link. A label that exists only while an item carries it is gone once removed, not a leftover.

## Report

Open with the `## Check` call and its result; when it fails, show the failing call and its output, and
mark the operations `documented, untested`. Then one row for each of the 12 operations: its status,
and the evidence or failure reason.

| Operation | Status | Evidence |
|---|---|---|

- `verified`: called in this run and succeeded; evidence is the call and a non-secret result (an id, a
  count, a link).
- `documented, untested`: the adapter supports it, but this run did not call it.
- `failed`: called and failed; give the error and what access it names.
- `unsupported`: the adapter has neither a native call nor a fallback.

A read never verifies a write: an operation that writes, Labels and Comment included, is `verified` only
by its own successful write, so a Read-only run leaves it `documented, untested`, noting the read that
passed. Keep
tokens, headers and other credential values out of the evidence. End with the level, the destination
and the [cleanup](#cleanup) list.

## On failure

Show the report, then offer:

- **Retry**: run the same level again.
- **Fix and continue**: name what is missing (the server to connect, the variable to set, the scope to
  grant); once the user fixes it, run the level again from the failed operation, with new test items
  where cleanup removed the old ones.
- **Save unverified**: only when every mandatory operation is supported by the adapter, natively or by a
  fallback, even one that `failed` in this run. A mandatory operation `unsupported` blocks activation.
- **Cancel**: drop the configuration change. Report any test artifacts cleanup could not remove
  apart from it: those writes were approved and stay.

A failed check alone never replaces the active configuration. The previous configuration stays until
the user confirms a replacement at the preview.
