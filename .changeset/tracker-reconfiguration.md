---
"katana-sdlc-skills": minor
---

`setup-katana-skills` can now change tracker settings without reinstalling anything:

- Run `/setup-katana-skills tracker`, or ask during setup to change tracker settings. Focused mode skips skill selection and installation. It lets you keep, change or remove the tracker, change the team, project or board, edit state mappings or WSJF scope, move the settings between the committed block and a local file, refresh a custom adapter, or verify access. Every change is previewed first and nothing is written until you confirm.
- Full setup now shows the current tracker settings and recommends keeping them. The state mapping step shows current and proposed destinations for all six states, flags ones the workflow no longer has, and records a deliberate labels-only choice as `States: none`.
- `issue-tracker` gains a `Board:` line for trackers that file and move items in different places. **GitHub board moves now need `Board: <owner>/<number>`**, which names the Project. Rerun `/setup-katana-skills tracker` to set it, or GitHub moves are skipped and reported.
- Every adapter's **Move an item** checks the item's own workflow (its team, project or board). An item filed outside the default project still moves when its workflow has the state. Otherwise the move is skipped and reported, and the tracker lines stay unchanged.
