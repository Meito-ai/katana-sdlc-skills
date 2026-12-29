---
"katana-sdlc-skills": minor
---

`visual-pr`'s reminder hook now also follows pushes and new PRs from the PowerShell tool, and starts without a shell. Rerun `/setup-katana-skills` to update the entry in `.claude/settings.json`; your other hooks and options stay. The script accepts its content as a file (`--input <file>`) and keeps the CRLF line endings of the description it edits, as `wsjf` does for a ticket.
