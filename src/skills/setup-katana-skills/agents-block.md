# Template: the `## Katana skills` block

Written by step 6 of [SKILL.md](SKILL.md). Keep the markers, the heading, the intro line,
`### Language` when configured, and only the subsections of chosen skills. Keep a chosen skill's
subsection even when empty if skills record lines there.

| Subsection | Kept when |
|---|---|
| `### Language` | a non-English language is configured ([language.md](language.md)) |
| `### Worktrees` | `bare-clone-workflow` |
| `### Branch shutdown` | `branch-shutdown` |
| `### Issue tracker` | `issue-tracker` |
| `### WSJF` | `wsjf` |
| `### Backlog items` | `build-up-spec`, `tech-design`, `slice-spec`, `bug-intake`, `intake` |
| `### Implementation` | `implement-issue` |
| `### PR descriptions` | `visual-pr` |

A line that only names a model-invoked skill does not belong here: its description already triggers
it. `/build-up-spec`, `/bug-intake`, and `/intake` stay because they are user-invoked entry points.

Fill every `{{...}}` (keep `<...>` literal). Drop lines marked `[if ...]` when false, and strip the
marker when true. Never touch user prose outside the markers or delete consumer-authored docs,
verification maps, ADRs, tests, or runbooks.

````markdown
<!-- katana-skills:start -->
## Katana skills

Installed with apm from `Meito-ai/katana-sdlc-skills`; `/setup-katana-skills` adds or removes them
and rewrites this block.

### Language

Use {{language}} for conversations, interviews, recommendations, and approval questions; accept
answers and explicit approvals to numbered gates in {{language}} while keeping all approval
restrictions (no ambiguous replies, blanket consent, or approval of superseded revisions). A
personal conversational language override affects conversation only and does not change the
repository's specification language.

Write new ticket and epic titles, business descriptions, requirements, child tickets, and
acceptance criteria in {{language}} (single language, no bilingual copies). Preserve the language of
existing specifications when refining them, and reuse approved {{language}} titles and wording when
resuming publication (material changes require renewed approval).

Keep source code, technical identifiers, technical design, PR descriptions, skill names, commands,
structural headings, requirement and AC IDs (`R1`, `AC1`), gate and revision IDs (`Q1`, `r1`),
placeholders (`[add ...]`), workflow labels, and machine-readable markers unchanged. Use the repository glossary for business terminology
while keeping technical identifiers in their original spelling. If this language setting is invalid
or unavailable, fall back to English and report the invalid configuration.

### Worktrees

This repo is worked in a bare-clone layout: one sibling worktree per branch. Each agent session
stays on the branch of the worktree it started in; a new branch is a new worktree, created with
`bare-clone-workflow`, since `git checkout -b` or `git switch` would hijack a directory another
session may hold. Branch names contain no `/`: each becomes a directory name.
Bootstrap a new worktree: copy {{copy-files}} from a sibling worktree, symlink {{symlink-files}},
run `{{install-command}}`, then `{{verify-command}}`.
[if workspace file] At session start, confirm the current branch has a folder entry in
`../{{container}}.code-workspace`, and add it if missing.

### Branch shutdown

Retire a branch only with `branch-shutdown`, run from the `{{default-branch}}` worktree.

### Issue tracker

[if tracker, and tracker lines in the block] Tracker: {{tracker}}
[if board, and tracker lines in the block] Board: {{board}}
[if states, and tracker lines in the block] States: {{states}}
[if tracker lines local] Tracker lines: local, see {{local-file}}.

### WSJF

[if wsjf scope, and tracker lines in the block] WSJF scope: {{wsjf-scope}}.

### Backlog items

[if build-up-spec] Shape new epics and issues with `/build-up-spec`.
[if bug-intake] Turn a bug report into an agent-sized issue with `/bug-intake`.
[if intake] Route any incoming request with `/intake`.
[if build-up-spec or tech-design or slice-spec] A feature that needs a UI design carries `needs-ui-design`: it stops implementation, not slicing. A designer attaches the design under `## Sources` and removes the label.
[if knowledge base] Knowledge base: {{knowledge-base}}.
[if backlog, and tracker lines in the block] Backlog: {{backlog}}.

### Implementation

[if knowledge base, and no Backlog items subsection] Knowledge base: {{knowledge-base}}.
[if checks] Checks: {{checks}}.
[if e2e] E2E: {{e2e}}.

### PR descriptions

Write every GitHub PR description with `visual-pr` once the PR is open, and refresh it after each
push to its branch.
<!-- katana-skills:end -->
````
