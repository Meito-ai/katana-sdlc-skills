---
"katana-sdlc-skills": patch
---

`open-pr` sees inline review comments on GitHub while it watches. It used to ask `gh pr view` for a field that doesn't exist, which could make every poll fail. It now also reacts as soon as something changes, and reads a thread again before each reply and each resolution.
