---
"katana-sdlc-skills": patch
---

`intake` answers local questions directly, and planning starts from what it already found.

- A clear question the repository can answer gets a cited answer with no tracker setup, tracker call or readiness check. Questions about the tracker and reports of broken behaviour keep their paths.
- `build-up-spec` and `bug-intake` reuse the sources, area notes, workspace and duplicate search `intake` hands over. They refresh only what a changed request, target or source put out of date.
- Both run a fresh duplicate search right before publishing, and show a new match before creating an issue. `bug-intake` had no such check before.
