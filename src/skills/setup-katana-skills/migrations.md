# Moved paths and local skills

Read this when `apm.yml` pins a katana skill at an old path, or a local skill has a katana skill's name.

## Moved paths

Skills once published under an area folder. A consumer's `apm.yml` may still pin the old path, which no
longer exists at the new tags:

| Old `<path>` | New `<path>` |
|---|---|
| `sdlc/branch-management/bare-clone-workflow` | `sdlc/utilities/bare-clone-workflow` |
| `sdlc/branch-management/branch-shutdown` | `sdlc/utilities/branch-shutdown` |
| `sdlc/code-review/visual-pr` | `sdlc/atomic/visual-pr` |
| `sdlc/feature-management/outcome-framing` | `sdlc/atomic/outcome-framing` |
| `sdlc/feature-management/issue-tracker` | `sdlc/adapters/issue-tracker` |
| `sdlc/feature-management/wsjf` | `sdlc/atomic/wsjf` |
| `sdlc/feature-management/build-up-spec` | `sdlc/flows/build-up-spec` |
| `sdlc/feature-management/slice-spec` | `sdlc/flows/slice-spec` |
| `sdlc/feature-management/bug-intake` | `sdlc/flows/bug-intake` |
| `sdlc/implementation/implement-issue` | `sdlc/flows/implement-issue` |
| `sdlc/flows/bare-clone-workflow` | `sdlc/utilities/bare-clone-workflow` |
| `sdlc/flows/branch-shutdown` | `sdlc/utilities/branch-shutdown` |
| `sdlc/flows/issue-tracker` | `sdlc/adapters/issue-tracker` |
| `sdlc/atomic/triage-design` | `sdlc/atomic/triage-tech-design` |
| `sdlc/atomic/formal-model` | `sdlc/atomic/draft-design` |
| `sdlc/atomic/record-adrs` | `sdlc/atomic/build-issue` |
| `sdlc/atomic/update-docs` | `sdlc/atomic/build-issue` |

An entry in any of the three forms in `skills.md` whose `<path>` is in this table is installed all the
same: it is the skill, at its old path.

- **Step 2**: list each such entry first, before anything is written: `<old path>` -> `<new path>`,
  with its ref as it stands. The user's yes to the plan covers the rewrite.
- **Step 5**: Rewrite each entry at an old path to its new path, keeping the entry's form: the `<path>`
  in its `git:` value, its `path:` value or its string. When the new path is already pinned in `apm.yml`
  (as with a merged skill), remove the old path with `apm uninstall` instead of duplicating the entry.
  Its ref moves to setup's with every other entry, and must: the new path does not exist at the tag the
  old entry pins.

## Merged and retired skills

Some skills were merged into another, or folded into the flows that called them. No skill is published
at the old path at the new tags:

| Old `<path>` | Now |
|---|---|
| `sdlc/atomic/draft-prd` | merged into `sdlc/atomic/draft-spec` |
| `sdlc/atomic/draft-issue` | merged into `sdlc/atomic/draft-spec` |
| `sdlc/atomic/restate-input` | folded into `build-up-spec` and `bug-intake` |

An entry whose `<path>` is in this table counts as installed for what replaces it: a merged skill
pre-selects the skill it merged into, and a folded one the flows it folded into.

- **Step 2**: list each such entry first, beside the moved paths: `<old path>` -> what replaces it. The
  user's yes to the plan covers the change.
- **Step 5**: remove each such entry (`apm uninstall` with its old `<path>`, as `skills.md` says), and
  add what replaces it once, at setup's ref, unless an entry for it is already there.

## Local skills

`apm.yml` entries `./<path>` (e.g. `./.apm/skills/branch-shutdown`) and directories under
`.apm/skills/`, whose skill name equals a katana skill's name. apm deploys `.apm/skills/` from the
project root even without an entry.

- **Step 2**: when a picked skill has a same-name local skill, name it and recommend removing it: two
  skills with one name cannot both deploy.
- **Step 5**: for each local skill the user agreed to remove, delete its directory, its `apm.yml` entry,
  and its deployed output (`.claude/skills/<name>/`, `.agents/skills/<name>/`). The output is generated
  by apm, but apm keeps files it no longer owns as user-edited, so the katana copy would never land.
  First confirm the output is gitignored (`git check-ignore`); when it is tracked, stop and ask.
