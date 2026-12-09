# A run folder from a caller

Read this when step 1 is given a run folder.

A caller (`intake`) passes the folder it has been using. It is `<run>`: step 1 creates none, and keeps
its `input.md`, `current.md`, `sources/` and `decisions.md`.

## Area notes

`<run>/survey-area.md` holds the area notes `intake` wrote for this request, and step 3 runs no
`survey-area`. Reuse any other output already in the folder only when the skill would run with the same
inputs: the same files and the same values. Otherwise run the skill again, overwriting it.

## The kind

`<run>/triage-request.md` holds triage's routing. Pass `restate-input` `kind` from the `Kind:` line of
`<run>/triage-request.md`, which already uses `restate-input`'s values: `bug` for a request routed here.
A `(corrected by restate-input)` line in the decisions file, written by `build-up-spec`, replaces it:
`feature` gives `idea`.

## When `restate-input` reports `blocked: not a bug`

The request is a feature. Read the decisions file's last line for the question
`Does this report something broken or ask for something new?`:

- No line or a `(provisional)` line: triage's own judgment, which nobody settled. Append
  `Does this report something broken or ask for something new? -> feature (corrected by restate-input)`
  and hand the request to `build-up-spec` in this conversation, with the same run folder. The flow it
  hands to removes the folder, so this run removes nothing; when `build-up-spec` is not installed, end
  `blocked: build-up-spec not installed` and remove the folder.
- Any other line: a person settled it, or this run already corrected it: end `blocked: kind disagrees`,
  naming the question, its answer and the kind `restate-input` reports.

A run with no `<run>/triage-request.md` has no caller to correct: step 2 stops and points to
`build-up-spec`.
