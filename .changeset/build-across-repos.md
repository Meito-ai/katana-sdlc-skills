---
"katana-sdlc-skills": patch
---

`implement-issue` now builds one work item across several code repos when you run it in a factory repo. Each target repo gets its own branch and worktree (a plain clone gets a linked one beside it, so your clone keeps its branch), and its own build and checks there, with the commands `resolve-workspace` found for it. The factory repo keeps its branch and never runs its own `Checks:` for a target. The run stops with a build handoff: each changed repo's base and head, each unchanged dependency's revision, and every check result by repo. In a single repo nothing changes.

- `implement-issue` stops before any branch when a target repo is unavailable or a repo's role differs from the issue's `## Repository scope`. Its `scripts/targets.mjs` binds the targets, and `--repo` prepares one target alone, so a runner can schedule each target separately.
- `build-issue` takes optional `checkout`, `repo` and `standards`, so it can build in another repo's worktree under both the shared standards and that repo's own.
- `verify-change` takes optional `checkout`, `repo`, `checks` and `mutation`, so it can check a repo that has no katana block. Its report now stamps `Worktree:`, and `Repo:` when given. Its `scripts/handoff.mjs` joins the per-repo reports into the build handoff and rejects one that proves no clean passing build, naming the repo.

Linked code repos need no Katana install. No action is needed.
