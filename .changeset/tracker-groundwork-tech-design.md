---
"katana-sdlc-skills": minor
---

`issue-tracker` and `setup-katana-skills` gain the tracker groundwork that routing requests through katana builds on:

- The label `needs-design` is now `needs-tech-design`, with no alias. `draft-issue`, `draft-prd`, `check-ready`, `triage-design`, `build-up-spec`, `slice-spec` and `implement-issue` read and offer the new name; rename the label in your tracker, or map it in your label map.
- `issue-tracker` has a twelfth operation, **Move an item**: it sets the tracker state that a `States:` line maps a katana state to, and leaves the state unchanged, saying so, when nothing maps. Every adapter (Linear, GitHub, GitLab, Jira) documents its native move. No flow calls it yet.
- `setup-katana-skills` asks for and records two new tracker lines beside `Tracker:`: `States: <katana state>=<tracker state>, …` and `Triage owner: <handle>`. Its label report names `needs-tech-design`.
- On Linear, an epic's PRD is now a `# Spec` section in the epic's body, as on the other trackers, instead of an attached document. Epics already published keep their attached document until you move it into the body.
