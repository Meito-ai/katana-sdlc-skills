# The answer step

Read this when `intake` routes a request as a question, diagnosis, opinion, or estimate (`answer`).

Answer one bounded question about this repo, in your reply, with cited findings. Use the area notes
from `survey-area` and any findings already attached to the request. This step gives an answer, not
a code change.

1. **Read the question as asked.** Do not widen it into a task, and do not repeat what the input
   already says.
2. **Look it up.** Search and read the repo's code, docs, configuration, and history using the
   cheapest lookup that settles each fact (a search, file read, `git log`, or schema). Follow call
   sites only as far as the question requires.
3. **Cite.** Give each finding its file and line, commit, or URL, and state what you could not
   confirm and why. Keep the answer concise.
4. **Judge whether a change is needed.** If answering shows a real bug, required change, or work
   beyond a bounded read-only lookup, say so plainly, share what you found, and re-route once as a
   change in `intake` instead of implementing it here.

## Boundaries

- Read-only. Write to no repository, tracker, or PR, and do not start implementing a fix during this
  step.
