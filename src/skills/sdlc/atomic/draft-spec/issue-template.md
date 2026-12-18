# Issue template

Use glossary vocabulary; describe interfaces/behaviour without file paths or line numbers (exception: a
trimmed prototype snippet pinning a schema/type/state machine, noted as from a prototype).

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
| <repo> | dependency | code: <module> calls <interface>; map: <feature-id> | none |

## Key interfaces
- `<TypeName>` (existing | proposed): <today -> after this change>
- `<functionName()>` (existing | proposed): <today -> after this change>

## Coupling
- <A> → <B>: shares <knowledge>; <strength>, <distance>, <volatility>; balanced | <action>

## Artifact lifecycle
<one nine-row table per durable artifact, or `none`>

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
<wsjf block, or: Inherits <epic>'s priority.>
```

## Self-contained clarity

Write the issue so an engineer can understand what goes wrong today, who is affected, and when and how
the workflow changes without opening a parent spec or prior conversation. Put the plain-language problem
and intended outcome first in `## What to build`, and put technical details in `## Key interfaces` and
the sections that follow. Apply the rules below only when the inputs call for them; keep a simple
standalone issue concise and add no unrequested stages, warnings or requirements.

- **Multiple stages**: when a change spans several workflow stages, name each affected stage, who acts
  there, and what changes compared with today (grouping by stage when clearer).
- **Warnings and advisory flags**: for any warning or flag, state what triggers it, why it matters,
  what the recipient can do, and whether it blocks progress or leaves the choice with them.
- **Order-dependent sequences**: when event order, retries, restarts or interacting operations matter,
  show a concrete step-by-step sequence (a short example or small table) with its observed and expected
  results, plus who checks or verifies it before advancing.
- **Existing vs proposed interfaces**: when `## Key interfaces` is present and design is settled, state
  what each interface does today and what changes or is newly added, so readers can tell existing
  behaviour from proposed changes.

## Sections

- **First line**: epic issues only; without a PRD, keep only `Epic:` (omit `Spec:` and `Covers:`).
- **Repository scope**: only when `area-notes`, `slice`, `parent-prd` or `current` carry one; see
  [scope.md](scope.md).
- **Key interfaces**: omit if none; `[add key interfaces]` when deferred.
- **Coupling**: one line per cross-module integration, or `none` when drafted; omit when deferred.
- **Artifact lifecycle**: one nine-row table per durable artifact, or `none` when drafted; omit when deferred.
- **Testing seams**: always present; every AC except `Repo DoD` sits under a seam. Reuse PRD seams or mark
  `(new)` with why; `[add testing seams]` when deferred.
- **Acceptance criteria**: [EARS](ears.md); include `Repo DoD` link only if the repo's knowledge base defines one.
- **Out of scope**: always present. **Sources**: standalone issues only.
- **WSJF**: block if value-test passes, inherits line for a task, or the heading alone for the caller to
  score, never a placeholder.

Relations are set by the publisher; for pasteable text, add `Blocked by: <titles>` or
`Blocked by: none (can start immediately)` under line 1.
