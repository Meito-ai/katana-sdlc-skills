---
"katana-sdlc-skills": minor
---

`issue-tracker` gains a `Board:` line and checks each item's own workflow before moving it:

- **GitHub board moves now need `Board: <owner>/<number>`**, which names the Project the moves use, apart from where items are filed. Run `/setup-katana-skills tracker` to set it; without it, GitHub moves are skipped and reported. An issue from outside the `Backlog:` repo moves only when it is already on that Project.
- Every adapter's **Move an item** checks the item's own workflow (its team, project or board). An item filed outside the default project still moves when its workflow has the state. Otherwise the move is skipped and reported, and the tracker lines stay unchanged.
- `States: none` records a deliberate labels-only choice: flows set labels and move nothing.
