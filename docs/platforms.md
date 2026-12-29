# Platform support

Katana's skills run on Windows, macOS and Linux from one shared configuration: the same `apm.yml`,
`apm.lock.yaml`, `AGENTS.md` block and `.claude/settings.json` serve the whole team.

| System | Shell |
| --- | --- |
| Windows | PowerShell 7.4 or later; the checks use the latest stable release. Windows PowerShell 5.1 and preview releases are not supported. |
| macOS, Linux | Bash or Zsh |

## What you need

| Program | Version | Needed for |
| --- | --- | --- |
| [Git](https://git-scm.com/downloads) | 2.31 or later | everything |
| [Node.js](https://nodejs.org) | 20 or later | the scripts that skills ship |
| [APM](https://github.com/microsoft/apm#get-started) | 0.39.x recommended, 0.32.0 minimum | installing skills |
| `gh` or `glab` | see [tracker access](./setup.md#tracker-access) | GitHub or GitLab issues, and pull or merge requests |

Setup checks Git, Node.js and APM before it does anything else. When one is missing or too old, it stops, names
the program and asks you to rerun `/setup-katana-skills` once it is installed.

## Upgrade

Follow [Upgrades](./setup.md#upgrades); the commands are the same in every shell. On Windows, let one person upgrade
and commit `apm.yml` and `apm.lock.yaml` as usual: the lock installs on every system.

An upgrade updates the PR reminder in `.claude/settings.json` in place, so that it also follows commands from the
PowerShell tool. Your own hooks, options and text outside the Katana markers stay. The reminder needs Claude Code
2.1.139 or later.

## When a run stops partway

| What stopped | What to do |
| --- | --- |
| Setup, or `apm install` | Run `/setup-katana-skills` again. It reads what is already done and changes only what is missing. |
| Converting a clone to worktrees | Run `node '<repo>/.bare-conversion/convert.mjs' status '<repo>'`, with the repository's path. It shows what is done and the commands that continue the conversion or roll it back; a new `/setup-katana-skills` run starts there too. The conversion can have moved the skill itself, so the command works without it. Do not delete the folder: it holds your original files. Run its script only if you started a conversion of this clone, because a repository can ship a folder of that name. |
| Creating a bare clone | Run the same command again. It finishes the clone. |
| Building a ticket | Run `/implement-issue <id>` again ([details](./setup.md#continue-an-interrupted-build)). |
| Publishing tickets | Run the same skill again. It finds what was published and continues. |

On Windows, a program that holds a file open can stop a worktree from being moved or removed. The skill says which
folder is held. Close the editor or terminal that uses it, and run the command again.

## Servers stay on Linux

`paas-pulumi-infra-setup` works on your machine, in any supported shell. The servers it describes run Linux, and so do
their first-boot script and the CI workflow it writes. The runbook says which commands run on a server.

## What was checked

**In CI.** Every pull request installs all skills into a new project on Ubuntu and on native Windows with the latest stable
PowerShell 7, repeats the install, and runs the specs of the shipped scripts and a set of installed commands there. The
input holds non-English text, quotes, spaces and CRLF line endings. The run's log names the PowerShell version, which was
7.7.1 when this record was made (December 2026).

**By walkthrough.** An agent followed each skill once in PowerShell 7.7.1 on macOS, in projects whose paths and text
hold spaces and non-English letters. "Commands" means that it ran the skill's commands as written, with stand-ins for
the hosts. "Read" means that the skill has no commands of its own, and the agent read it for steps that need another shell.

| Skill | In CI, on Windows and Linux | Walkthrough |
| --- | --- | --- |
| `setup-katana-skills` | install, repository scan, hook entry | Fresh setup, upgrade of a customised project, rerun, tracker change, interrupted conversion, missing programs |
| `setup-factory-repo` | install, repository scan | Commands: scan, repository creation. The interview, moves and commits were read |
| `clone-code-repos` | install, repository scan | Commands: scan, clone, bare layout, moving a container |
| `resolve-workspace` | install, repository scan | Commands |
| `bare-clone-workflow` | install, clone, conversion, worktree removal | Commands: clone, add, remove, convert, roll back |
| `branch-shutdown` | install, evidence check, worktree removal | Commands, with a local remote |
| `issue-tracker` | install, adapter structure | Commands for GitHub and GitLab. Linear, Jira and custom adapters use a connected server and were read |
| `intake` | install | Read |
| `bug-intake` | install | Commands |
| `build-up-spec` | install | Read |
| `draft-spec` | install | Read |
| `outcome-framing` | install | Read |
| `wsjf` | install, scoring | Commands |
| `slice-spec` | install | Read |
| `survey-area` | install | Commands |
| `check-ready` | install | Read |
| `tech-design` | install | Read |
| `implement-issue` | install | Commands: the git steps. The build itself was read |
| `security-review` | install | Commands |
| `open-pr` | install, host check | Commands. The watch loop was read |
| `check-merge` | install, merge check | Commands |
| `visual-pr` | install, description, reminder hook | Commands. The hook also ran in Claude Code 2.1.352, after a Bash and a PowerShell command |
| `paas-pulumi-infra-setup` | install, detection, MCP entry | Commands, with a stand-in for `pulumi`. No program was generated or deployed |

## Limits

- The checks on Windows run scripts and commands. No agent session on a Windows machine is part of them.
- Calls to GitHub, GitLab, Linear, Jira and Pulumi are simulated.
- macOS has no CI job of its own. Contributors run the same specs there.
- Your project's own build and test commands run as your project defines them. Setup says so when it records one that
  does not work in every shell.
- Third-party tools and skills keep their own platform limits.
- Developing Katana itself (artwork, evaluations, releases) is supported on macOS and Linux only.
