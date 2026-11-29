---
name: wsjf
description: "Score and rank work by WSJF (Weighted Shortest Job First): cost of delay, (user/business value + risk reduction/opportunity enablement) x time criticality, divided by job size, each scored on a Fibonacci scale relative to already-scored items. Use when scoring or ranking an epic or an issue (product, tech, compliance or bug fix) against given reference items, as a step in a flow."
---

# WSJF

**WSJF = Cost of Delay / Size**, with **Cost of Delay = (BV + RR/OE) × TC**:

| Input | Question | Higher means |
|---|---|---|
| **BV**: User or Business Value | how much value does it deliver? | more value |
| **RR/OE**: Risk Reduction / Opportunity Enablement | what risk does it remove, what does it unlock? | more risk removed or more unlocked |
| **TC**: Time Criticality | how fast does the value decay with delay? | must happen sooner |
| **Size** | how much effort? | bigger job |

Cost of Delay is the value lost while the job waits: a feature that would earn 10K a month, shipped
six months late, cost 60K. This skill estimates that loss **relatively**: every input is a Fibonacci
value `1 · 2 · 3 · 5 · 8 · 13 · 20` judged against the other items in a **reference set**, never in
isolation. Value and urgency multiply, so a job with no value has no cost of delay however urgent it
looks.

The agent judges the four inputs; [`scripts/wsjf.mjs`](scripts/wsjf.mjs) does every calculation,
validation, ranking and block edit. Never compute a CoD, a WSJF or a rank in prose.

This skill scores and ranks; it never reads or writes a backlog. Its caller passes the items in as files
and writes the result back where the items live.

## Inputs

Every input is explicit. A missing required input ends the skill with `blocked: missing <input>`; the
skill never infers it and never asks for it.

- **`targets`** (required): the path of a JSON file, `[{ "id", "title", "description" }]`: the items
  to score. An item not stored anywhere yet carries a key of the caller's choosing as its `id`. Several
  targets are scored in one run, against each other as well as the reference set.
- **`level`** (required): `epic` or `issue`. A ranking compares like with like: epics with epics, issues
  with issues, every issue type in one set. One run never mixes the two levels.
- **`reference-items`** (required): the path of a JSON file, `[{ "id", "title", "description" }]`:
  the open items at that level in the caller's scope. Those whose description carries a `## WSJF` block
  are the scored references; the others are candidates for anchors. Done items are the caller's to
  leave out: their delay has stopped costing anything.
- **`today`** (required): the date as `YYYY-MM-DD`. The skill reads no clock, so a rerun scores the same.
- **`overrides`** (optional): the path of a JSON file, `{ "<id>": { "bv"?, "rroe"?, "tc"?, "size"? } }`:
  inputs a person set after seeing an earlier result. An overridden input is used as given, with the
  rationale `set by the caller`, and the rest of the item is scored around it.

## Outputs

- **`output`** (required): the path the result is written to, chosen by the caller.

The skill writes its port only when it ends `done`, and overwrites a file already at its path. After any
other result, the port's path is as the caller left it. It writes no other file: data between its own
steps goes to the script on stdin.

## Results

The skill ends with exactly one result, on its last line.

- `done`: `done: <output>`. The file holds, for each target, the four inputs with a rationale each, CoD,
  WSJF, rank and block; the problems found; and the proposed anchors.
- `decision needed`: never returned. A choice that has no answer in the inputs (which anchors to
  propose, which reference an input is judged against) is made by the rules below and named in the
  result, so the caller's person can overrule it with `overrides`.
