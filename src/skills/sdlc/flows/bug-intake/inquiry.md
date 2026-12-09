# The reporter inquiry

Read this in step 6. [SKILL.md](SKILL.md)'s bindings and routing apply. The person running the flow is
asked only when they are the reporter.

## The inquiry

Build one numbered list of every missing fact, each question naming the fact and how to get it, with a
recommended answer where there is one:

- every question in `<run>/triage-notes.md` after `insufficient detail` or `failed`; after `failed`, a
  question for every condition that may differ from the reporter's;
- every placeholder in the criteria, listed in one question;
- an unsourced expected behaviour: the behaviour the fix is held to, recommending the drafted one;
- every `(provisional)` line left in the decisions file: its question, its options and the one taken.

After a failed reproduction, name any `## Already works` match as the likely cause.

## Present or absent

**Present**: the person in the conversation is the reporter: the input is free text, or a tracker item
whose creator runs the flow. Ask the inquiry there, in at most two rounds. Each round's answers go to
the decisions file, and a line for a question replaces its `(provisional)` line; then run again from
step 4. If two rounds leave a fact still missing, post the remaining questions as for an absent
reporter.

**Absent**: post the inquiry as a comment (**Comment**) mentioning the item's creator, or the
`Triage owner:` when the creator is not a person (a bot, an integration, an automated report), and add
`needs-info`. Write it first as `<run>/triage-notes.md`, in the layout of `reproduce-bug`'s triage notes, opening
`## Triage notes` (a confirmed reproduction wrote none: head it `**Reproduction:** confirmed, <date>.`),
its `**What we still need from you (<handle>):**` list numbered; step 7 posts it. After two live rounds,
the creator of a new item is the person running the flow. With no `Triage owner:` line, post the notes
untagged and say so in the report.
