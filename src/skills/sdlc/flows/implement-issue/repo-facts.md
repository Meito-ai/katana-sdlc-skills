# Recording the repo facts

Read existing `Checks:`, `E2E:`, `Mutation:`, `Formal model:`, and `Verification:` from the katana
block via `node <skill-dir>/scripts/repo-facts.mjs read` (or from repo instructions). Compare the
required lint, typecheck, build and suite coverage with the repo's DoD, CI and manifests. A
combined command can satisfy multiple requirements. Single-file testing is a development command.

Infer missing configured commands from repo manifests/configs and confirm them together. Record
missing `Checks:`, `E2E:`, and `Mutation:` (use `none` when absent) under `### Implementation` in
the katana block (`AGENTS.md`, plus `CLAUDE.md` if it exists without referencing `AGENTS.md`) via
`node <skill-dir>/scripts/repo-facts.mjs record --checks <val> --e2e <val> --mutation <val>`, which
preserves existing checks, `Formal model:`, and any existing `Verification:` line. Commit these
facts alone as `chore: record implementation commands`.
