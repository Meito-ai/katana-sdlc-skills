---
"katana-sdlc-skills": minor
---

`bug-intake` now puts every missing fact into one numbered reporter inquiry, and no longer previews or grills:

- When the bug names a reporter (the tracker item's reporter, or one the caller passes), the inquiry is posted as a comment that mentions them, and the issue gets `needs-info`. Nobody running the flow is asked.
- When no reporter is known, the person running the flow is asked in the conversation, as many rounds as it takes, until they answer or tell it to proceed. Told to proceed, it publishes with the gaps left as placeholders and `needs-info`.
- When no reporter is known and nobody is running the flow, it posts the questions untagged with `needs-info`, and the tracker decides whom to ping.
- The spec gate and preview are gone, and `bug-intake` no longer needs `grilling` from `mattpocock/skills`. A bug that fails to reproduce always goes back to the reporter.
- A confirmed bug published `ready-for-agent` ends with `/implement-issue <id>`.
- Run again on an issue nobody has replied to, it ends `blocked: no reply yet` and posts nothing.
- With no `Backlog:` line and nobody at the keyboard, it ends `blocked: no Backlog line`.
