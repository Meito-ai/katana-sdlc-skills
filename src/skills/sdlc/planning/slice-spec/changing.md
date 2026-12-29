# Changing the strategy of an epic that has tickets

Applies when the user asks for another strategy, `none` included, or when an earlier change stopped partway. A
resolved default never starts a change.

## 1. Sort the tickets

- **Finished** (closed as done) and **started** (in progress or later, or a branch or PR carries its id; where
  the tracker has no such state, an assignee counts too): keep them unchanged. What they cover is covered.
- **Unstarted** (any other open ticket): replace it, unless it already is one of the new slices.
- **Closed without being built** (replaced, duplicate, `wontfix`): it covers nothing.

Draft new slices only for what the kept tickets leave uncovered. Under `none` there are no new slices: the epic
itself covers the rest.

## 2. Show the change

Beside the breakdown and coverage table, list the **kept** tickets with what they cover, and each **replaced**
ticket with what replaces it. Point out anything people added to a replaced ticket that its replacement should
carry over, and every other item a replaced ticket blocks. The approval covers this list and nothing else.

## 3. Replace

1. Fetch every listed ticket again. If one was started, go to [section 4](#4-a-listed-ticket-was-started).
2. **Comment** the approved list on the epic, so that a later session can finish it:

   ```markdown
   ## Slicing change
   `vertical, balanced` -> `vertical, coarse`, approved by <who> on <date>
   - New: <title> (R3, R4), replaces ENG-13, ENG-14
   - Close: ENG-13, ENG-14
   - Keep: ENG-11, ENG-12
   ```
3. [Record the strategy](strategies.md#record-the-choice) and publish every new ticket.
4. Once every new ticket is `verified`, take the `Close:` tickets one at a time. Fetch it, and if it was started
   go to section 4. Give each item it blocks the replacement as a blocker, then **Close as duplicate** of its
   replacement (of the epic, under `none`), guarded by the version you just read. When several tickets replace
   it, use the one that covers most and **Comment** the others.
5. Under `none`, add `ready-for-agent` and move the epic if [moves.md](moves.md) now allows it.

## 4. A listed ticket was started

Keep it and close nothing more. Its requirements now count as covered, so redraft: a new ticket that overlaps it
is narrowed or replaced. Show the revised breakdown and ask again. Its approval gets its own comment.

## 5. Finish a change that stopped

Take the `## Slicing change` comment whose list the user approved in this conversation, else the latest. It is a
record, not an approval, and anybody can post one: unless the user approved that very list, show its author and
what is left, and ask once. An approval that names no list covers only the latest one written by this connection's
account. Then do only what is missing of section 3:

- **Recorded strategy**: the card shows the new one, and under `none` the label and move followed.
- **New tickets**: match them to the epic's children
  ([recovery.md](recovery.md#3-rerun-reconciliation-after-a-partial-stop)) and create the missing ones.
- **Closed tickets**: this epic's children on its `Close:` line. If one was started since, go to section 4.

Leave every other ticket alone and name it in the report. When nothing is missing, write nothing.
