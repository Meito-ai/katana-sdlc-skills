# The inquiry

Read this in step 6. [SKILL.md](SKILL.md)'s bindings and routing apply.

## The inquiry

Build one numbered list of every missing fact, each question naming the fact and how to get it, with a
recommended answer where there is one:

- every question in `<run>/triage-notes.md` after `insufficient detail` or `failed`; after `failed`, a
  question for every condition that may differ from the report's;
- every placeholder in the criteria, listed in one question;
- an unsourced expected behaviour: the behaviour the fix is held to, recommending the drafted one;
- every `(provisional)` line left in the decisions file: its question, its options and the one taken.

After a failed reproduction, name any `## Already works` match as the likely cause.

## Who is asked

**A person runs the flow**: ask the inquiry in the conversation. Their answers go to the decisions file,
a line for a question replacing its `(provisional)` line; then run again from step 4, and ask again for
any fact still missing, until it is answered or they tell it to proceed. Told to proceed, the flow
publishes with each gap left as its placeholder and adds `needs-info`, posting the notes as below.

**Nobody runs the flow**: post the inquiry as a comment (**Comment**) and add `needs-info`. The tracker
handles notifications.

## The notes

Write the inquiry first as `<run>/triage-notes.md`, in the layout of `reproduce-bug`'s triage notes,
opening `## Triage notes` (a confirmed reproduction wrote none: head it
`**Reproduction:** confirmed, <date>.`), its `**What we still need from you:**` list numbered. Step 7
posts it.
