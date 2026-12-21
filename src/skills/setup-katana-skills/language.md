# Focused language mode and validation

Read this when invoked as `/setup-katana-skills language` (or asked to change language settings), or
when an existing `### Language` subsection or user language input is invalid or unavailable.

An unconfigured repository defaults to English and omits `### Language` from the managed block. Any
language the executing agent understands is supported (for example, Russian). Changes apply to new
conversations and new specifications only: never translate or modify existing backlog items.

## Validation and fallback

A valid language configuration names one concrete natural language the executing agent understands.
If an existing `### Language` subsection is empty, contradictory, malformed, or names an unavailable
language — or if the user supplies an empty, ambiguous, non-language, or unavailable value:

- Report the invalid or unavailable language configuration clearly and fall back to English for this
  session.
- Never write an invalid `### Language` subsection; preserve any prior valid configuration on disk
  until the user approves a valid replacement or removal, and re-ask or let the user cancel.

## Focused language mode (`/setup-katana-skills language`)

When invoked as `/setup-katana-skills language` or asked to change language settings, replace steps
1–7 of [SKILL.md](SKILL.md): skip skill selection, migrations, upgrades, `apm.yml`, `apm install`,
tracker settings, hooks, and every other subsection of `## Katana skills`.

1. **Explore**: read `AGENTS.md` (and `CLAUDE.md` only if it already exists without referencing
   `AGENTS.md`) for `<!-- katana-skills:start -->` and any `### Language` subsection, validating it
   per [Validation and fallback](#validation-and-fallback). If no managed block exists yet, offer to
   add a minimal managed block (the intro from [agents-block.md](agents-block.md) plus
   `### Language` when non-English) or stop and run `/setup-katana-skills`.
2. **Choose**: settle the preference per [interview.md](interview.md):
   - **Keep** (when a valid preference exists; recommended): stop with no writes.
   - **Keep English** (when unconfigured; recommended): stop with no writes.
   - **Set / Change** (or **Replace** when the existing subsection is invalid): name a language the
     executing agent understands (choosing English removes `### Language`). Validate per
     [Validation and fallback](#validation-and-fallback) before previewing.
   - **Remove** (when a `### Language` subsection exists): remove `### Language` so the repository
     defaults to English.
3. **Preview and apply**: show the affected file(s) and the exact current vs new `### Language`
   subsection (from [agents-block.md](agents-block.md)), plus the managed block intro if missing or
   outdated (or the minimal managed block when creating one), and ask explicit approval before
   writing. On approval, write or refresh only the managed intro (when missing or outdated) and
   `### Language` inside the managed markers — leaving `apm.yml`, `apm.lock.yaml`, installed skills,
   unrelated subsections, and all prose outside the markers untouched — and leave changes
   uncommitted. On cancellation, write nothing and preserve the previous configuration.
