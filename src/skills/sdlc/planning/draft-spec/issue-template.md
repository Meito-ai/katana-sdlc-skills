# Issue template

Use glossary vocabulary; describe interfaces and behaviour without file paths or line numbers
(exception: a trimmed prototype snippet pinning a schema/type/state machine, noted as from a
prototype).

```markdown
Epic: <epic link> · Spec: <PRD link> · Covers: R2, R5

## What to build
<plain-language problem, who is affected, and intended outcome before technical details>

## Current behaviour
<status quo making each AC false>

## Repository scope
Home: <factory repo>

| Repo | Role | Evidence | ADRs |
|---|---|---|---|
| <repo> | target | item: <what the item changes there> (R2) | ADR-<n> (<owning repo>) |
| <repo> | dependency | code: <module> calls <interface> | none |

## Key interfaces
- `<TypeName>`: <change and why>
- `<functionName()>`: <before -> after>

## Testing seams
- <seam>: AC1, AC2; prior art: <similar test>

## Acceptance criteria
- [ ] AC1 (R2). When <trigger>, the <system> shall <response>.
- [ ] Repo DoD: <link>

## Out of scope
- <excluded adjacent work>

## Sources
- <doc, URL, ADR, item, or decision per fact>

## WSJF
<wsjf block when `wsjf` scores it, or `Inherits <epic>'s priority.` for a task; omit on new non-task items when `wsjf` is absent (use `## Priority` for a task's inherits line); preserve an existing block on updates>
```

## Self-contained clarity

Write the issue so an engineer can understand what goes wrong today, who is affected, and when and
how the workflow changes without opening a parent spec or prior conversation. Put the
plain-language problem and intended outcome first in `## What to build`, and technical details in
`## Key interfaces` and the sections that follow. Apply the rules below only when the inputs call
for them; keep a simple standalone issue concise and add no unrequested stages, warnings, or
requirements.

- **Multiple stages**: when a change spans several workflow stages, name each affected stage, who
  acts there, and what changes compared with today.
- **Warnings and advisory flags**: state what triggers it, why it matters, what the recipient can
  do, and whether it blocks progress.
- **Order-dependent sequences**: when event order, retries, restarts, or interacting operations
  matter, show a concrete step-by-step sequence with observed and expected results.
- **Existing vs proposed interfaces**: when `## Key interfaces` is settled, distinguish existing
  behaviour from proposed additions or changes.

## Sections

- **First line**: epic issues only; without a PRD, keep only `Epic:` (omit `Spec:` and `Covers:`).
- **Repository scope**: include only when the inputs carry one; see [scope.md](scope.md).
- **Key interfaces**: omit if none; `[add key interfaces]` when deferred.
- **Testing seams**: always present; every AC except `Repo DoD` sits under a seam. Reuse PRD seams
  or mark `(new)` with why; `[add testing seams]` when deferred.
- **Acceptance criteria**: [EARS](ears.md); include `Repo DoD` link only if the repo's knowledge
  base defines one.
- **Out of scope**: always present. **Sources**: standalone issues only.
- **WSJF / Priority**: when `wsjf` is installed, include the WSJF block if the value test passes
  (_"if shipped alone, would someone gain measurable value?"_), `Inherits <epic>'s priority.` for a
  task, or the heading alone for caller scoring (never a placeholder). When `wsjf` is absent, omit
  `## WSJF` on new non-task items, preserve any existing `## WSJF` block unchanged on updates, and
  record `Inherits <epic>'s priority.` under `## Priority` for a task.

Relations are set by the publisher; for pasteable text, add `Blocked by: <titles>` or
`Blocked by: none (can start immediately)` under line 1.
