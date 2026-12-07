# Resuming

Read this when the tracker item given as input carries `## Triage notes` comments: it resumes from them.

Read every set of notes and the comments after the latest into the decisions file: an answered question
moves to "established", with the answer as its source, and only the open ones are asked again. Then
run the steps again from step 3: `check-ready` decides whether the spec gate opens. Still blocked: post
new notes (**Comment**). Reproduced: rewrite the description through step 5, whose labels plan moves
the issue from `needs-info` to `ready-for-agent` (**Update an item**).
