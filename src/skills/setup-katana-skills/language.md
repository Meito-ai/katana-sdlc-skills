# Language preference

Read this when configuring language during `/setup-katana-skills`, when an existing `### Language`
subsection is present, or when invoked as `/setup-katana-skills language` (or asked to change
language settings).

An unconfigured repository defaults to English and omits `### Language` from the managed block. Any
language the executing agent understands is supported (for example, Russian). Changes apply to new
conversations and new specifications only: never translate or modify existing backlog items.

## Validation and fallback

A valid language configuration names one concrete natural language the executing agent understands.
If an existing `### Language` subsection is empty, contradictory, malformed, or names an unavailable
language — or if the user supplies an empty, ambiguous, non-language, or unavailable value:

- Report the invalid or unavailable language configuration clearly.
- Fall back to English for this session.
- Never write an invalid `### Language` subsection; preserve any prior valid configuration on disk
  until the user approves a valid replacement or removal.

## Full setup run

When running full `/setup-katana-skills`, fold language into its steps:

- **Step 1 (Explore)**: read any existing `### Language` subsection inside
  `<!-- katana-skills:start --> ... <!-- katana-skills:end -->` and note whether it is configured,
  absent (default English), or invalid/unavailable.
- **Step 2 (Present and choose)**: settle language per [interview.md](interview.md):
  - **Valid existing preference**: show the current language, recommend **Keep**, and offer
    **Keep**, **Change**, or **Remove** (default back to English).
  - **Invalid or unavailable existing preference**: report the invalid configuration, fall back to
    English, and offer **Replace** (with a valid language) or **Remove** (default to English).
  - **Unconfigured**: ask whether to keep **English** (recommended default; omits `### Language`) or
    configure a preferred language (for example, Russian).
  - Validate user input before step 3; on invalid input, report it, preserve any prior valid
    preference, and re-ask or let the user cancel.
- **Step 3 (Draft)**: include the rendered `### Language` subsection from
  [agents-block.md](agents-block.md) (or show its removal) in the `## Katana skills` preview.
- **Step 6 (Wire)**: write `### Language` inside the managed block when a non-English language is
  configured, or omit it when English is chosen or the preference is removed.
- **Step 7 (Report)**: report the configured language (or default English) and note
  `/setup-katana-skills language` for independent reconfiguration.

## Focused language mode (`/setup-katana-skills language`)

When invoked as `/setup-katana-skills language` or asked to change language settings, replace steps
1–7 of [SKILL.md](SKILL.md): skip skill selection, migrations, upgrades, `apm.yml`, `apm install`,
tracker settings, hooks, and every other subsection of `## Katana skills`.

1. **Explore**: read `AGENTS.md` (and `CLAUDE.md` only if it already exists without referencing
   `AGENTS.md`) for `<!-- katana-skills:start -->` and any `### Language` subsection, validating it
   per [Validation and fallback](#validation-and-fallback). If no managed block exists yet, offer to
   add a minimal managed block holding only `### Language` or stop and run `/setup-katana-skills`.
2. **Choose**: offer the applicable actions per [interview.md](interview.md), leading with **Keep**
   when a valid preference exists:
   - **Keep** (when a valid preference exists): change nothing.
   - **Set / Change**: name a language the executing agent understands (choosing English removes
     `### Language`). Validate per [Validation and fallback](#validation-and-fallback) before
     previewing; on invalid input, report it, preserve the prior configuration, and re-ask or let the
     user cancel.
   - **Remove** (when a `### Language` subsection exists): remove `### Language` so the repository
     defaults to English.
3. **Preview and apply**: show the affected file(s) and the exact current vs new `### Language`
   subsection (from [agents-block.md](agents-block.md)), and ask explicit approval before writing.
   On approval, update only `### Language` inside the managed markers — leaving `apm.yml`,
   `apm.lock.yaml`, installed skills, unrelated subsections, and all prose outside the markers
   untouched — and leave changes uncommitted. On cancellation, write nothing and preserve the
   previous configuration.
