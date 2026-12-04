# Mutation

Read in step 3 of `SKILL.md` when the katana block has a `Mutation:` line.

Find the changed code: the files that differ between `base` and `HEAD`, with
`git diff --name-only <base>...HEAD`. Run the `Mutation:` command on them: substitute the paths for a
`{files}` placeholder in the command, or append them when it has none. Collect the **surviving mutants**
the command reports, each with its file, line and the mutation, and keep only those in the changed code.

A mutation command that fails to run is recorded the way a failing check is: its exit code and output,
and no mutants listed. Zero survivors is a result too: the report says `Surviving mutants: none`.

Done when the report can list the surviving mutants, or says why it cannot.
