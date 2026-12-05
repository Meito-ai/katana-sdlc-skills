---
"katana-sdlc-skills": patch
---

`setup-factory-repo` now says where each run starts. The first run starts from the folder that holds your repos, with the skill installed user-scope (`apm install -g`). Every rerun starts from inside the factory repo, whose own `apm.yml` declares the skill. Before, its instructions also said never to run it from inside a repo.
