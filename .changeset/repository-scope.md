---
"katana-sdlc-skills": patch
---

`intake`, `bug-intake`, `build-up-spec`, `tech-design`, `slice-spec` and `implement-issue` now keep a work item's repository scope from intake to pickup when you run them in a factory repo, one whose `AGENTS.md` carries the `<!-- factory-repo:start -->` block. There they run `resolve-workspace` and pass its bindings on as `workspace`. In a single repo nothing changes: the flows need no `resolve-workspace`, ask nothing new and add no section to your items.

To use it in a factory repo, rerun `/setup-katana-skills` there: it installs `resolve-workspace` with the flows. Until you do, the flows stop and name it.

- `survey-area`, `reproduce-bug` and `draft-design` take an optional `workspace`: the bindings `resolve-workspace` returns, or ones you write in its format. `survey-area` reads each target and dependency repo at its checkout and returns a `## Repository scope` table with each repo's role, evidence and ADRs. `reproduce-bug` runs in the repo where the reported path starts, and only there, and names it on line 2 (`Repository: <name>`). `draft-design` qualifies interfaces and coupling by repo.
- `draft-spec` keeps `## Repository scope` in the epic PRD and each issue. `draft-slices` names each slice's repos on a `**Repos**` line.
- A repo the item might newly change is a decision, not a fact. An interactive flow asks you. `intake` and `bug-intake` record their recommendation as provisional, and `build-up-spec`, `slice-spec` and the bug inquiry put it to you before anything is published.
- At pickup, before it chooses a branch, `implement-issue` stops when a target repo is unavailable, checks the issue's scope against its epic PRD with `scripts/scope.mjs`, adds a newly found dependency to the issue, and takes a new or dropped target to the design gate. It still builds in the current repo only.
