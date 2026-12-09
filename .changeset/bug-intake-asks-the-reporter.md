---
"katana-sdlc-skills": minor
---

`bug-intake` now asks the reporter, never the person running it:

- Whatever is missing from a bug report goes into one numbered inquiry. When the reporter is in the conversation it is asked there, in at most two rounds. Otherwise it is posted as a triage-notes comment that mentions the item's creator, or the `Triage owner:` when the creator is a bot, and the issue gets `needs-info`.
- There is no spec gate or preview any more, and `bug-intake` no longer needs `grilling` from `mattpocock/skills`. A bug that fails to reproduce always goes back to the reporter.
- A confirmed bug published `ready-for-agent` ends with `/implement-issue <id>`.
- Run again on an issue nobody has replied to, it ends `blocked: no reply yet` and posts nothing.
- With no `Backlog:` line and nobody at the keyboard, it ends `blocked: no Backlog line`.
