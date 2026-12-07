# A run folder from a caller

Read this when step 1 is given a run folder.

A caller (a flow that routes requests) passes the folder it has been using. It is `<run>`: step 1
creates none, and keeps its `input.md`, `current.md`, `sources/` and `decisions.md`.

Reuse an output already in the folder only when the skill would run with the same inputs: the same
files and the same values. Otherwise run the skill again, overwriting it. `survey-area` runs again here,
because `expected` is a new input to the notes another flow wrote.
