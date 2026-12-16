# Callers

Read in step 2 of [SKILL.md](SKILL.md), before any alternative is compared. A capability built for one
flow is often needed by others, and a design that knows only its first caller has to be split later.

## 1. Name every caller

From `item`, `prd`, `area-notes` and the code, list:

- the **initiating flow**: the one the item is written for;
- **people who need the capability on their own**, without that flow (a person starting from an
  existing artifact, such as an open pull request or a published item);
- any **external orchestrator** that would call it unattended, one event at a time.

For each caller, state what it supplies, what it can resume (and from which durable state, since the
original session or local files may be gone), and who owns timing, persistence, retries and approval.

## 2. Compare placements against the same callers

Weigh three placements against the same callers:

- **keep it in the original flow**: simplest when no other caller exists;
- **a standalone flow**: a person can start it alone, and it owns its own gates;
- **a single headless step**: any flow or orchestrator calls it with explicit inputs; the callers keep
  timing, retries and approval.

For each placement, say which callers it serves, what each would have to duplicate, and where a caller
re-enters after a failure. Recommend the split that serves every named caller with the least
duplication, and explain it. For example, initial publication, a later manual repair and an event-driven
assessment can be three callers of one capability; a design serving only the first fails the other two.

## 3. Write it down

Put the callers and the chosen split under the draft's `## Callers`. When the split is a significant
choice the inputs do not settle, list it under `## Open choices` with options and a recommendation.
