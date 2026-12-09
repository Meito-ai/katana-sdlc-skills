---
"katana-sdlc-skills": minor
---

`bug-intake` now asks the reporter, never the person running it:

- Every missing fact (a placeholder in the criteria, an unsourced expected behaviour, a provisional answer, a condition that may differ after a failed reproduction) goes into one reporter inquiry. It is asked in the conversation when the reporter is there, in at most two rounds, and otherwise posted as triage notes that mention the item's creator, or the `Triage owner:` when the creator is not a person, with `needs-info`.
- The spec gate and its preview are gone, and so is the `grilling` dependency: `bug-intake` no longer needs `mattpocock/skills`. A failed reproduction always asks the reporter, with no pick to stop.
- A confirmed reproduction settles intake's provisional goal and kind lines. A confirmed bug published `ready-for-agent` ends with `/implement-issue <id>`.
- A resumed run that finds no reply after the latest triage notes ends `blocked: no reply yet` and posts nothing.
- With no `Backlog:` line and no person running it, it ends `blocked: no Backlog line`; a person is asked for the target.
