# Hand-off to build-up-spec

Read this when step 1 is given a run folder, or when step 2's `restate-input` ends `blocked: not a bug`.
It is the one place this flow gives a run away. [SKILL.md](SKILL.md)'s bindings and routing apply.

The kind is recorded in the decisions file as `Does this report something broken or ask for something
new? -> <bug | feature> (provisional)`. That line is how a run knows it was handed over.

## Given a run folder

A caller (`build-up-spec`, or a flow that routes requests) passes the folder it has been using. It is
`<run>`: step 1 creates none, and keeps its `input.md`, `current.md`, `sources/` and `decisions.md`.

Reuse an output already in the folder only when the skill would run with the same inputs: the same
files and the same values. Otherwise run the skill again, overwriting it. `survey-area` runs again here,
because `expected` is a new input to the notes another flow wrote.

## Hand off

On `blocked: not a bug`, when `decisions.md` holds no line for the kind question:

1. Check that `build-up-spec` is deployed (`.claude/skills/build-up-spec/` or
   `.agents/skills/build-up-spec/`). If it is not, stop, say the input asks for a feature, and name
   the line that installs it: `apm install build-up-spec@katana`.
2. Append `Does this report something broken or ask for something new? -> feature (provisional)` to
   the decisions file.
3. Run `build-up-spec` on the run's input, in this conversation, handing it `<run>`. Nobody is asked.
   The run folder is `build-up-spec`'s from here: this run ends, and its result is that one's.

A flow hands off at most once per run: the line in step 2 is the record.

## Handed over, and the kind is still wrong

When `decisions.md` already holds that line, `build-up-spec` handed this run over, and a second hand-off
would hand it back. Open the [spec gate](spec-gate.md) with that one question and nothing else, with
`bug` and `feature` as its options and the kind its `blocked` result implies as the recommendation.
Write the answer to the decisions file, replacing the provisional line, and end the run, reporting the
answer and why both flows stopped.
