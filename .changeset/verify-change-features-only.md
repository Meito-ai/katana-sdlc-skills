---
"katana-sdlc-skills": patch
---

`verify-change` now supports ticketless verification-pack runs (`mode=features-only`), ships the verification pack contract (`pack-contract.md`), and includes a deterministic pack index checker (`scripts/check-pack-index.mjs`).

- Pass `mode=features-only`, `features=<ids|all>`, `output`, and `evidence` (with an optional `verification-map` path overriding the `Verification:` line under `### Implementation` in `AGENTS.md` / `CLAUDE.md`) to exercise selected pack features without ticket `criteria` or scripted checks.
- Run `scripts/check-pack-index.mjs <pack-dir>` to catch malformed index rows, duplicate feature IDs, dead links, missing feature files, and unindexed feature files before driving.
- Existing `combined` and `e2e-only` callers keep their current bindings and behavior unchanged.
