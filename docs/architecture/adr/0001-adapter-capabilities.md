# 1. Adapters declare capabilities in one optional section

Status: accepted, 2026-12-27

## Context

Safe writes, cleanup and recovery depend on what a tracker connection can do: conditional updates, visible
closed children, deletion, merge automation. The 12-operation contract had no place to say so, and an agent
that guessed could overwrite an edit or delete someone else's child issue.

## Decision

An adapter may carry one `## Capabilities` section with a `<capability>: <value>` line each. A missing line
means unknown, and unknown is treated as unsupported. The 12 operations do not change. Every write ends as
`verified`, `pending`, `unknown` or `failed`, and only `verified` lets a dependent write start.

## Alternatives

- **A capability line under each operation**: keeps facts next to the call, but every custom adapter would
  need a rewrite, and most capabilities span several operations.
- **A second, machine-readable manifest**: nothing would parse it, and it could drift from the adapter.

## Consequences

Existing custom adapters keep working, with more conservative behaviour until refreshed. Shipped adapters
must list every capability, including the unknown ones; an offline test checks this.
