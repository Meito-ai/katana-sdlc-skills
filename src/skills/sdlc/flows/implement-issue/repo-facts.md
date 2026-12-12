# Recording the repo facts

Read existing `Checks:`, `E2E:` and `Mutation:` from the katana block or repo instructions. Compare
the required lint, typecheck, build and suite coverage with the repo's DoD, CI and manifests. A
combined command can satisfy multiple requirements. Single-file testing is a development command.

Infer missing configured commands from repo manifests/configs and confirm them together. Preserve
existing checks and record the missing ones under `### Implementation` in the katana block
(`AGENTS.md`, plus `CLAUDE.md` if it exists without referencing `AGENTS.md`). Record `E2E:` and
`Mutation:` when missing (use `none` when absent). Commit these facts alone as
`chore: record implementation commands`. Leave `Formal model:` as supplied.
