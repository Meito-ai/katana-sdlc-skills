---
name: outcome-framing
description: "Refine an epic into outcome framing: classify it on the Input-to-Impact ladder and rewrite it around a measurable result. Use when writing or reviewing an epic, or asked how success is measured."
---

# Outcome Framing

Refine epics so the team can answer **"how will we know this succeeded?"** before work begins. The
epic gets a **type**, a rung on the value **ladder**, and a rewritten title and description anchored to
a **success measure**.

The skill reads text and returns text: writing the result anywhere, and having a person approve it,
belong to whatever called it.

## Inputs

- **`epic`** (required): the path of a file holding the epic's title on its first line and its
  description after it. One epic per run.
- **`decisions`** (optional): the path of the run's decisions file, one line per settled answer:
  `<question> -> <answer> (<who answered>)`. A line answering a question this skill returned earlier
  settles it, and decides the node. When a question has several lines, the last one holds; a `(provisional)` line holds only
  until a person answers.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): the path the output block is written to, chosen by the caller.

Writes its ports only on `done`, overwriting any file there, and no other file.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`. The file holds the [output block](#output-block):
  the framed title and card with the list of what changed.
- `decision needed`: when the epic does not settle a question the framing depends on. Nothing is
  written. The reply gives the question, its options and a recommendation:

  ```
  Options: <option A> | <option B>
  Recommendation: <option> - <why>
  decision needed: <question>
  ```

  Only two questions exist: a node of the [type tree](#1-type) the epic does not answer, and what the
  epic unlocks when it states no beneficiary. One question per run, the first in tree order; the
  caller adds the answer to `decisions` and runs the skill again, and the next question, if any,
  comes back the same way.
- `blocked`: `blocked: <reason>`: `missing epic`, `missing output`, an `epic` file that is empty, or
  `output overwrites <input>` when `output` is the path of `epic` or `decisions`.

## Scope

Frame **epics and anything above them**: initiatives, projects, parent issues. Below that level the
work is legitimately task-shaped (a bug or an operational task is Activity by nature). For those, classify, skip them, and leave their wording alone: the output
block's `Changed` line carries the question _"does this belong in an epic, and which one?"_ for the
caller to pass on.

Write the rewrite in the epic's own language. The types' smell lists are English examples: detect a
smell by its meaning.

## Steps

### 1. Type

Walk the decision tree top-down; the first yes decides:

1. **Compliance**: _does an external party require it?_ A regulation, contract, certification, audit
   finding, or a vendor shutting something off. Yes → Compliance.
2. **Product**: _would an external user or customer notice the change?_ Yes → Product. Performance a
   user can feel is Product, with the latency as its KPI.
3. **Tech**: _does the team or the system gain something measurable?_ A DORA metric or an
   [architectural characteristic](tech.md#architectural-characteristics) improves. Yes → Tech. Security
   hardening and cost reduction land here.
4. **None of the above**: the epic states no beneficiary at all. Return `decision needed` asking what
   the epic unlocks, with the three types as its options, and classify the answer.

End-of-life work splits on what the date does: if something stops working or a contract forbids it
after the date → Compliance; if it only stops receiving patches → Tech (security).

When the epic does not tell you a node's answer (is that contract clause binding? would users feel
this latency?) and `decisions` does not either, return `decision needed` with that node's question and
its two candidate types, rather than a guess.

A **mixed** epic (users get faster checkout _and_ the team gets independent deploys) answers yes at
more than one node: the first yes is its primary type, and each later yes adds a secondary success
measure. Suggest splitting it into two epics only when the halves could ship independently.

Done when the epic has a type with a one-line rationale.

### 2. Level

Place the epic on the ladder as written, then aim the rewrite at Outcome or Impact.

| Level | Product | Tech | Compliance |
|---|---|---|---|
| **Impact** | A business result: revenue, retention, conversion, churn, NPS | A DORA metric or an architectural characteristic measurably improves | The obligation is met by its deadline, the finding is closed, the exposure is removed |
| **Outcome** | A user/customer gains a capability: "users can…", self-serve, visibility | The team or the system gains a capability: "teams can deploy X alone", "survives a zone outage" | The org can **demonstrate** compliance: an auditor can check control X and see evidence Y |
| **Output** | Feature, page, API, dashboard, integration | Pipeline, module, library, platform component | Control, policy, report, consent flow, audit log |
| **Activity** | Implement, test, QA, UAT, spike, discovery | Upgrade, refactor, configure, migrate, clean up | Assess, remediate, document, certify |
| **Input** | Budget, staffing, headcount | Licences, infra spend, contractors | Legal or audit budget, external assessors |

A business metric with an improvement verb ("increase audience 15→50%") is **Impact**, not Outcome:
Outcome needs someone gaining an ability, Impact needs the org gaining a measurable result.

A **time-boxed container** (a quarter or sprint in the title: `FY27Q1 …`, `Q3 platform work`) is
Activity whatever it names inside: it holds work rather than delivering anything.

An Activity epic (spike, discovery, UAT) is framed by what it unlocks, the decision or capability the
epic names; when it names none, the Goal is the placeholder `[add goal]`.

Done when the epic has a level as written, the level the rewrite reaches, and a one-line rationale
(reported under `Changed`).

### 3. Smells

Read the file of the epic's type, and of each secondary type of a mixed epic: [product.md](product.md),
[tech.md](tech.md) or [compliance.md](compliance.md). Check the **title** against the type's smell list.

Done when every title has its smells listed, or `none`.

### 4. Title

One clear sentence, by the type's title rule; it beats a paragraph. An epic already at Outcome or Impact
keeps its framing: acknowledge it and sharpen the measure.

### 5. Success measures

Every epic leaves with at least one measure, in the shape the type's file gives. Each measure uses only
facts found in the epic or given in `decisions`; every gap becomes a placeholder the team fills
(`[add KPI]`, `[add baseline]`, `[add target]`, `[add service]`, `[add fitness function]`,
`[add obligation]`, `[add deadline]`, `[add evidence]`).

Done when the epic has a measure and every unknown in it is a placeholder.

### 6. Description

Rewrite the description into these sections, in order:

```markdown
## Goal
<the Outcome or Impact statement, one or two sentences>

