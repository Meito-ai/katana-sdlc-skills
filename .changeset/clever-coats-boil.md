---
"katana-sdlc-skills": patch
---

`setup-factory-repo` and `clone-code-repos` now carry their own question rounds and no longer install `grilling` with them. A user-wide install no longer fails with `conflicts with unmanaged file '.claude/skills/grilling/SKILL.md'` when another skill manager already put `grilling` there. Nothing to do on upgrade: an apm-managed `grilling` they installed before stays where it is, and nothing else needs it.
