---
"katana-sdlc-skills": patch
---

`verify-change` takes an optional `participants` input in `features-only` mode: one `<name>@<revision>: <path>` line per code repo a product map spans. It runs each from a worktree of its own at exactly that revision, names the map revision and every participating code revision in the report, records a case that needs an unavailable repo as a gap naming that repo, and removes the worktrees at teardown. Single-repo packs need nothing new.
