---
name: draft-spec
description: "Draft an epic's card and PRD, or one agent-sized issue, with EARS criteria, its design sections and a label plan, every statement grounded against its source. Use when an item needs its spec written."
---

# Draft spec

Write one backlog item at its **level**:

- an **issue**: work one fresh agent session can finish end to end and verify, in the
  [issue template](issue-template.md). It is drafted from a decisions list alone (a single issue shaped
  from an idea), a **reproduction** (a bug, whose fix is the issue), or one approved **slice** of an
  epic's breakdown (a ticket of that epic);
- an **epic**: more work than one agent session can hold, written as a **card** and a **PRD** in its
  [templates](templates.md). Read [epic.md](epic.md) for the steps it changes.

Requirements and criteria follow the [EARS rules](ears.md). Every statement is **sourced** from an
input; a gap becomes a **placeholder** (`[add bound]`, `[add baseline]`, …). The caller publishes the
draft.

## Inputs

Each input that holds text takes it inline or as the path of a file holding it.

- **`level`** (required): `issue` or `epic`.
- **`decisions`** (required): the settled answers, one `<question> -> <answer> (<who answered>)` line
  each. A line answering a question this skill returned earlier settles it; the last line for a question
  holds, and a `(provisional)` line holds only until a person answers. Read as published Markdown: unwrap
  one code fence, and ignore a backslash before punctuation. Any other non-blank line ends `blocked:
  decisions is malformed`.
- **`area-notes`** (optional): the area notes `survey-area` returned.
- **`restatement`** (optional): the caller's restatement of the idea or the bug report.
- **`sources`** (optional): the paths of the documents the facts come from: a log, a screenshot's
  description, a support thread.
- **`current`** (optional): the item's current text when an existing item is redrafted: the issue, or
  the epic's card.
- **`current-prd`** (optional): the epic's current PRD, when an existing epic is redrafted. Its
  requirements keep their numbers. Epic only.
- **`reproduction`** (optional): the report `reproduce-bug` returned. Passing it makes the issue a bug.
  Issue only.
- **`triage-notes`** (optional): the triage notes `reproduce-bug` returned. Passed with a report that is
  not `confirmed`, it makes the draft the **unconfirmed** form. Issue only.
- **`slice`** (optional): one approved slice of `draft-slices`' breakdown. A run passes at most one of
  `slice` and `reproduction`. Issue only.
- **`parent-prd`** (optional): the parent epic's PRD. Issue only.
- **`links`** (optional): the issue's first line as the caller has it, `Epic: <epic link> · Spec: <PRD
  link>`. The skill appends `· Covers: …`. Issue only.
- **`adrs`** (optional): the paths of the accepted ADRs.
- **`deferred`** (optional): `yes` when the design is left to the engineer who refines the item later;
  `no` by default.
- **`type`** (optional): `product`, `tech` or `compliance`, or `bug` for an issue, for the type label. A
  bug is always `bug`; a slice has none.
- **`epic-label`** (optional): `no` when epics are marked by their type rather than by the `Epic` label;
  `yes` by default. Epic only.
- **`current-labels`** (optional): the item's labels now, comma-separated. Empty for a new item.
- **`available-labels`** (optional): the labels the target holds, comma-separated. With it, the skill
  plans the labels.
- **`label-map`** (optional): `<katana name>=<label>,…`, when the repo names these labels otherwise.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): the path the issue is written to (its title on the first line, the body in
  the template after it), or, for an epic, the card draft [epic.md](epic.md) describes.
- **`prd`** (optional): the path the PRD is written to. Required for an epic, and an issue takes none.
- **`design`** (optional): a directory for `draft-design`'s draft (`design.md`) and any formal model
  (`model/`). Required unless `deferred` is `yes`. The open choices and the proposed ADRs stay in that
  draft, for the caller's gate.

The reply returns the rest inline, above its result line: under `Labels:`, the plan as JSON (`add`,
`remove`, `missing`), when `available-labels` was passed; under `Report:`, the corrections grounding
made, the placeholders left open and any PRD amendment, or `none` for each.

Writes its ports only on `done`, overwriting any file there, and no other file. The text always reaches
the labels script on stdin, and a run that ends otherwise removes whatever `draft-design` wrote into
`design`.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`. For an epic, the PRD is at `prd`.
- `decision needed`: nothing is written. The reply gives the question, its options and a
  recommendation:

  ```
  Options: <option A> | <option B>
  Recommendation: <option> - <why>
  decision needed: <question>
  ```

  Two questions exist: a bug whose observed behaviour fits two [severity](severity.md) levels (naming
  both, recommending one from the reproduction), and `draft-design`'s formal-model question, passed on
  as it is. The caller adds the answer to `decisions` and runs the skill again.
