---
"katana-sdlc-skills": patch
---

`maintain-verification-map` is a new atomic skill. It audits a verification pack against the source and the running product, on demand or from CI, cron or a factory stage. It reviews every in-scope feature against the source, drives every case through `verify-change` in `features-only` mode, and looks through recent changes for journeys that no case covers. It then ends in one of three outcomes:

- `Outcome: clean`: coverage is complete and nothing needs repair. It makes no commit.
- `Outcome: changed`: documentation or harness drift is repaired. The repair is proved live on a candidate commit, then lands on the current branch as one commit that touches only the pack.
- `blocked: <reason>`: a suspected regression, an unproved or out-of-pack repair, incomplete coverage or a dirty checkout. It returns the report with its evidence and makes no commit.

It never edits product code or product tests, and it never pushes. Install it with `verify-change`, which `setup-katana-skills` now picks with it. The external scheduling pattern is under "Scheduled verification map maintenance" in `docs/orchestration.md`.
