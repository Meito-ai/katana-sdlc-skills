---
"katana-sdlc-skills": patch
---

Interviews ask fewer, clearer questions and approvals bind to what you saw:

- `build-up-spec`, `bug-intake`, `tech-design`, `implement-issue`, `setup-katana-skills`, `setup-factory-repo` and `clone-code-repos` share one interview guide: every question is `❓ **Q<n> — …**` with lettered options or yes/no and a bolded recommendation, numbers never get reused, and `Q3 B, Q4 Yes` or `Yes to all` answer only the questions addressed.
- Each design draft shown is a numbered revision (`r1`, `r2`, …). A material edit lists what changed and needs its own `Approve design revision r<n>?`; publication asks `Approve publication?` separately, and `Yes to all` approves neither.
- `draft-spec` walks every wait, timeout, retry limit, failure and handoff back to who continues and where, or marks it terminal, before design.
- `survey-area` reads a workflow or product the request cites as a model at its primary source and records what it does, what needs configuration and what stays unverified.
- `draft-design` names every caller (the starting flow, people who need the capability on their own, any external orchestrator) before comparing designs, and asks about a formal model only when tests and evals cannot cover the invariant.
- `issue-tracker` keeps search output bounded (id, title and state; every page; deduplicated) and checks each saved write against the approved fields and relations.
