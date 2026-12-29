---
"katana-sdlc-skills": patch
---

`open-pr` now finds and resolves conflicts between a PR and its base branch.

- It checks for conflicts before every push, and merges the base forward when there are any. It never rebases or force-pushes.
- It reads the merge state on every poll of the watch, so a conflicted PR that runs no CI no longer looks like one waiting for checks.
- When nobody has decided which side of a conflict wins, it pushes nothing and reports the files, both sides and the decision needed.
- A PR that conflicts with its base is never reported as a success.
