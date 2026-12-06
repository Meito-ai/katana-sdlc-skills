# The factory repo's AGENTS.md

Read when drafting step 3's full `AGENTS.md` text and writing it in step 4. `CLAUDE.md` holds only
`@AGENTS.md`, so every harness reads the same instructions.

## Shape

```markdown
# AGENTS.md

New here? Run `apm install`, then `/clone-code-repos`.

<one short paragraph: what this repo is, who it is shared with (from step 1), and that child repos
never reference it back>

<!-- factory-repo:start -->
## Other Repos

`../<dir>` is relative to the factory repo itself, which is its container in the bare-clone layout,
never one of its worktrees: every repo sits beside it, in the team folder.

<name> (<what it is>): ../<dir>. Clone from <remote> if missing.
<one line per chosen repo, in the format Pointer format in SKILL.md gives -- or, past about 20 repos,
one link per area file instead, as area-pointers.md says>

## Working in another repo

Read that repo's own `AGENTS.md` (and `CLAUDE.md`) first and follow it, not this file. Load its
skills with `/add-dir` or by reading them at their path; its own hooks do not fire from here, so run
its checks (build, typecheck, tests) yourself before calling work done.
<!-- factory-repo:end -->
```

## Rules

- The onboarding line is the first line of the file, outside the managed block, so a brand-new
  teammate sees it before anything else.
- Everything between `<!-- factory-repo:start -->` and `<!-- factory-repo:end -->` is rewritten whole
  on every run of this skill; everything outside it is the user's, and a rerun leaves it
  byte-for-byte.
- A pointer never points back at a child repo's copy of something the factory repo now holds: the
  pointer line names the repo itself, not the moved item.
- `<what it is>` is a short phrase (service, library, infra, docs), not a sentence.
