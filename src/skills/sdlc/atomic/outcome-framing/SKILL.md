---
name: outcome-framing
description: "Refine an epic into outcome framing: classify it on the Input-to-Impact ladder and rewrite it around a measurable result. Use when writing or reviewing an epic, or asked how success is measured."
---

# Outcome Framing

Classify an epic by **type** and value-ladder **level**, then rewrite its title and card around a
measurable **success measure** (answering "how will we know this succeeded?"). Write in the epic's own
language; detect smells by meaning.

## Inputs

Text inputs accept inline text or a file path.

- **`epic`** (required): title on line 1, description after it (one epic per run).
- **`decisions`** (optional): `<question> -> <answer> (<who answered>)` lines; last line wins,
  `(provisional)` holds until a person answers. Normalized published Markdown (unwrap one fence, unescape
  `\` before punctuation).

## Outputs

- **`output`** (required): path for the [output block](#output-block).

Writes its ports only on `done`, overwriting any file there, and no other file.

## Results

Last line of the reply is exactly one result:

- `done`: `done: <output>`.
- `decision needed`: writes nothing; ends with:

  ```
  Options: <option A> | <option B>
  Recommendation: <option> - <why>
  decision needed: <question>
  ```

  Raised for the first unsettled tree node (candidate types) or missing beneficiary (all 3 types), one per
  run. Caller appends answer to `decisions` and reruns.
- `blocked`: `blocked: <reason>` — `missing epic`, `missing output`, empty `epic`, `decisions is malformed`,
  or `output overwrites <input>`.

## Scope

Frame **epics and higher** (initiatives, projects, parent issues). Below epic level (bugs, tasks = Activity),
classify and skip without editing wording; set `Changed:` to `skipped - <"does this belong in an epic, and
which one?">`.

## Steps

### 1. Type

Walk top-down; first yes decides (use `decisions` if settled; ask `decision needed` if the epic leaves a
node open):

1. **Compliance**: required by external party (regulation, contract, certification, audit finding, vendor
   shutoff)?
2. **Product**: noticed by external users/customers (including user-felt latency)?
3. **Tech**: measurable team/system gain (DORA or [architectural characteristic](tech.md#architectural-characteristics),
   incl. security hardening and cost reduction)?
4. **None**: no beneficiary stated -> `decision needed` asking what it unlocks (options: `product | tech | compliance`).

EOL rule: breaks or contract-forbidden after date -> Compliance; stops receiving patches only -> Tech.
**Mixed epics** (multiple yeses): first yes = primary type, later yeses add secondary measures; suggest
splitting only if halves can ship independently. Done when type and one-line rationale are set.

### 2. Level

Place current wording on the ladder; target **Outcome** or **Impact** (a metric with an improvement verb is
Impact; a gained capability is Outcome). For time-boxed containers or Activity epics, read
[special-cases.md](special-cases.md#activity). Done when before/after level and rationale are set.

| Level | Product | Tech | Compliance |
|---|---|---|---|
| **Impact** | Business result (revenue, retention, conversion, churn, NPS) | DORA or architectural characteristic improves | Obligation met by deadline, finding closed, exposure removed |
| **Outcome** | User gains capability ("users can…", self-serve) | Team/system gains capability ("deploy X alone", survives zone outage) | Org can **demonstrate** compliance (auditor checks control -> evidence) |
| **Output** | Feature, page, API, dashboard, integration | Pipeline, module, library, platform component | Control, policy, report, consent flow, audit log |
| **Activity** | Implement, test, QA, UAT, spike, discovery | Upgrade, refactor, configure, migrate, clean up | Assess, remediate, document, certify |
| **Input** | Budget, staffing, headcount | Licences, infra spend, contractors | Legal/audit budget, external assessors |

### 3. Smells, Title, and Success Measures

Read the type file(s) (primary + any secondary): [product.md](product.md), [tech.md](tech.md), or
[compliance.md](compliance.md).

- **Smells**: flag title smells per type file (or `none`).
- **Title**: one clear sentence per type rule; keep existing Outcome/Impact framing and sharpen its measure.
- **Success measures**: at least one, grounded strictly in `epic`/`decisions`; fill unknowns with
  placeholders (`[add KPI]`, `[add baseline]`, `[add target]`, `[add service]`, `[add fitness function]`,
  `[add obligation]`, `[add deadline]`, `[add evidence]`).

Done when smells, title, and placeholder-complete measures are set.

### 4. Description & Return

Rewrite into ordered sections:

```markdown
## Goal
<Outcome/Impact statement (1–2 sentences), or [add goal] listed in Open>

## Scope
<all original delivery details, reorganised>

## Out of scope
<include only if original has one or rewrite leaves an unstated boundary>

## Success measures / DoD
- <measure> (mark secondary measures of mixed epics "secondary")
```

Preserve all delivery details in `Scope` (keep contradictions with new framing and note them in `Changed`).
Success measures are the epic's DoD. For sections after success measures, read
[special-cases.md](special-cases.md#carried-sections). Write [Output block](#output-block) to `output` and
end `done: <output>`.

## Output block

```
### <original title>
Type:     product | tech | compliance - <rationale>
Smells:   <flagged words> | none
Title:    <rewritten title>
Description:
<rewritten description>
Changed:  <level shift + rationale, sections added, contradictions kept; or skipped - ...>
Open:     <unresolved placeholders> | none
```

See [examples.md](examples.md) for product, tech, compliance, mixed, time-boxed, skipped, and
`decision needed` worked cases.
