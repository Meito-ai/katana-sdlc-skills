---
"katana-sdlc-skills": patch
---

`setup-katana-skills` now asks what you want to do: **Plan work**, **Build an issue**, **Full workflow** or individual skills. It lists the Katana and upstream skills behind each choice before it installs them.

- **Plan work** leaves out the delivery skills. `intake` no longer brings `implement-issue` with it: pick **Full workflow** to get both.
- When you ask to implement an issue without the delivery skills, Katana says how to add them and leaves the issue and your code alone. Rerun `/setup-katana-skills` and pick **Build an issue**.
- `wsjf` scoring starts off on a new installation. Select it during setup to turn it on.
- An upgrade keeps the current skills you installed, your scoring choice and the scores on your tickets.
