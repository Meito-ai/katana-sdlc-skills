# Template: the `## Katana skills` block

Written by step 6 of [SKILL.md](SKILL.md). Keep the markers, the heading and the intro line, and the
subsections of the chosen skills only. Keep a chosen skill's subsection even when no line is left under
it: the skills record their lines there.

| Subsection | Kept when one of these is chosen |
|---|---|
| `### Worktrees` | `bare-clone-workflow` |
| `### Branch shutdown` | `branch-shutdown` |
| `### Issue tracker` | `issue-tracker` |
| `### WSJF` | `wsjf` |
| `### Backlog items` | `build-up-spec`, `tech-design`, `slice-spec`, `bug-intake`, `intake` |
| `### Implementation` | `implement-issue`, `check-change`, `verify-behavior`, `verify-change`, `create-verification-map`, `tech-design` with a formal model setting, or an existing `Verification:` line |
| `### PR descriptions` | `visual-pr` |

A line that only names a model-invoked skill does not belong here: its description already does that.
The `/build-up-spec`, `/tech-design`, `/bug-intake`, `/intake` and `/create-verification-map` lines stay because those skills
are user-invoked, so the block is the agent's only pointer to them.

`{{verification}}` is the existing `Verification:` line's value, verbatim: a custom path or `none` survives a
rewrite. Setup never adds the line itself; `create-verification-map` writes it once the user approves a pack.
The repo has **no pack yet** when it has no `Verification:` line, or one naming a directory without a
`README.md`; `none` is an opt-out, not a missing pack.

Fill every `{{...}}` (a `<...>` is literal text; keep it). Drop a line marked `[if ...]` when its
condition is false, and strip the marker when it is true.

In the bootstrap sentence, `{{copy-files}}` lists the files to copy, each followed by `when <condition>`
when the user gave one (e.g. `.claude/skills/` when the sibling's `apm.lock.yaml` matches).
`{{symlink-files}}` lists each link as `<link>` -> `<target>`, the target relative to the link's own
directory. Drop the copy or the symlink clause when its list is empty.

````markdown
<!-- katana-skills:start -->
## Katana skills

Installed with apm from `Meito-ai/katana-sdlc-skills`; `/setup-katana-skills` adds or removes them and
rewrites this block.

### Worktrees

This repo is worked in a bare-clone layout: one sibling worktree per branch. Each agent session stays
on the branch of the worktree it started in; a new branch is a new worktree, created with the
`bare-clone-workflow` skill, since `git checkout -b` or `git switch` would hijack a directory another
session may hold. Branch names contain no `/`: each becomes a directory name.
Bootstrap a new worktree: copy {{copy-files}} from a sibling worktree, symlink {{symlink-files}}, run
`{{install-command}}`, then `{{verify-command}}`.
[if workspace file] At session start, confirm the current branch has a folder entry in
`../{{container}}.code-workspace`, and add it if missing.

### Branch shutdown

Retire a branch only with the `branch-shutdown` skill, run from the `{{default-branch}}` worktree.

### Issue tracker

[if tracker, and tracker lines in the block] Tracker: {{tracker}}
[if board, and tracker lines in the block] Board: {{board}}
[if states, and tracker lines in the block] States: {{states}}
[if tracker lines local] Tracker lines: local, see {{local-file}}.

### WSJF

[if wsjf scope, and tracker lines in the block] WSJF scope: {{wsjf-scope}}.

### Backlog items

[if build-up-spec] Shape new epics and issues with `/build-up-spec`.
[if tech-design] Settle technical design independently with `/tech-design <id>` before implementation or slicing.
[if bug-intake] Turn a bug report into an agent-sized issue with `/bug-intake`. It publishes a clear bug without asking, and closes a duplicate report.
[if intake] Route any incoming request with `/intake`.
[if build-up-spec or tech-design or slice-spec] A feature that needs a UI design carries `needs-ui-design`: it stops the build, not the slicing. A designer attaches the design under the item's `## Sources` and removes the label.
[if knowledge base] Knowledge base: {{knowledge-base}}.
[if backlog, and tracker lines in the block] Backlog: {{backlog}}.

### Implementation

[if knowledge base, and no Backlog items subsection] Knowledge base: {{knowledge-base}}.
[if checks] Checks: {{checks}}.
[if e2e] E2E: {{e2e}}.
[if mutation] Mutation: {{mutation}}.
[if formal model] Formal model: {{formal-model}}.
[if verification] Verification: {{verification}}
[if create-verification-map, and no pack yet] Give this repo its first verification pack with `/create-verification-map`.

### PR descriptions

Write every PR's description with the `visual-pr` skill once the PR is open, and refresh it after each
push to its branch.
<!-- katana-skills:end -->
````
