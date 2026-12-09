---
"katana-sdlc-skills": minor
---

`bug-intake` now puts every missing fact into one numbered inquiry, and no longer previews or grills:

- When a person runs it, the inquiry is asked in the conversation, as many rounds as it takes, until they answer or tell it to proceed. Told to proceed, it publishes with the gaps left as placeholders and `needs-info`.
- When nobody runs it, the inquiry is posted as a triage-notes comment with `needs-info`, and your tracker handles notifications.
- The spec gate and preview are gone, and `bug-intake` no longer needs `grilling` from `mattpocock/skills`. A bug that fails to reproduce always asks.
- A confirmed bug published `ready-for-agent` ends with `/implement-issue <id>`.
- Run again on an issue nobody has replied to, it ends `blocked: no reply yet` and posts nothing.
- With no `Backlog:` line and nobody at the keyboard, it ends `blocked: no Backlog line`.
