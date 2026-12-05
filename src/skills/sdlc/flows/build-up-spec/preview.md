# The preview

Read this at step 8. The preview is the one check of the finished item.

## Before it

1. **Ground.** `draft-prd` and `draft-issue` grounded every statement against its source before they
   ended, the knowledge base's release and compatibility rules included. Read the corrections they made
   from `<run>/report.md`. A correction that changes a decision the user accepted goes to them in the
   preview, as a question.
2. **Target.** Read the `Backlog:` line, where
   [Tracker lines](../issue-tracker/SKILL.md#tracker-lines) says it lives: a target in the tracker.
   Propose it, and let the user change it for this item. With no line, take the target answered in
   grilling's first round, and record it as the `Backlog:` line; when the user changes the default,
   update the line. Record it as that section says.
3. **Labels.** Read the plan the drafting skill wrote to `<run>/labels.json`: the labels to `add`, the
   labels to `remove`, and the added labels the target is `missing`. Each `missing` label (any label
   the item is about to get, `ready-for-agent` and `needs-info` included) is offered in the preview, which says that publishing creates
   it (**Labels**). Publishing creates the offered labels the user did not strike; a struck label is
   left off the item. Leave the tracker's own priority field unchanged: the WSJF block is the ranking.

## What it shows

Open with what needs the user's judgement:

- the corrections grounding made, from `<run>/report.md`;
- the open choices of `<run>/design/design.md`, each with its options and recommendation;
- the formal model, with its check's result and scope (bounds, assumptions, what it leaves out), or its
  counterexample;
- each `decision needed` a skill returned, with its options and recommendation, the draft or framing it
  left shown as provisional;
- `outcome-framing`'s `Changed` list;
- the open placeholders;
- the labels offered for creation.

Then show exactly what will be written: the title; the card and PRD, or the issue body; the labels,
parent, related and duplicate links, with every text fallback the adapter applies to them; the target;
any PRD amendment; and, for an item refined in place, what changes and what stays. Where the adapter
declares a body limit, warn when a body exceeds it.

Last, the WSJF score from `<run>/wsjf.json`, in the form `wsjf`'s "Showing a result" section
(`callers.md`) gives, with the problems it listed.

Ask once: _publish / edit_. An edit follows [edits.md](edits.md).
