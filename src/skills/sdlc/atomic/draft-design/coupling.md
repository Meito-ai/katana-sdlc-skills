# Coupling lens

Read in step 4 of [SKILL.md](SKILL.md) whenever a design adds or changes an integration across a module
boundary. [Section 7](#7-across-repositories) applies whenever the design spans repositories. Concepts follow Vlad Khononov's *Balancing Coupling in Software Design*, applied here as a
design-time check.

## 1. Name the abstraction level first

State the boundary level under assessment (for example: modules inside a service, packages, services, or
systems) before scoring strength and distance. Distance is only meaningful relative to that level.

## 2. Integration strength

Rank what knowledge crosses the boundary, from strongest to weakest:

- **`intrusive`**: depends on private internals, unexposed storage tables, undocumented fields, or
  implementation details never designed as an integration point.
- **`functional`**: shares business logic or behavioural rules across the boundary. Includes **implicit
  functional coupling**, where two modules duplicate the same business rule or invariant so a change to
  one silently breaks the other.
- **`model`**: shares domain types, entities, or value representations across the boundary.
- **`contract`**: depends only on a narrow, explicit integration contract (port, interface, DTO, or
  versioned event schema) decoupled from either side's internal model.

## 3. Distance

Judge how far knowledge travels across the boundary, from shortest to longest:

- **`code`** -> **`package`** -> **`service`** -> **`system`**.
- **Team ownership**: crossing from one team to another increases effective distance because every
  coupled change requires cross-team coordination.
- **Sync vs. async calls**: synchronous calls (HTTP, RPC, in-process blocking) couple availability and
  latency across the boundary; asynchronous messaging reduces runtime coupling, though shared message
  shapes still carry `contract` or `model` strength.

Include team ownership and sync/async in the distance clause whenever they affect the boundary (for
example, `service (cross-team, sync)`).

## 4. Volatility

Judge volatility from the **business domain**, not commit history:

- **`core`**: differentiating business capabilities where requirements change frequently and unpredictably.
- **`supporting`**: custom domain logic needed by the business, changing at a moderate pace.
- **`generic`**: commodity or solved capabilities (logging, standard auth, generic utilities), stable
  over time.

## 5. The balance rule and lifecycle coupling

Keep integration strength proportional to closeness and stability:

- Strong integration (`intrusive`, `functional`) is balanced only at short distance (`code`) or low
  volatility (`generic`).
- Across wider distance (`package`, `service`, `system`, or cross-team) or into a volatile (`core`) area,
  weaken integration strength toward `contract` (or a narrow `model`) or move the coupled logic closer.
- **Lifecycle coupling** is the cost of moving responsibilities closer: co-locating modules shares build,
  deployment cadence, failure blast radius, and team ownership. Weigh lifecycle coupling before merging
  boundaries; introducing a narrow contract or adapter often costs less than coupling lifecycles.

## 6. Severity and output

Open `## Coupling` with the abstraction level, then write one line per added or changed cross-module
integration:

```markdown
Abstraction level: <level>
- <A> → <B>: shares <knowledge>; <strength>, <distance>, <volatility>; balanced | <action>
```

When no integration crosses a module boundary, write `none`.

- **Critical imbalance** (`intrusive` or `functional` strength + distant (`package`, `service`, `system`,
  or cross-team) + volatile `core` domain): do not emit silently as `balanced`. Either **revise the
  design** (weaken strength to a narrow contract/adapter, relocate the duplicated rule, or shorten
  distance after weighing lifecycle coupling) or **list the imbalance under `## Open choices`** with
  options and a recommendation, and record the required action on its `## Coupling` line.
- **Minor imbalance** (for example, `model` across `service` or `functional` across `package` in a
  `supporting` area): record the risk and any mitigation or watch trigger on its `## Coupling` line
  without blocking the draft.
- **Balanced**: end the line with `balanced`.

## 7. Across repositories

Applies with `workspace`, or when `item`, `prd` or `area-notes` carry `## Repository scope`.

- **Read** each `target` and `dependency` at its `Checkout:` (with none, through
  `git -C <Path> show <Default branch>:<file>`). Never read the factory repo's `## Other Repos`.
- **Qualify by repo**: each key interface as `` `<repo>:<TypeName>` `` and each coupling line as
  `<repo>:<A> → <repo>:<B>`. A boundary between repos is at least `service` distance, and cross-team
  when different teams own them.
- **Keep the scope's roles.** A repo the design relies on that the scope lacks is a fact: name it under
  `## Key interfaces` as a dependency with `code:` evidence. A repo the design would change that is not a
  `target` is a new target: list it under `## Open choices`, for the caller's gate to settle, as
  `Make <repo> a change target?: target | dependency. Recommendation: <option> - <evidence>`.
