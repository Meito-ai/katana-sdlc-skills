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

Collect open items at the same level (`epic` or `issue`, excluding done items) and pass them to
`wsjf.mjs` via stdin or a file (with today's date `YYYY-MM-DD`):

```bash
node <skill-dir>/scripts/wsjf.mjs rank --today <YYYY-MM-DD> --format json <<'JSON'
[ { "id": "...", "title": "...", "description": "..." } ]
JSON
```

For ad hoc calibration, a team may supply comparable examples directly to `/wsjf` for the current
run, including examples from completed work (descriptions, scores, or both). Use supplied examples
for this run only — never search completed history automatically, save examples for later runs,
include them in the live ranking, or write blocks back to them. If passed into `wsjf.mjs rank`,
mark each supplied example `"calibration": true` so it stays out of `ranked`, `unscored`, and the
ranking table (reported separately in `calibration`).

If neither open reference items nor supplied examples exist, report that and leave targets
unscored. Note any `malformed`, `stale` (>90 days old), or `past-dated` blocks in `problems` while
preserving existing reference scores.

### 2. Cold start

Fewer than 3 scored open references -> use any supplied calibration examples for this run, or
propose anchors from live unscored open references per [cold-start.md](cold-start.md) before scoring
targets. Never propose supplied examples as writable anchors.

### 3. Score

For each input (BV, RR/OE, TC, Size), pick a Fibonacci value **anchored on a reference or supplied
example** and checked against [rubric.md](rubric.md), with a one-line rationale naming its
reference or example:

- Apply [type-hints.md](type-hints.md) (product, tech, compliance from stated type/KPI/obligation,
  or Bug).
- **Size**: relative effort; use description estimates (points/days) only to place among references
  or examples.
- **Floor = 1**: shared allowed. If clearly smaller than current 1, score 1, note it in rationale,
  and flag a `floor` problem suggesting a backlog re-score.
- Honour any caller-supplied overrides verbatim (`set by the caller`).

### 4. Rank and build blocks

Combine live open references + targets (`"target": true`) — leaving supplied calibration examples
out of the ranked set (or marked `"calibration": true`) — and pipe to `rank` (tie-break: smaller
Size, then higher TC), then build each target's and live anchor's block (and use `upsert` when
updating an existing description; never write blocks back to supplied calibration examples):

```bash
node <skill-dir>/scripts/wsjf.mjs rank --today <YYYY-MM-DD> --format json <<'JSON'
[ ...references and scored targets... ]
JSON
node <skill-dir>/scripts/wsjf.mjs block --bv N --rroe N --tc N --size N --scored <YYYY-MM-DD>
```

Return the ranked results (live references and targets only), rationales, problems, live anchors
(if cold start), and Markdown blocks (flag ranks as provisional when weak anchors, zero scored open
references, or supplied-only calibration put them in doubt).
