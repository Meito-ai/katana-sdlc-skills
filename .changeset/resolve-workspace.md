---
"katana-sdlc-skills": patch
---

`resolve-workspace` is a new atomic skill. Run from a factory repo, or from a single repo, it maps the repos a work item spans and returns workspace bindings inline, or also to an `output` path:

- each repo's role (`home`, `target`, `dependency` or `unrelated`) with its evidence, taken from the item, a recorded `## Repository scope`, the code, the registry or the verification map;
- where each repo is checked out on this machine: a bare-clone container's worktree on its default branch, or the plain clone itself;
- the factory repo's shared knowledge base, standards, ADRs and map, and each repo's own instructions, standards, ADRs and commands, each command with its source;
- an unavailable repo's effect: `blocks implementation` for a target, `evidence gap` for a dependency, `none` for an unrelated repo.

A linked repo needs no Katana install. When the evidence leaves a repo's role open, it ends `decision needed` with one question. An orchestrator can skip it and pass bindings it writes itself; the format is in the skill's `bindings.md`.

`setup-factory-repo` now recognises the factory repo by its `<!-- factory-repo:start -->` block, whatever its folder is called, and a rerun pre-selects the repos recorded in both the block and its area files. In a factory repo, `setup-katana-skills` lists the linked repos with their layout and checkout, leaves checks to each linked repo, and picks `resolve-workspace` with every flow. Rerun `/setup-katana-skills` to install it.
