# 5. Workspace mechanics run as skill-local Node.js scripts, one implementation for every platform

Status: accepted, 2026-12-28

## Context

Cloning into the bare layout was a Bash script. Converting a clone, rolling back and retiring a branch
were shell snippets an agent typed. None of that runs in PowerShell, and the snippets had failure modes on
every platform: a failed `git diff` in a pipeline printed nothing, which read as "the work survived", and
a conversion cut short left its only backup in a temporary folder that only that conversation knew.

## Decision

- Commands that are already portable stay plain `git` and `gh` calls in the skill's Markdown.
- Filesystem work, parsing and checks that guard a deletion are dependency-free Node.js modules inside the
  skill. Node.js is already required by Katana's other scripts. They read git's machine-readable output and
  start programs without a shell.
- Decisions and approvals stay in Markdown. A script refuses and says why. It never asks, and never
  takes a general "force".
- A deletion needs something found, not the absence of a complaint: a failed check ends without a verdict.
- An operation that spans several steps can be continued by another session. It reads the disk first,
  repeats nothing that is done, and stops at files it did not write. A conversion keeps its journal,
  its backup and a copy of its script inside the repository's folder until `finish`. Backup and
  worktree are then on one volume, so moving files is a rename. The journal also records which folder on
  disk it was written for, because a repository can ship a folder of that name but cannot know that.

## Alternatives

- **A Bash and a PowerShell version of each script**: two copies of the safety logic, tested separately.
- **One shared library package**: skills install independently, by subpath, and cannot depend on each
  other. The one file two skills need is copied and checked for drift, as `inventory.mjs` is.
- **Instructions only**: an agent would redo the ordering, journal and comparisons each time, and no
  offline test could cover an interrupted run.

## Consequences

The skills need Node.js 20 and Git 2.31. An in-place conversion needs free disk space for a second copy
of the untracked files until `finish`. It refuses submodules, linked worktrees, and files with hidden
local changes, which the shell steps passed over silently. A workspace file with comments is not rewritten.
