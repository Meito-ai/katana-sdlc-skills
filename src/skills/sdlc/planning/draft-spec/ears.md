# EARS requirements

Syntax for requirements and acceptance criteria (Alistair Mavin, <https://alistairmavin.com/ears/>).

## Patterns

| Pattern | Template | Use for |
|---|---|---|
| Ubiquitous | The `<system>` shall `<response>`. | Always-true property |
| State-driven | **While** `<precondition>`, the `<system>` shall `<response>`. | State behaviour |
| Event-driven | **When** `<trigger>`, the `<system>` shall `<response>`. | Event response |
| Optional | **Where** `<feature>`, the `<system>` shall `<response>`. | Conditional config |
| Unwanted | **If** `<trigger>`, **then** the `<system>` shall `<response>`. | Errors/failures/misuse |
| Complex | **While** `<precondition>`, **when** `<trigger>`, the `<system>` shall `<response>`. | Combined |

## Rules

- **Named system**: real glossary/code system (service, module, CLI, pipeline, screen).
- **One response**: independently verifiable per statement.
- **False today**: fails against `## Current behaviour` / `## Problem`, passes after; keep already-true
  checks only as `(guard)`.
- **Every `When` gets an `If`**: pair triggers with the failure/timeout/malformed handling an input settles.
- **Every `If` names its paths**: for each Unwanted criterion, list every entry path that reaches the same
  situation (first setup, reconfigure, refresh, retry, resume, …) and cover each in the criteria or name it
  under `## Out of scope`. A path no input settles gets a placeholder, `[add <path> behaviour]`, and a
  recommendation in `Report:`, so the spec gate asks it. Only an entry path into a situation a criterion
  already covers gets one: a situation no input raises, such as an empty result or an unrecognised value,
  adds no criterion and no placeholder, only a recommendation in `Report:`.
- **Every stop names its way back**: for each wait, timeout, retry limit, failure, interruption or
  handoff, state who can continue, what they do, where they re-enter, and which work or budget carries
  over; mark a genuinely final outcome `(terminal)`. Probe a later request after success, a changed
  external state (someone else's commit or edit: checks and evidence from before it are rerun), a missing or interrupted
  session and an exhausted budget. Keep an automatic retry, a resumed run and a fresh request apart,
  each with its own criterion or placeholder saying which budget it spends or resets. Recovery must work
  without the original caller or its local state, and keeps other contributors' work. Cover each
  applicable path in the criteria, or name it under `## Out of scope` with its reason; one no input
  settles gets `[add <path> recovery]` and a recommendation in `Report:`.
- **Observable**: testable status, output, message, or bound (replace vague words with bounds or `[add bound]`).
- **Compliance**: regulation, clause, deadline, evidence stay in success measures; EARS covers behaviour.

## IDs

- Epic requirements: `R1`, `R2`, … — **never renumber**; strike dropped ones (`~~R4~~ dropped: <why>`).
- Issue criteria: `AC1`, `AC2`, … — cite parent requirements (`AC2 (R5)`).

## Examples

```markdown
- **R1.** When a planner saves a daily cap for a flight, the budget service shall reject spend above the cap.
- **R2.** If the cap fails to reach the ad server, then the budget service shall pause the flight and notify the planner.
- [ ] AC1 (R1). When a planner saves a daily cap for a flight, the budget service shall reject spend above the cap.
- [ ] AC2 (guard). The budget service shall keep accepting spend on flights with no cap.
```
