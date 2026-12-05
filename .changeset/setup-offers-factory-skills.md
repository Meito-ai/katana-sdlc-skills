---
"katana-sdlc-skills": patch
---

`setup-katana-skills` now knows `setup-factory-repo` and `clone-code-repos`. In a factory repo (an `AGENTS.md` with a `<!-- factory-repo:start -->` block) it now lists both, keeps them on a re-run and can remove them. Anywhere else it lists them as unavailable: install `setup-factory-repo` user-scope (`apm install -g`) and run it from the folder that holds your repos.
