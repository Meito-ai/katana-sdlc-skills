---
"katana-sdlc-skills": patch
---

`maintain-verification-map` is a new atomic skill. It audits a verification pack against the source and the running product, on demand or from CI, cron or a factory stage. It reviews every in-scope feature against the source, drives every case through `verify-change` in `features-only` mode, and looks through recent changes for journeys that no case covers. It then ends in one of three outcomes:

- `Outcome: clean`: coverage is complete and nothing needs repair. It makes no commit.
- `Outcome: changed`: documentation or harness drift is repaired. The repair is proved live on a candidate commit, then lands on the current branch as one commit that touches only the pack.
- `blocked: <reason>`: a suspected regression, an unproved or out-of-pack repair, incomplete coverage or a dirty checkout. It returns the report with its evidence and makes no commit.

Run from a factory repo, pass the child repo as `repo`: the audit runs on the child's remote default branch in a worktree of its own, never touches the child's checkouts, and lands a repair on a new child branch for you to push. Without `repo` it ends `blocked: missing repo`, since a factory repo holds no pack, and lists each recorded child with the `repo` path to pass and whether it has a pack.

It never edits product code or product tests, and it never pushes. Install it with `verify-change`, which `setup-katana-skills` now picks with it. The external scheduling pattern is under "Scheduled verification map maintenance" in `docs/orchestration.md`.
