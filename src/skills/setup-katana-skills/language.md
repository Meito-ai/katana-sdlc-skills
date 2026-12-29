# Focused language mode and validation

Read this when invoked as `/setup-katana-skills language`, or when an existing `### Language` subsection or user language input is invalid or unavailable.

An unconfigured repository defaults to English and omits `### Language` from the managed block. Changes apply to new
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

This replaces [SKILL.md](SKILL.md) after the first checks of its step 1: touch no skill, `apm.yml`,
tracker setting, hook or other subsection of `## Katana skills`.

1. **Explore**: read `AGENTS.md` (and `CLAUDE.md` only if it already exists without referencing
   `AGENTS.md`) for the managed block and any `### Language` subsection, validating it
   per [Validation and fallback](#validation-and-fallback). If no managed block exists yet, offer to
   add a minimal managed block (the intro from [agents-block.md](agents-block.md) plus
   `### Language` when non-English) or stop and run `/setup-katana-skills`.
2. **Choose**: settle the preference per [interview.md](interview.md):
   - **Keep** the valid preference, or English when unconfigured (recommended): stop with no writes.
   - **Set / Change** (or **Replace** when the existing subsection is invalid): name a language the
     executing agent understands (choosing English removes `### Language`). Validate per
     [Validation and fallback](#validation-and-fallback) before previewing.
   - **Remove** (when a `### Language` subsection exists): remove `### Language` so the repository
     defaults to English.
3. **Preview and apply**: show the affected file(s), the exact current vs new `### Language`
   subsection (from [agents-block.md](agents-block.md)), and the managed block intro when it is missing
   or outdated, then ask explicit approval. On approval, write only those inside the managed markers and
   leave changes uncommitted. On cancellation, write nothing.
