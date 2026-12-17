# Recording the repo facts

Compare required lint, typecheck, build and suite coverage with the repo's DoD, CI and manifests; one
command can satisfy multiple checks. Single-file testing is a development command.

Infer missing commands from manifests/configs and confirm together. Record missing `Checks:`, `E2E:`,
`Mutation:` (`none` when absent) under `### Implementation` in the katana block (`AGENTS.md`, plus
`CLAUDE.md` if it lacks an `AGENTS.md` reference) via
`node <skill-dir>/scripts/repo-facts.mjs record --checks <val> --e2e <val> --mutation <val>`, preserving
existing checks, `Formal model:` and `Verification:`. Commit alone as `chore: record implementation commands`.
