# Verify a connection

Read this to verify a shipped or host adapter: when it is chosen, or later on the active one. It writes no
tracker line, and records credential names, never values.

## Levels

Offer, leading with **Read-only**:

- **Skip**: no call. Save it unverified when every mandatory operation
  ([custom.md](custom.md#compatibility-report)) is documented. Flows still run `## Check` first.
- **Read-only**: run `## Check`, then **List targets**; in one target the user picks, **Search** for open
  items, **Fetch** one with its comments, read its **Labels**, and list the workflow states, each where the
  adapter supports it. It changes nothing.
- **End-to-end**: Read-only first, then the [test writes](#test-writes), only after the approval below.

## Before any test write

Explain, then ask:

- **The writes**: the test items, the test label and each change below.
- **Side effects**: notifications, webhooks, automation and integrations the destination may fire, and what
  cleanup cannot undo (activity history, sent notifications).
- **The destination**: a target from **List targets**. Recommend a sandbox, test team, project or
  repository when one is listed; otherwise say none was found.
- **Cleanup**: **close only** (default), **safe deletion** where `Delete:` is supported, or **manual** (leave
  everything and list it).

Make no test write before an explicit yes to those writes in that destination; anything else ends the run
with the Read-only results.

## The run ledger

Keep a temporary file at `<git-common-dir>/katana/verify/<run id>.json` (`git rev-parse
--git-common-dir`; run id `<YYYYMMDD-HHMM>-<4 random hex>`), outside the working tree. Record the
adapter, destination, account, cleanup choice and, for each item, comment, label and link: the intent
before the write, then its id, creation time, parent and links, and last verified state and version.
A write that touches another
listed item (a child, a duplicate link) refreshes that entry too. Delete the file once cleanup is verified;
until then it is how another session resumes. At the start,
offer to finish any ledger already there. A ledger entry with no id is an `unknown` write: reconcile it by
[writes.md](writes.md).

## Test writes

Work only in the approved destination and only on items this run created. Title each `[katana verification
<run id>] <purpose>`, with a body saying it is a temporary test item. Exercise what the adapter supports,
in order:

1. **Create an item**, then **Fetch** it back.
2. **Update an item**: edit its body. With a conditional update, also send a stale version and expect a
   refusal.
3. **Labels**: when the adapter can delete a label or the user approved one that stays, create
   `katana-verification-<run id>` in the destination only, add it, then remove it. Otherwise use an existing
   label and create none.
4. **Comment**: write one, then read it back.
5. **Epic PRD** and **Frontier**, only when epics live in the destination and it has the Epic label or type:
   create a test epic and a child, attach the PRD, and expect **Frontier** to return the child.
6. **Close as duplicate**: close the test child, else a second plain item, as a duplicate of the first. Then
   **Fetch** the epic and check whether the closed child is still listed (`Closed children`).
7. **Move an item**: move the first item to a state `States:` maps. No mapping, no such transition or no
   board entry leaves it untested, with the reason; an access error is `failed`.

**PR link** writes only PR text, so it stays untested.

## Cleanup

Run it after the last test write, after a failure, or when resuming a ledger. Work children first, and
fetch each item and its complete child list right before touching it. Close or delete an item only when all
of these hold:

- the ledger holds its id, and its title and creator match this run;
- its version matches the last verified one, with no edit, comment or link by anyone else;
- every page of children was read, and each child is in the ledger and already cleaned up. This covers
  closing too: some trackers close or delete children with their parent.

Otherwise skip that item and every ancestor, and report the tree with links and the reason. Deletion also
needs `Delete:` to be a known value; `unknown` means close instead. A lost response is reconciled, never
resent. Delete only this run's label, and only when no other item carries it. Record each result, verify
it, and keep the ledger while anything is left. Report
any `Board:` card left. **Manual** changes nothing, lists every link, and deletes the ledger once the user
takes the list over.

## Report

Open with the `## Check` call and result; if it fails, show the call and output. Then one row for each of
the 12 operations:

| Operation | Status | Evidence | Client | Detail or limitation |
|---|---|---|---|---|

- **Status**: `verified`, `failed` (the error and the access it names), `unsupported` (no native call or
  fallback) or `documented, untested`.
- **Evidence**: `documented` (docs or tool list only), `simulated` (a fake tracker), `script-verified` (a
  script made the live call) or `agent-verified` (this agent made it). Only the last two support `verified`,
  and only for the client that ran: another client or MCP server stays `documented`.
- A read never verifies a write.

Update a host adapter's `## Capabilities` from what was seen, in the previewed draft. End with the level,
the destination, the cleanup list and any ledger left.

## On failure

Show the report, then offer:

- **Retry** the same level.
- **Fix and continue**: name the server, variable or scope that is missing, then resume from the failed
  operation.
- **Save unverified**: only when no mandatory operation is `unsupported`.
- **Cancel**: drop the configuration change and report test items still left.

The active configuration stays until the user confirms a replacement at the preview.
