---
"katana-sdlc-skills": patch
---

Work that spans several code repos now keeps its repository scope from intake to pickup. When `AGENTS.md` carries the factory repo marker, `intake`, `bug-intake`, `build-up-spec`, `tech-design`, `slice-spec` and `implement-issue` run `resolve-workspace` and pass its bindings on as `workspace`. In a single repo nothing changes, and no item gains a new section.

- `survey-area`, `reproduce-bug` and `draft-design` take an optional `workspace`: the bindings `resolve-workspace` returns, or ones you write in its format. With it, they read each target and dependency repo at its checkout. `survey-area` returns a `## Repository scope` table with each repo's role, evidence and ADRs. `reproduce-bug` runs in the repo where the reported path starts and names it on line 2 (`Repository: <name>`). `draft-design` qualifies interfaces and coupling by repo.
- `draft-spec` keeps `## Repository scope` in the epic PRD and each issue. `draft-slices` names each slice's repos on a `**Repos**` line.
- A repo the item might newly change is a decision, not a fact. An interactive flow asks you. `intake` and `bug-intake` record their recommendation as provisional, for the next gate to confirm.
- At pickup, before it chooses a branch, `implement-issue` checks the issue's scope against its epic PRD with `scripts/scope.mjs`. It adds a newly found dependency to the issue, and takes a new or dropped target to the design gate.
