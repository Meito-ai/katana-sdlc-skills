# Recording the repo facts

Applies when neither the katana block nor `AGENTS.md`/`CLAUDE.md` specifies `Checks:` (typecheck, single
test, full suite), `E2E:`, or `Mutation:`.

Infer missing commands from repo manifests/configs and confirm them once together. Write `Checks:`, `E2E:`,
or `Mutation:` (`none` if absent) under `### Implementation` in the katana block (`AGENTS.md`, plus
`CLAUDE.md` if it exists without referencing `AGENTS.md`), and commit alone:
`chore: record <line> in the katana block`. Leave `Formal model:` untouched unless the user overrides TLA+.
