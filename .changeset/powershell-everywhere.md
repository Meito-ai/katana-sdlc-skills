---
"katana-sdlc-skills": patch
---

`setup-katana-skills` and every other skill now run on native Windows in PowerShell 7 as they do in Bash and Zsh. [Platform support](https://github.com/Meito-ai/katana-sdlc-skills/blob/main/docs/platforms.md) lists the requirements, what was checked for each skill, and the limits.

- Setup first checks the shell and the programs it needs, names what is missing, and settles an interrupted worktree conversion before anything else.
- What it writes to the repo works on every teammate's system. A rerun with the same choices changes no file.