## Scope
<the original delivery details, reorganised>

## Out of scope
<only when it draws a boundary worth stating>

## Success measures / DoD
- <measure>            (secondary measures of a mixed epic are marked "secondary")
```

The original's delivery content all survives into `Scope`; only the title is outcome-first. Where the original contradicts the new framing
(its stated goal is "ship the dashboard"), keep the text and list the contradiction under `Changed`.
When nothing in the original supplies a `Goal`, write the placeholder `[add goal]` and list it under
`Open`.

Write `Out of scope` when the original has one, or when the rewrite leaves a boundary a reader could
miss: the unsplit half of a mixed epic, work the original mentions that the goal does not need. Omit
the section otherwise.

The success measures are the epic's definition of done: the epic is done when they are met, not when
the scope ships.

A section the original carries after its success measures, such as a score block a caller added, is
carried through byte-for-byte as the last section. When the rewrite changed the type or the success
measures, add `Score may be stale: re-score` to `Changed`, since a score rests on them.

### 7. Return

Write the [output block](#output-block) to `output` and end with
`done: <output>`. An edit the caller wants goes back as a new epic file, and the skill runs again.

## Output block

One, in this shape, so a calling skill can read it:

```
### <original title>
Type:     product | tech | compliance - <rationale>
Smells:   <flagged words> | none
Title:    <rewritten title>
Description:
<rewritten description, sections as in step 6>
Changed:  <short list: level shift with its rationale, sections added, contradictions kept>
Open:     <unresolved placeholders> | none
```

The ladder level from step 2 is reported under `Changed` (`Output -> Outcome: names a
feature, not a capability`). A skipped item has `Changed: skipped - <the "belongs in an epic?"
question>`, and its original title and description untouched.

Worked cases, one per branch (product, tech, compliance, mixed, time-boxed, skipped issue, each
`decision needed`), are in [examples.md](examples.md): read it when a case is in doubt.
