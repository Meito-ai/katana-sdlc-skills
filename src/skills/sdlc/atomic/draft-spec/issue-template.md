# Issue template

Use glossary vocabulary; describe interfaces/behaviour without file paths or line numbers (exception: a
trimmed prototype snippet pinning a schema/type/state machine, noted as from a prototype).

```markdown
Epic: <epic link> · Spec: <PRD link> · Covers: R2, R5

## What to build
<end-to-end user-visible behaviour, not layers>

## Current behaviour
<status quo making each AC false>

## Repository scope
Home: <factory repo>

| Repo | Role | Evidence | ADRs |
|---|---|---|---|
| <repo> | target | item: <what the item changes there> (R2) | ADR-<n> (<owning repo>) |
| <repo> | dependency | code: <module> calls <interface>; map: <feature-id> | none |

## Key interfaces
- `<TypeName>`: <change and why>
- `<functionName()>`: <before -> after>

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
