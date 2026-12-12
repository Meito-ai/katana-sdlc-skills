---
"katana-sdlc-skills": minor
---

`reproduce-bug`, `bug-intake`, `check-ready`, `draft-spec` and `build-issue` now let a named person green-light a bug fix without a confirmed reproduction:

- `reproduce-bug` now reports `Reproduction: not run` when a required service, account, credential or data set is unreachable, naming the system and error seen; its triage notes replace `**What we still need from you:**` with `**Next steps:**` naming retry and go-ahead. If your orchestrator switches on `reproduce-bug`'s first line, handle `Reproduction: not run` alongside `confirmed`, `insufficient detail` and `failed`.
- `bug-intake` offers **retry later** or **go ahead** after `not run`, adds a go-ahead option to the numbered inquiry after `insufficient detail` or `failed`, and posts `not run` triage notes with `needs-info` when unattended (reply `"go ahead"` or rerun `/bug-intake <id>` once the system is back).
- A named person's go-ahead (`Proceed without a confirmed reproduction? -> yes (<who answered>)`, live or on resume — never `(provisional)` or an agent) publishes `ready-for-agent` with `## Current behaviour` headed `Unconfirmed (go-ahead: <who>, <date>):`, keeping `needs-info` if expected behaviour is still a placeholder.
- `check-ready` treats `Unconfirmed (go-ahead: <who>, <date>):` from a named person as buildable (`ready: issue`) while plain `Unconfirmed:` still returns `blocked: unconfirmed current behaviour`.
- `build-issue` commits a failing regression test at the issue's seam as the reproduction before changing production code, and ends `decision needed` naming the behaviour it could not reproduce if that test passes before any fix.
