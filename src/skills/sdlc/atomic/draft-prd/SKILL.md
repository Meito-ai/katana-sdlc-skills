---
name: draft-prd
description: "Draft an epic's card and PRD: EARS requirements, implementation decisions and testing seams, every statement grounded against its source. Use when an epic needs its card and spec written."
disable-model-invocation: true
---

# Draft PRD

Write one **epic** as two parts, in its [templates](templates.md): the **card**, which people scan and
`wsjf` scores, and the **PRD**, the spec agents slice and build from. An epic is more work than one agent
session can hold.

Every statement is **sourced**: from the decisions file, the area notes, the restatement or a source
passed in. A gap becomes a **placeholder** (`[add baseline]`, `[add bound]`, …). The skill reads files
and writes files, and its caller publishes them.

## Inputs

- **`decisions`** (required): the path of the run's decisions file, one line per settled answer:
  `<question> -> <answer> (<who answered>)`. A line answering a question this skill returned earlier
  settles it. When a question has several lines, the last one holds; a `(provisional)` line holds only
  until a person answers.
  Reads it as published Markdown: one wrapping code fence, with or without a language tag, is removed
  and a backslash before a punctuation mark is ignored. A non-blank line that is not `<question> ->
  <answer> (<who answered>)`, where `(provisional)` may stand for who answered, ends the run `blocked:
  decisions is malformed`.
- **`area-notes`** (optional): the path of the area notes `survey-area` wrote.
- **`restatement`** (optional): the path of the restatement `restate-input` wrote.
- **`sources`** (optional): the paths of the documents the facts come from.
- **`current-card`** and **`current-prd`** (optional): the paths of the epic's card and PRD now, when an
  existing epic is redrafted. Its requirements keep their numbers.
- **`adrs`** (optional): the paths of the accepted ADRs.
- **`deferred`** (optional): `yes` when the design is left to the engineer who refines the epic later;
  `no` by default.
- **`type`** (optional): `product`, `tech` or `compliance`, for the type label.
- **`epic-label`** (optional): `no` when epics are marked by their type rather than by the `Epic`
  label; `yes` by default.
- **`current-labels`** (optional): the epic's labels now, comma-separated. Empty for a new epic.
- **`available-labels`** (optional): the labels the target holds, comma-separated. With it, the skill
  plans the labels.
- **`label-map`** (optional): `<katana name>=<label>,…`, when the repo names these labels otherwise.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): the path the card draft is written to: the title on the first line, then
  the card's `## Goal`, `## Scope`, `## Out of scope` and `## Success measures / DoD`, without its
  `Spec:` line or its WSJF block. This is the epic file `outcome-framing` frames.
- **`prd`** (required): the path the PRD is written to.
- **`design`** (optional): a directory for `draft-design`'s draft (`design.md`) and any formal model
  (`model/`). Required unless `deferred` is `yes`. The open choices and the proposed ADRs stay in that
  draft, for the caller's gate.
- **`labels`** (optional): the path the labels plan is written to, as JSON: `add`, `remove` and
  `missing`. Written when `available-labels` was passed.
- **`report`** (optional): the path of what the caller shows beside the draft: the corrections
  grounding made and the placeholders left open.

Writes its ports only on `done`, overwriting any file there, and no other file. The text always reaches the
labels script on stdin, and a run that ends otherwise removes whatever `draft-design` wrote into `design`.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`. The PRD is at `prd`.
- `decision needed`: only the formal-model question `draft-design` returns, passed on as it is, with its
  options and recommendation. Nothing is written. The caller adds the answer to `decisions` and runs the
  skill again.

  ```
  Options: yes | no
  Recommendation: <option> - <why>
  decision needed: Generate a formal model of this design? <the trigger, and what a model would check>
  ```
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable, or no `output` or `prd` was passed.
  - `missing design`: `deferred` is not `yes` and no `design` was passed.
  - `output overwrites <input>`: a port is the path of one of the inputs.
  - `decisions is malformed`: a line of `decisions` is not an answer line.
  - `draft-design: <reason>`: `draft-design` ended `blocked`.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails: a missing required input, `output` or `prd`;
`design` missing while design is not deferred; a port that is one of the inputs.

### 2. Card

Fill the card from the [templates](templates.md): the **Goal** (who gains what), the **Scope** (one line
per capability, citing its requirements), the **Out of scope** (starting with what the decisions turned
down) and the **Success measures / DoD** (each with its baseline and target, or placeholders). Carry a
`## WSJF` block of `current-card` through unchanged, after the card: the caller re-scores it.

### 3. PRD

Fill the PRD from the [templates](templates.md):

- **Problem**: the problem from the user's point of view, and the behaviour today that the requirements
  change.
- **Requirements**: `R1`, `R2`, … under `draft-issue`'s [EARS rules](../draft-issue/ears.md), each false
  today and traced to a decision or a sourced fact. A redrafted epic keeps its numbers: a new one takes
  the next free number, and a dropped one stays struck through with its reason.
- **Further notes** and **Sources**: as the templates say.

### 4. Design sections

- **Deferred**: `## Implementation decisions` holds only `[add implementation decisions]` and
  `## Testing seams` only `[add testing seams]`. Draft no formal model.
- Otherwise, run `draft-design` (read [../draft-design/SKILL.md](../draft-design/SKILL.md) directly, not
  via the `Skill` tool) with `item` set to `decisions` (where the requirements come from),
  `prd` set to `current-prd` when passed, `area-notes`, `adrs`, `decisions`, `output`
  at `<design>/design.md` and `model` at `<design>/model/`. Its result routes the run:
  - `done`: take its implementation decisions, testing seams and new requirements (as the next free `R`
    numbers) into the PRD, and its rollout into `## Further notes`.
  - `decision needed`: end the run with it, as it is.
  - `blocked: <reason>`: end the run `blocked: draft-design: <reason>`.

### 5. Labels

When `available-labels` was passed, plan the labels by piping the card and the PRD in:

```bash
node <skill-dir>/scripts/labels.mjs plan --level epic --deferred <yes|no> --ui-design <yes|no> --epic-label <yes|no> \
  [--type <type>] --current <current-labels> --available <available-labels> [--map <label-map>] \
  --text - <<'TEXT'
<the card, then the PRD>
TEXT
```

`--ui-design` is `yes` when the last `Does this need a UI design? -> needed` line of `decisions` holds
(a `settled (<link>)` or `none` answer is `no`).

It prints `add`, `remove` and `missing`: `Epic` (unless `epic-label` is `no`), `needs-tech-design` when the
design is deferred, `needs-ui-design` when it holds, which only a designer removes, and the type label. `ready-for-agent` stays off an epic, since an agent polling for
it would try to build the whole epic in one run. A run that is not deferred removes a `needs-tech-design`
already there.

### 6. Ground

Re-read each statement of the draft against its source: the decision, the area note, the restatement
or the document behind every line of the problem, the requirements, the implementation decisions and the
testing seams. Check the decisions against the knowledge base's rules the area notes record, its release
and compatibility rules above all. Correct a statement that misquotes its source, and list each
correction for `report`. A correction that changes a settled decision is listed as a question, not
made.

Done when every statement has been re-read against its source.

### 7. Write

Write the card draft to `output`, the PRD to `prd`, the plan to `labels`, and to `report` the
corrections and the placeholders left open (or `none` for each). Then `done: <output>`.
