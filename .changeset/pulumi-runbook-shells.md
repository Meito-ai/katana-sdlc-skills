---
"katana-sdlc-skills": patch
---

`paas-pulumi-infra-setup` writes a runbook whose local commands work in Bash, Zsh and PowerShell 7, and says which ones run on the servers. The Pulumi MCP entry starts through Node.js instead of `sh`, and no longer writes your token to a file. To use an existing entry on Windows, replace it with the new template.
