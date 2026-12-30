# The answer step

Read this when `intake` answers a local question (its step 1) or routes a request as a question, diagnosis,
opinion, or estimate (`answer`).

Answer one bounded question about this repo, in your reply, with cited findings. Use any area notes
and findings already attached to the request. This step gives an answer, not a code change.

1. **Read the question as asked.** Do not widen it into a task, and do not repeat what the input
   already says.
2. **Look it up.** Search and read the repo's code, docs, configuration, and history, and
   for a question routed here the tracker (**Search**, **Fetch an item**), using the cheapest lookup that
   settles each fact (a search, file read, `git log`, or schema). Follow call sites only as far as the
   question requires.
3. **Cite.** Give each finding its file and line, commit, or URL, and state what you could not
   confirm and why. Keep the answer concise. When a local question turns out to need the tracker, continue
   with `intake` step 2.
4. **Judge whether a change is needed.** If answering shows a real bug, required change, or work
   beyond a bounded read-only lookup, say so plainly and share what you found instead of implementing it
   here. After a local question, offer to take it through `intake` as a change and stop. Otherwise
   re-route once as a change in `intake`.

## Boundaries

- Read-only. Write to no repository, tracker, or PR, and do not start implementing a fix during this
  step.