- `blocked`: `blocked: <reason>`, checked in this order before anything is drafted:
  - `missing <input>`: a required input is absent or unreadable, or no `output` was passed.
  - `level is malformed`: `level` is neither `issue` nor `epic`.
  - `missing prd`: an epic run passed no `prd`.
  - `missing design`: `deferred` is not `yes` and no `design` was passed.
  - `output overwrites <input>`: a port is the path of one of the inputs.
  - `<input> is for level <level>`: an input marked for one level was passed at the other.
  - `reproduction and slice both passed`.
  - `decisions is malformed`: a line of `decisions` is not an answer line.
  - `draft-design: <reason>`: `draft-design` ended `blocked`.

## Steps

### 1. Read

Read every input. A slice's requirements, seams, blocking edges and value test come from the slice;
any other issue's scope comes from `decisions`, the restatement and the reproduction. For a bug
(`reproduction` passed), read [bug.md](bug.md) now: it adds to this step and the next two.

### 2. Body

For an epic, fill the card and the PRD as [epic.md](epic.md) says. For an issue, fill the
[issue template](issue-template.md) by its section rules, in the glossary's vocabulary (from the area
notes). Beyond those rules:

- **First line**: `links` with `· Covers: <the requirements>`.
- **Title** and **What to build**: the end-to-end behaviour from the user's point of view.
- **Current behaviour**: what happens today that makes each criterion false.
- **Acceptance criteria**: `AC1`, `AC2`, … each false today. One derived from a requirement cites it
  (`AC2 (R5)`), and every requirement the issue covers is cited by at least one. Behaviour the parent PRD
  does not describe yet takes the PRD's next free `R` number, reported as an amendment. A prefactoring
  slice states, as guards, the behaviour that must stay the same, plus the observable change that
  unblocks the next slice.
- **Out of scope**: also the slices of the breakdown that cover the rest.
- **WSJF**: the inherits line for a slice the breakdown marks as a task; otherwise left empty, for the
  block the caller adds.

### 3. Design sections

- **Deferred**: the design sections hold only their placeholders: an issue's `## Key interfaces`
  `[add key interfaces]`, an epic's `## Implementation decisions` `[add implementation decisions]`, and
  `## Testing seams` `[add testing seams]`. Draft no formal model.
- Otherwise, run `draft-design` with `level`, `item` set to the slice, the reproduction or `decisions`
  (whichever the item is drafted from), `prd` set to `parent-prd` (an issue) or `current-prd` (an epic)
  when passed, `area-notes`, `adrs`, `decisions`, `output` at `<design>/design.md` and `model` at
  `<design>/model/`. Its result routes the run:
  - `done`: take its design into the draft: an issue's key interfaces, testing seams, rollout and new
    criteria, or an epic's as [epic.md](epic.md) says. A slice's approved seams are binding: a seam the
    draft adds beyond them stays an open choice in the draft.
    `Design: settled` keeps the design sections the item already holds.
  - `decision needed`: end the run with it, as it is.
  - `blocked: <reason>`: end the run `blocked: draft-design: <reason>`.

On an issue, every criterion except `Repo DoD` sits under a seam, unless the design is deferred.

### 4. Labels

When `available-labels` was passed, plan the labels by piping the text in (an issue's body, or an
epic's card then its PRD):

```bash
node <skill-dir>/scripts/labels.mjs plan --level <level> --deferred <yes|no> --ui-design <yes|no> \
  [--epic-label <yes|no>] [--type <type>] --current <current-labels> --available <available-labels> \
  [--map <label-map>] --text - <<'TEXT'
<the text>
TEXT
```

`--ui-design` is `yes` when the last answer to `Does this need a UI design?` is `needed` (not
`settled (<link>)` or `none`) and, for a slice, its entry reads `UI: yes`. `--epic-label` is for an epic
only. The script prints the plan; only a designer removes `needs-ui-design`.

### 5. Ground

Re-read each statement against its source, the current behaviour and an epic's problem above all, and
check the decisions against the knowledge base's rules the area notes record, its release and
compatibility rules above all. Correct a statement that misquotes its source, and report each
correction; one that would change a settled decision is reported as a question, not made.

Done when every statement has been re-read against its source.

### 6. Write

Write the issue or card to `output`, an epic's PRD to `prd`, and return the plan and report inline.
