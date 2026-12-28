---
"katana-sdlc-skills": patch
---

`check-ready` and `intake` no longer send a ticket to slicing because of its size, and `implement-issue` builds it as it stands. If one requirement is blocked, `implement-issue` finishes the others, reports the gap and has `open-pr` open drafts that name it.
