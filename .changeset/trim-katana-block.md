---
"katana-sdlc-skills": patch
---

`setup-katana-skills` writes a shorter `## Katana skills` block: only the always-on rules and your repo's
facts. The lines that pointed at `issue-tracker`, `wsjf`, `slice-spec` and `implement-issue` are gone,
since each skill's own description already says when to use it. Every subsection heading and every
`Tracker:`, `Backlog:`, `WSJF scope:`, `Knowledge base:`, `Checks:` and similar line stays where the skills
read it. Re-run `/setup-katana-skills` to shrink an existing block; the old one keeps working.
