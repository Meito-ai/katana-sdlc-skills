---
"katana-sdlc-skills": minor
---

Katana's skills now run on native Windows in PowerShell 7 as they do in Bash and Zsh. [Platform support](https://github.com/Meito-ai/katana-sdlc-skills/blob/main/docs/platforms.md) lists the requirements, what was checked for each skill, and the limits.

- `setup-katana-skills` first checks the operating system, the shell and the programs it needs, names what is missing, and settles an interrupted conversion before anything else. What it writes to the repo works on every teammate's system, and a rerun with the same choices changes no file.
- The PR reminder hook of `visual-pr` starts without a shell and also follows PowerShell commands. Rerun `/setup-katana-skills` to update the entry in `.claude/settings.json`; it keeps your other hooks and options.
- `visual-pr` accepts its content as a file (`--input <file>`), which every shell passes on unchanged. `visual-pr` and `wsjf` keep the CRLF line endings of the text they edit.
- `paas-pulumi-infra-setup` writes a runbook whose commands work in Bash, Zsh and PowerShell, and says which run on the servers. An existing Pulumi MCP entry that starts with `sh -c` does not work on Windows without Git Bash: replace it with the new template.
