---
name: wsjf
description: "Score and rank work by WSJF (Weighted Shortest Job First): cost of delay over job size. Use when scoring or ranking an epic or an issue against reference items."
---

# WSJF

**WSJF = Cost of Delay / Size**, with **Cost of Delay = (BV + RR/OE) × TC**:

| Input | Question | Higher means |
|---|---|---|
| **BV** (User/Business Value) | How much value delivered? | More value |
| **RR/OE** (Risk Reduction / Opportunity Enablement) | What risk removed or work unlocked? | More risk removed / unlocked |
| **TC** (Time Criticality) | How fast does value decay with delay? | Must happen sooner |
| **Size** | How much effort? | Bigger job |

Score each input **relatively** on Fibonacci `1 · 2 · 3 · 5 · 8 · 13 · 20` against a reference set. The
agent judges the four inputs; [`scripts/wsjf.mjs`](scripts/wsjf.mjs) computes CoD/WSJF, validates, ranks,
and builds blocks. Callers display results and persist blocks per [callers.md](callers.md).

## Inputs

- **`targets`** (required): JSON file path, `[{ "id", "title", "description" }]` (caller-chosen `id` if
  unsaved). Multiple targets score together against the reference set.
- **`level`** (required): `epic` or `issue` (one level per run).
- **`reference-items`** (required): JSON file path, `[{ "id", "title", "description" }]` of open items at
  `level` (exclude done items). Items with `## WSJF` are scored references; others are anchor candidates.
- **`today`** (required): `YYYY-MM-DD` (use this date so reruns stay deterministic).
- **`overrides`** (optional): JSON file path, `{ "<id>": { "bv"?, "rroe"?, "tc"?, "size"? } }`. Used as
  given with rationale `set by the caller`; score remaining inputs around them.

## Outputs

- **`output`** (required): destination JSON file path.

Writes its ports only on `done`, overwriting any file there, and no other file. Pipe intermediate JSON on
stdin.

## Results

Ends with exactly one result on the last line of the reply.

- `done`: `done: <output>`.
- `decision needed`: none — anchor picks and reference choices follow the rules below; people overrule via
  `overrides`.
- `blocked`: `blocked: <reason>`:
  - `missing targets`, `missing level`, `missing today`, `missing output`, or `missing reference items`
    (absent or empty list).
  - `output overwrites <input>` when `output` equals any input path.
  - `<input> is malformed: <why>` (bad JSON/shape, invalid `level`, or a target failing the value test:
    `targets is malformed: <id> is a task`).

## What gets scored

- **Epics**: parent items/projects as defined by caller.
- **Issues** passing the **value test** (_"if shipped alone, would someone gain measurable value?"_):
  product, tech, compliance, or **bug fixes** ([type-hints.md](type-hints.md),
  [Bug](type-hints.md#bug)).
- **Tasks** fail the value test (inherit epic priority) -> `blocked: targets is malformed: <id> is a task`.

## The block

Placed at the end of an item's description (after `Success measures / DoD` on framed epics); stored blocks
form the reference set for future runs:

```markdown
## WSJF
<!-- katana:wsjf:v1 -->
| BV | RR/OE | TC | CoD | Size | WSJF | Scored |
|---|---|---|---|---|---|---|
| 8 | 3 | 5 | 55 | 5 | 11.0 | 2026-10-24 |
```

## Steps

`<skill-dir>` is the directory holding this `SKILL.md`.

### 1. Validate

Check required inputs, non-empty `reference-items`, JSON shapes, `level`, value test, and path collisions
(`output` vs inputs); stop on first `blocked` condition above.

### 2. Reference set

```bash
node <skill-dir>/scripts/wsjf.mjs rank --input <reference-items> --today <today> --format json
```

Record in `problems` (with `id`): `malformed` blocks (excluded from set), `stale` (>90 days before
`today`), and `past-dated` (description names a fixed date earlier than `today`). Keep existing scores on
references.

### 3. Cold start

Fewer than 3 scored references -> propose anchors per [cold-start.md](cold-start.md) before scoring targets.

### 4. Score

For each input (BV, RR/OE, TC, Size), pick a Fibonacci value **anchored on a reference** and checked
against [rubric.md](rubric.md), with a one-line rationale naming its reference:

- Apply [type-hints.md](type-hints.md) (product, tech, compliance from stated type/KPI/obligation, or Bug).
- **Size**: relative effort; use description estimates (points/days) only to place among references.
- **Floor = 1**: shared allowed. If clearly smaller than current 1, score 1, note it in rationale, and add a
  `floor` problem suggesting a backlog re-score.
- Use `overrides` verbatim.

Done when every input of every target has a value and a rationale.

### 5. Rank & blocks

Combine references + targets (`"target": true`) and pipe to `rank` (tie-break: smaller Size, then higher
TC), then build each target's and anchor's block:

```bash
node <skill-dir>/scripts/wsjf.mjs rank --today <today> --format json <<'JSON'
[ ...references and scored targets... ]
JSON
node <skill-dir>/scripts/wsjf.mjs block --bv N --rroe N --tc N --size N --scored <today>
```

### 6. Write output

Write JSON to `output`, then return `done: <output>`:

```json
{
  "targets": [{
    "id": "…", "bv": 13, "rroe": 8, "tc": 5, "size": 13, "cod": 105, "wsjf": 8.1,
    "rank": 1, "of": 4, "provisional": false,
    "rationale": { "bv": "…", "rroe": "…", "tc": "…", "size": "…" },
    "block": "## WSJF\n<!-- katana:wsjf:v1 -->\n…"
  }],
  "problems": [{ "id": "…", "kind": "malformed | stale | past-dated | weak-anchor | missing-severity | floor", "detail": "…" }],
  "anchors": [{ "id": "…", "…": "same shape as target; empty if no cold start" }]
}
```

Set `provisional: true` when weak anchors or zero scored references put ranks in doubt.
