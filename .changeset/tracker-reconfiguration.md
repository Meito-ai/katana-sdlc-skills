---
"katana-sdlc-skills": patch
---

`setup-katana-skills` can now change tracker settings without reinstalling anything:

- Run `/setup-katana-skills tracker`, or ask during setup to change tracker settings. Focused mode skips skill selection and installation. It lets you keep, change or remove the tracker, change the team, project or board, edit state mappings or WSJF scope, move the settings between the committed block and a local file, refresh a custom adapter, or verify access. Every change is previewed first and nothing is written until you confirm.
- Full setup now shows the current tracker settings and recommends keeping them. It flags state mappings the workflow no longer has, and still asks for settings a newly picked skill needs. Declining lets you change the settings in the same run, then setup carries on.
- The state mapping step shows current and proposed destinations for all six states, and records a deliberate labels-only choice as `States: none`.
