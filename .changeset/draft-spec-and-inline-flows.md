---
"katana-sdlc-skills": minor
---

Fewer spec skills, and the intake and spec flows no longer shuffle files through a run folder:

- `draft-prd` and `draft-issue` are merged into one skill, `draft-spec`, which takes `level: issue` or `level: epic`. Its parent-PRD input is now `parent-prd`, an epic's current card is `current` (as an issue's already was), and the label plan and grounding report come back in the reply instead of the `labels` and `report` files.
- `restate-input` is gone: `build-up-spec` and `bug-intake` restate their input themselves, and still hand a request of the other kind to each other.
- `check-ready`, `triage-request`, `reproduce-bug` and `survey-area` return their result in the reply, and write it to a file only when you pass `output` (or `triage-notes`). Their text inputs, and those of `draft-slices`, `draft-design` and `outcome-framing`, take inline text or a file path.
- `intake` writes no file at all, and `build-up-spec`, `bug-intake` and `slice-spec` keep results in the conversation, using a scratch directory only for the files `draft-spec`, `outcome-framing`, `draft-slices` and `wsjf` write. A flow hands the next one its decisions and area notes in the conversation, not a folder.
- `intake`'s answer step stays inside `intake`; it is not published as a skill of its own.

If you call these skills from your own orchestrator, rename the inputs above and read the results from the reply, or pass `output`. Run `/setup-katana-skills` after upgrading: it replaces `draft-prd` and `draft-issue` pins with one `draft-spec` pin and removes the `restate-input` pin.
