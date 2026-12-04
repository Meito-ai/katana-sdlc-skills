# Recording the repo facts

Read this when neither the `## Katana skills` block nor `AGENTS.md` / `CLAUDE.md` names the checks
(typecheck, single test file, full suite), the end-to-end command or the mutation-testing command.

Infer each missing command from the manifests and tool configs (package scripts, `Makefile` targets),
and confirm the missing ones with the user once, together. Record each as its line, `Checks:`, `E2E:` or
`Mutation:`, with `none` for a tool the repo lacks: under `### Implementation` in the block in
`AGENTS.md`, and in `CLAUDE.md` when it exists and never references `AGENTS.md`, creating the block where
it is missing. Commit them on their own: `chore: record <line> in the katana block`.

Leave the `Formal model:` line alone: only a user who wants a tool other than TLA+ writes it.
