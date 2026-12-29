---
name: wsjf
description: "Score and rank work by WSJF (Weighted Shortest Job First): cost of delay over job size. Use when scoring or ranking an epic or an issue against backlog references or supplied examples."
---

# WSJF

**WSJF = Cost of Delay / Size**, with **Cost of Delay = (BV + RR/OE) × TC**:

| Input | Question | Higher means |
|---|---|---|
| **BV** (User/Business Value) | How much value delivered? | More value |
| **RR/OE** (Risk Reduction / Opportunity Enablement) | What risk removed or work unlocked? | More risk removed / unlocked |
| **TC** (Time Criticality) | How fast does value decay with delay? | Must happen sooner |
| **Size** | How much effort? | Bigger job |

Score each input **relatively** on Fibonacci `1 · 2 · 3 · 5 · 8 · 13 · 20` against open reference
items at the same level (`epic` or `issue`). You judge the four inputs;
[`scripts/wsjf.mjs`](scripts/wsjf.mjs) validates Fibonacci scale, computes CoD/WSJF, ranks, and
builds/upserts blocks reliably. Display and persist blocks per [callers.md](callers.md).

## What gets scored

- **Epics**: parent items/projects as defined by the caller.
- **Issues** passing the **value test** (_"if shipped alone, would someone gain measurable value?"_):
  product, tech, compliance, or **bug fixes** ([type-hints.md](type-hints.md),
  [Bug](type-hints.md#bug)).
- **Tasks** fail the value test and inherit their parent epic's priority instead of getting scored.

## The block

Placed at the end of an item's description (after `Success measures / DoD` on framed epics); stored
blocks form the reference set for future runs:

```markdown
## WSJF
<!-- katana:wsjf:v1 -->
| BV | RR/OE | TC | CoD | Size | WSJF | Scored |
|---|---|---|---|---|---|---|
| 8 | 3 | 5 | 55 | 5 | 11.0 | 2026-10-24 |
```

## Steps

`<skill-dir>` is the directory holding this `SKILL.md`.

### 1. Gather references

Collect open items at the same level (`epic` or `issue`, excluding done items). The user may also
supply comparable examples directly to `/wsjf` for this run, including completed work (descriptions,
scores, or both). Keep supplied examples for this run only — never search completed history
automatically or save examples for later runs — and exclude any supplied example IDs from the live
open reference set and writable anchors, even when the same open issue also appears in the backlog
search.

Write the live open references (excluding supplied example IDs) as JSON,
`[ { "id": "...", "title": "...", "description": "..." } ]`, to a file in the system's temporary directory,
and pass it with today's date:

```bash
node '<skill-dir>/scripts/wsjf.mjs' rank --input '<items.json>' --today <YYYY-MM-DD> --format json
```

If neither live open references nor supplied examples exist, report that and leave targets unscored.
Note any `malformed`, `stale` (>90 days old), or `past-dated` blocks in `problems` while preserving
existing reference scores.

### 2. Cold start

Fewer than 3 scored live references -> use any supplied examples for this run, or propose anchors
from live unscored open references (excluding supplied example IDs) per [cold-start.md](cold-start.md)
before scoring targets.

### 3. Score

For each input (BV, RR/OE, TC, Size), pick a Fibonacci value **anchored on a live reference or
supplied example** and checked against [rubric.md](rubric.md), with a one-line rationale naming its
reference or example:

- Apply [type-hints.md](type-hints.md) (product, tech, compliance from stated type/KPI/obligation,
  or Bug).
- **Size**: relative effort; use description estimates (points/days) only to place among references
  or examples.
- **Floor = 1**: shared allowed. If clearly smaller than current 1, score 1, note it in rationale,
  and flag a `floor` problem suggesting a backlog re-score.
- Honour any caller-supplied overrides verbatim (`set by the caller`).

### 4. Rank and build blocks

Write live open references (excluding supplied example IDs) + scored targets (`"target": true`) to the
file and `rank` it (tie-break: smaller Size, then higher TC), then build each target's and live anchor's
block (use `upsert` when updating an existing description; never write blocks back to supplied
examples):

```bash
node '<skill-dir>/scripts/wsjf.mjs' rank --input '<items.json>' --today <YYYY-MM-DD> --format json
node '<skill-dir>/scripts/wsjf.mjs' block --bv N --rroe N --tc N --size N --scored <YYYY-MM-DD>
```

Return the ranked results (live references and targets only), rationales, problems, live anchors
(if cold start), and Markdown blocks (flag ranks as provisional when weak anchors, zero scored live
references, or supplied-only calibration put them in doubt).
