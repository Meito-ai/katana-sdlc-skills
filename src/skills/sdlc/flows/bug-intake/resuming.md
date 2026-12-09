# Resuming

Read this when the tracker item given as input carries `## Triage notes` comments: it resumes from them.

If there is no comment after the latest `## Triage notes` comment other than the factory's own (a
comment that opens `## Triage notes` or `Original before bug-intake`), nobody has replied: end
`blocked: no reply yet` and post nothing.

A reply that confirms the behaviour is intended ends the run as `wontfix`, as [inquiry.md](inquiry.md#an-answer-says-it-is-intended) says.

Otherwise read every set of notes and the comments after the latest into the decisions file: an answered
question moves to "established", with the answer as its source, and only the open ones are asked again.
Then run the steps again from step 3. A fact still missing goes in new notes, as the inquiry says
(**Comment**). Reproduced: rewrite the description through step 5, whose labels plan moves the issue from
`needs-info` to `ready-for-agent` (**Update an item**).