- `blocked`: `blocked: <reason>`:
  - `blocked: missing targets`, `missing level`, `missing today`, `missing output`, or
    `missing reference items` for an input that is absent or an empty list.
  - `blocked: output overwrites <input>` when `output` is the path of one of the input files.
  - `blocked: <input> is malformed: <why>` for a file that is not the shape above, a `level` that is not
    `epic` or `issue`, or a target the value test fails (see [What gets scored](#what-gets-scored)).

## What gets scored

Anything that delivers value on its own:

- **Epics.** An epic is a project or a parent item, as the caller defines it.
- **Issues** that pass the **value test**: _"if this shipped alone, would someone gain measurable
  value?"_ Any type passes: product, tech or compliance work (see [Type hints](#type-hints)), or a
  **bug fix**, which makes behaviour that is broken today work again (see [Bug](#bug)).
- **Tasks** fail the value test: they deliver value only as part of their epic, so they get no score
  and inherit its priority. A target that fails the test is `blocked: targets is malformed: <id> is a
  task`, so the caller sorts tasks out before it calls.

## The block

Each scored item carries this section at the end of its description, after `Success measures / DoD`
in an outcome-framed epic. The stored blocks _are_ the reference set: a score nobody writes back is
lost to the next run.

```markdown
## WSJF
<!-- katana:wsjf:v1 -->
| BV | RR/OE | TC | CoD | Size | WSJF | Scored |
|---|---|---|---|---|---|---|
| 8 | 3 | 5 | 55 | 5 | 11.0 | 2026-10-24 |
```

The script reads only the four inputs and the date, and recomputes CoD and WSJF from them.

## Steps

`<skill-dir>` is the directory holding this `SKILL.md`, wherever the harness installed it.

### 1. Check the inputs

A missing required input, an empty `reference-items`, or a malformed file ends the run with the matching
`blocked` result. When `output` is the path of `targets`, `reference-items` or `overrides`, the run
ends `blocked: output overwrites <input>`. Nothing is scored before every input is present.

### 2. Reference set

Run the references through the script:

```bash
node <skill-dir>/scripts/wsjf.mjs rank --input <reference-items> --today <today> --format json
```

It returns the scored references ranked, the unscored ones, and the malformed blocks. List in the
result's `problems`, each with the item's id:

- a **malformed** block, named; it stays out of the set;
- a **stale** reference, scored over 90 days before `today`;
- a **past-dated** reference: a description that names a fixed date earlier than `today`.

Never re-score a reference. A stale one is listed so that the caller can rank the backlog afresh.

### 3. Cold start

Fewer than 3 scored references: propose **anchors** before scoring the targets. Pick 3 to 5 of the
unscored references that span the range (the smallest, the largest, one in between), or all of them when
fewer remain. Score them as in step 4, setting **the smallest item in each column to 1**. The anchors
come back in the result with their scores, rationales and blocks, and become the reference set for every
later run.

An anchor whose description states no goal or scope (a list of links, a title alone) is a **weak
anchor**: name it in the problems, and mark every rank in this run **provisional**. When no candidates
remain and no reference is scored, score the targets against each other, with the smallest in each
column at 1, and mark the ranks provisional.

### 4. Score

For each of BV, RR/OE, TC and Size, pick a Fibonacci value **anchored on a reference** ("BV 8: about
the value of ENG-12, more than ENG-7") and checked against the [rubric](#rubric). Write a one-line
rationale per input that names its reference.

- Use the item's [type hints](#type-hints): product, tech or compliance, read from its description (a
  stated type, or the KPI, metric or obligation it names). A bug fix takes the [Bug](#bug) hint instead.
- **Size** is relative effort on the same scale. An estimate in the description (points, days) places
  the item among the references; it is never copied over as a number.
- **1 is the floor**, and several items may share it. A target clearly smaller than the current 1 in
  a column scores 1; say so in its rationale, and list in the problems that a re-score of the backlog
  would spread the scale.
- An input in `overrides` is not judged: it is used as given.

Every input of every target has a value and a rationale before step 5.

### 5. Rank

Add the targets with their scores and `"target": true` to the references JSON, and run `rank` again by
piping it in. It is passed on stdin and not saved to a file:

```bash
node <skill-dir>/scripts/wsjf.mjs rank --today <today> --format json <<'JSON'
[ ...the references and the scored targets... ]
JSON
```

Ties go to the smaller Size, then the higher TC. Build each target's block, and each anchor's:

```bash
node <skill-dir>/scripts/wsjf.mjs block --bv N --rroe N --tc N --size N --scored <today>
```

### 6. Write the result

Write the result to `output`:

```json
{
  "targets": [
    {
      "id": "…", "bv": 13, "rroe": 8, "tc": 5, "size": 13, "cod": 105, "wsjf": 8.1,
      "rank": 1, "of": 4, "provisional": false,
      "rationale": { "bv": "…", "rroe": "…", "tc": "…", "size": "…" },
      "block": "## WSJF\n<!-- katana:wsjf:v1 -->\n…"
    }
  ],
  "problems": [{ "id": "…", "kind": "malformed | stale | past-dated | weak-anchor | missing-severity | floor", "detail": "…" }],
  "anchors": [ { "id": "…", "…": "the target's fields, scored in the cold start" } ]
}
```

`anchors` is empty when there was no cold start. `provisional` is true when a weak anchor, or no scored
reference, put the ranks in doubt. Return `done: <output>`.

## Showing a result

A caller that shows the scores uses this form, so every preview reads the same. One entry per target, from
the result file:

```
WSJF 8.1 (1st of 4) · BV 13 · RR/OE 8 · TC 5 · Size 13
- BV 13: <its rationale>
- RR/OE 8: <its rationale>
- TC 5: <its rationale>
- Size 13: <its rationale>
Anchors (new, written back on publish): ENG-7 3.2 · ENG-9 2.0 · ENG-4 2.0
```

The `Anchors` line appears once, when `anchors` is not empty, with each anchor's id and WSJF. A rank reads
`(1st of 4, provisional)` when `provisional` is true. The problems follow, each with its item's id.

## Writing a block into a description

A caller puts a block into an item's description with the script, on the description as it stands: it
replaces the `## WSJF` section in place, or appends it, and leaves every other line as it was.

```bash
node <skill-dir>/scripts/wsjf.mjs upsert --description <current.md> --bv N --rroe N --tc N --size N --scored <today>
```

The inputs are the target's or anchor's from the result file.

## Rubric

The references keep the scale relative; the bands keep each rationale checkable. Each band boundary
is an observable question, asked of the item's description.

**BV**: who gains, and which KPI moves?

| Band | Observable |
|---|---|
| 1–2 | a few users or an internal convenience; no KPI moves measurably |
| 3–5 | one segment notices; a secondary KPI moves |
| 8–13 | a core workflow for most users, or a primary KPI (revenue, retention, conversion) moves |
| 20 | the largest value in the set: a primary KPI moves across the whole customer base |

**RR/OE**: what goes wrong without it, and what can start once it is done?

| Band | Observable |
|---|---|
| 1–2 | removes no known risk and unlocks nothing |
| 3–5 | reduces a risk that has a workaround, or unlocks one later item |
| 8–13 | removes a risk of incident, outage or penalty with no workaround, or unlocks several items |
| 20 | other epics cannot start without it, or it removes an existential risk (data loss, licence to operate) |

**TC**: does delay only postpone the value, or destroy some of it? Place the item on one of the four
urgency profiles first:

| Urgency profile | Observable | TC |
|---|---|---|
| Long life cycle, peak unaffected by delay | the value arrives later but in full | 1–3 |
| Long life cycle, peak affected by delay | competitors or churn take part of the value while it waits | 3–8 |
| Short life cycle, peak affected by delay | a market window or season closes | 8–20 |
| Fixed date | a contract, regulation or event date; the value collapses after it | by slack: ample 3–5, tight 8–13, at risk now 20 |

## Type hints

Where the value of each kind of epic or issue tends to sit:

- **Product**: BV carries most of it; take it from the item's KPI.
- **Tech**: BV is usually low; the value is **RR/OE**. A lower change fail rate or failed deployment
  recovery time is risk reduction; better deployability or testability is opportunity enablement.
  Score it there, so tech epics and tech issues do not lose the ranking for having no user-facing value.
- **Compliance**: the penalty or exposure avoided is **RR**; **TC** is the fixed-date profile, from
  the deadline.

### Bug

A bug fix is scored from the `Severity:` line in its description: a level, Critical, High, Medium or
Low, set from the reproduction, with the bug's reach. Without the line, score the item as an issue from
its reach and list the missing line among the problems.

| Severity | RR/OE |
|---|---|
| **Critical** | 13–20 |
| **High** | 8–13 |
| **Medium** | 3–5 |
| **Low** | 1–2 |

- **RR/OE** carries the severity: the broken behaviour is the risk the fix removes.
- **BV** is the reach: who hits the bug and how often, in the BV bands.
- **TC**: a bug users hit today loses value every day it waits, so at least 3–8 (peak affected by
  delay). A fix due by an SLA or a contract takes the fixed-date profile. A latent bug nobody hits yet
  scores 1–3.
