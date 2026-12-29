# Template: the `## Katana skills` block

Written by step 6 of [SKILL.md](SKILL.md). Keep the markers, the heading, the intro line,
`### Language` when configured, and only the subsections of chosen skills. Keep a chosen skill's
subsection even when empty if skills record lines there.

| Subsection | Kept when |
|---|---|
| `### Language` | a non-English language is configured ([language.md](language.md)) |
| `### Worktrees` | `bare-clone-workflow` |
| `### Branch shutdown` | `branch-shutdown` |
| `### Issue tracker` | `issue-tracker`, or tracker lines are kept |
| `### WSJF` | `wsjf` |
| `### Backlog items` | `build-up-spec`, `tech-design`, `ux-design`, `slice-spec`, `bug-intake`, `intake` |
| `### Slicing` | `slice-spec` |
| `### Implementation` | `implement-issue` |
| `### PR descriptions` | `visual-pr` |

Fill every `{{...}}` (keep `<...>` literal). Drop lines marked `[if ...]` when false, and strip the
marker when true.

````markdown
<!-- katana-skills:start -->
## Katana skills

Installed with apm from `Meito-ai/katana-sdlc-skills`; `/setup-katana-skills` adds or removes them
and rewrites this block.

- **Language default and fallback:** Default is English when `### Language` is absent. Whenever a
  `### Language` heading exists below, verify it names one valid, available language; if it is
  empty, malformed, or unavailable, open your reply with an explicit warning about the invalid
  language configuration before continuing in English.
- **Preservation:** Preserve existing specifications' language on refinement. When resuming
  interrupted publication, reuse the originally approved titles and wording to reconcile existing
  tickets without duplication even if the language preference changed or was removed (pause for
  confirmation if they cannot be recovered; material edits require renewed approval).

### Language

Use {{language}} for conversations, interviews, recommendations, and approval questions. Accept
answers and explicit numbered-gate approvals in {{language}} under existing approval rules
(explicit active-gate approval only; never ambiguous replies, blanket consent, or superseded
revisions). A personal conversational override applies to conversation only, keeping the
repository's specification language unchanged.

Write new ticket and epic titles, business descriptions, requirements, child tickets, and
acceptance criteria (including EARS phrasing) in {{language}} alone.

Keep source code, technical identifiers, technical design, PR descriptions, skill names, commands,
structural headings, IDs (`R1`, `AC1`, `Q1`, `r1`), placeholders (`[add ...]`), workflow labels,
readiness rules, and machine-readable markers unchanged. Use the repository glossary for business
terminology.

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
[if bug-intake] Turn a bug report into an issue with `/bug-intake`.
[if intake] Route any incoming request with `/intake`.
[if not implement-issue] `implement-issue` is not installed. Before picking up an issue or naming `/implement-issue`, say that `/setup-katana-skills` adds it with **Build an issue**, and wait unless the user already chose to go on without it.
[if build-up-spec or tech-design or ux-design or slice-spec] A feature that needs a UI design carries `needs-ui-design`: it stops implementation, not slicing. A designer attaches the approved design under `## Sources` and removes the label.
[if knowledge base] Knowledge base: {{knowledge-base}}.
[if backlog, and tracker lines in the block] Backlog: {{backlog}}.

### Slicing

Slicing: {{slicing}}
Feature toggles: {{toggle-solution-and-setting}}

### Implementation

[if knowledge base, and no Backlog items subsection] Knowledge base: {{knowledge-base}}.
[if checks] Checks: {{checks}}.
[if e2e] E2E: {{e2e}}.

### PR descriptions

Write every GitHub PR description with `visual-pr` once the PR is open, and refresh it after each
push to its branch.
<!-- katana-skills:end -->
````
