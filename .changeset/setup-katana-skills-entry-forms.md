---
"katana-sdlc-skills": patch
---

`setup-katana-skills` now reads katana entries in all three forms an install writes (marketplace, one-line and `git:` subpath), adds the skills you pick in the same form as its own entry, and removes them in any form. Rerunning it is the upgrade path: it moves every installed katana skill to the tag it is pinned at itself, keeping each entry's form, so after `apm install setup-katana-skills@katana` one `/setup-katana-skills` brings the rest along. It now asks for apm 0.32.0 or later.
