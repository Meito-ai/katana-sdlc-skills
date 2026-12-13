---
"katana-sdlc-skills": patch
---

`resolve-workspace` is a new atomic skill. Run from a factory repo, or from a single repo, it maps the repos a work item spans and returns workspace bindings inline, or also to an `output` path:

- each repo's role (`home`, `target`, `dependency` or `unrelated`) with its evidence, taken from the item, a recorded `## Repository scope`, the code, the registry or the verification map;
- where each repo is checked out on this machine: the worktree on its default branch, in a bare-clone container or a plain clone alike, else that branch's committed files;
- the factory repo's shared knowledge base, standards, ADRs and map, and each repo's own instructions, standards, ADRs and commands, each command with its source;
- an unavailable repo's effect: `blocks implementation` for a target, `evidence gap` for a dependency, `none` for an unrelated repo.

A linked repo needs no Katana install. When the evidence leaves a repo's role open, it ends `decision needed` with one question. An orchestrator can skip it and pass bindings it writes itself; the format is in the skill's `bindings.md`.
