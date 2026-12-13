# Mutation

Resolve `git merge-base <base> HEAD`. From `git diff --name-only <base>...HEAD` get the changed code
and substitute its shell-quoted paths for `{files}` in the `mutation` input, else the configured
`Mutation:` command, or append them if there is no placeholder. Run it from the root of `checkout`.

Reuse the input report's mutation result (including a failed run) only when its HEAD stamp and
`Checks left changes: none` match, both `Mutation command:` and `Mutation base:` match exactly,
and it records the run's outcome. Otherwise run the command. Record survivors in changed code, each
with file, line and mutation. A run that completed and reported mutants is `completed`, even if the
tool exits nonzero for survivors. Record the exit and output when the tool could not complete the
analysis. Include workspace changes from the mutation step in `Checks left changes`.
