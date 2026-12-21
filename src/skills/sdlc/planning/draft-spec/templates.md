# Epic templates

An epic splits into **Card** (people scan, `wsjf` scores) and **PRD** (agents slice and build from)
with no duplicated facts. Use glossary terms, no file paths/snippets (except trimmed prototype
snippets pinning a decision, noted as such).

## Card

```markdown
Spec: [<epic title>](<PRD link>). Read it before slicing or implementing.

## Goal
<Outcome/Impact statement: who gains what>

## Scope
- <one line per capability citing requirements, e.g. "(R1-R3)">

## Out of scope
- <boundaries, starting with decisions turned down>

## Success measures / DoD
- <measure with baseline and target, or placeholders>

## WSJF
<wsjf block when scored or preserved unchanged on updates; omit on new epics when `wsjf` is absent>
```

`draft-spec` omits `Spec:` and `## WSJF` for `outcome-framing`; the publisher reassembles `Spec:` +
framed card (+ `## WSJF` when `wsjf` scores it, or preserving an existing `## WSJF` block unchanged
when updating with `wsjf` absent; omit `## WSJF` on new epics when `wsjf` is absent). When embedded
in one body under `# Spec`, drop `Spec:` and `Card:` (`# Spec` bounds `wsjf` upserts).

## PRD

```markdown
Card: <epic issue link>

## Problem
<user problem and current behaviour changed by requirements>

## Requirements
- **R1.** When <trigger>, the <system> shall <response>.

## Repository scope
Home: <factory repo>

| Repo | Role | Evidence | ADRs |
|---|---|---|---|
| <repo> | target | item: <what the item changes there> (R2) | ADR-<n> (<owning repo>) |
| <repo> | dependency | code: <module> calls <interface> | none |

## Implementation decisions
- <modules, interfaces, schemas, API contracts, architectural decisions, proposed ADRs>

## Testing seams
- <seam>: <what is tested>; prior art: <similar tests>

## Further notes
<builder notes and rollout steps; omit if empty>

## Sources
- <doc, URL, ADR, item, or decision per fact>
```

Follow [EARS](ears.md). Keep `## Repository scope` only per [scope.md](scope.md). When deferred,
use `[add implementation decisions]` and `[add testing seams]`. Edit existing PRDs in place: append
new `R`s, never renumber, strike through dropped ones with reason.
