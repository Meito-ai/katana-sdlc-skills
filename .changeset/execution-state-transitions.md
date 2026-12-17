---
"katana-sdlc-skills": patch
---

`implement-issue`, `repair-pr`, `setup-katana-skills` and `issue-tracker` now support optional, independent `in-progress` and `in-review` board transitions under `States:`:

- `setup-katana-skills` offers `in-progress` and `in-review` independently during fresh setup and `/setup-katana-skills tracker` reconfiguration, so either move can be opted into or left to native automation.
- `implement-issue` moves eligible items to `in-progress` immediately before the first build (including across repositories), leaves the board state unchanged if work stops before publication, and moves to `in-review` once every expected PR (including any home map PR) is published, open and non-draft.
- `repair-pr` reconciles later observations as writer (such as a draft PR promoted to ready for review or a pending tracker write after an interrupted run) without consuming repair cycles.
- `issue-tracker` Move an item preserves non-workflow labels (including `ready-for-agent`), uses conditional writes where supported, and verifies moves by reading the item back to report observed conflicts. Existing configurations remain unchanged until you opt in.
