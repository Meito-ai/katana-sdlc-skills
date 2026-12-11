# The answer step

Read this when `triage-request` routes `answer`.

Answer one bounded question about this repo, in your reply, with cited findings. The question is the
request; its facts are the area notes `survey-area` returned and any findings already under
`## Findings` in the request. The step gives an answer, not a change.

This step is local to `intake`, not a headless skill: an orchestrator that answers read-only questions
does it in its own research stage, which this step is adapted from.

1. **Read the question as asked.** Do not widen it into a task, and do not repeat what the input already
   says.
2. **Look it up.** Search and read the repo's code, docs, configuration and history. Use the cheapest
   lookup that settles each fact: a search, a file read, a `git log`, a schema. Follow call sites only as
   far as the question needs.
3. **Cite.** Give each finding its file and line, its commit, or its URL, and say what you could not
   confirm and why. A short answer with citations beats a long survey.
4. **Judge whether it is a work request.** Answering needs a change, a reproduction you cannot do
   read-only, or more than a bounded lookup: say so plainly, give what you found, and leave that work
   undone.

## Boundaries

- Read-only. Write to no repo, tracker or chat, open no PR or issue, and start no other agent: give the
  answer in your reply.
- Do not implement, and do not grow an answer into a change, however small it looks.

## End the reply

End the answer with one line: `Change needed: yes` or `Change needed: no`. It is `yes` when step 4 found a
work request, and `no` otherwise.
