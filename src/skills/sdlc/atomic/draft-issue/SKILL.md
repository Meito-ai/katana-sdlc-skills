---
name: draft-issue
description: "Draft one agent-sized issue in the katana template, with EARS acceptance criteria grounded against its source. Use when a decisions file, a bug's reproduction report or an approved epic slice needs its ticket."
disable-model-invocation: true
---

# Draft issue

Write one **issue**: work one fresh agent session can finish end to end and verify, in the
[issue template](issue-template.md), with its criteria under the [EARS rules](ears.md). It is drafted
from one of three things:

- a **decisions file** alone: a single issue shaped from an idea;
- a **reproduction report**: a bug, whose fix is the issue;
- one **approved slice** of an epic's breakdown: a ticket of that epic.

Every statement is **sourced**: from the decisions file, the area notes, the reproduction, the parent
PRD or a source passed in. A gap becomes a **placeholder** (`[add bound]`, `[add version]`, …). The skill
reads files and writes files, and its caller publishes them.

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
- **`reproduction`** (optional): the path of a reproduction report `reproduce-bug` wrote. Passing it
  makes the issue a bug.
- **`triage-notes`** (optional): the path of the triage notes `reproduce-bug` wrote. Passed with a
  report that is not `confirmed`, it makes the draft the **unconfirmed** form.
- **`slice`** (optional): the path of a file holding one approved slice of `draft-slices`' breakdown.
  A run passes at most one of `slice` and `reproduction`.
- **`prd`** (optional): the path of the parent epic's PRD.
- **`links`** (optional): the issue's first line as the caller has it, `Epic: <epic link> · Spec: <PRD
  link>`. The skill appends `· Covers: …`.
- **`current`** (optional): the path of the issue's current text, when an existing issue is redrafted.
- **`sources`** (optional): the paths of the documents the facts come from: a log, a screenshot's
  description, a support thread.
- **`adrs`** (optional): the paths of the accepted ADRs.
- **`deferred`** (optional): `yes` when the design is left to the engineer who refines the issue
  later; `no` by default.
- **`type`** (optional): `product`, `tech`, `compliance` or `bug`, for the type label. A bug is always
  `bug`; a slice has none.
- **`current-labels`** (optional): the issue's labels now, comma-separated. Empty for a new issue.
- **`available-labels`** (optional): the labels the target holds, comma-separated. With it, the skill
  plans the labels.
- **`label-map`** (optional): `<katana name>=<label>,…`, when the repo names these labels otherwise.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

- **`output`** (required): the path the issue is written to: its title on the first line, the body in
  the template after it.
- **`design`** (optional): a directory for `draft-design`'s draft (`design.md`) and any formal model
  (`model/`). Required unless `deferred` is `yes`. The open choices and the proposed ADRs stay in that
  draft, for the caller's gate.
- **`labels`** (optional): the path the labels plan is written to, as JSON: `add`, `remove` and
  `missing`. Written when `available-labels` was passed.
- **`report`** (optional): the path of what the caller shows beside the draft: the corrections
  grounding made, the placeholders left open, and any PRD amendment.

Writes its ports only on `done`, overwriting any file there, and no other file. The body always reaches the
labels script on stdin, and a run that ends otherwise removes whatever `draft-design` wrote into `design`.

## Results

Ends with exactly one result, as the last line of its reply.

- `done`: `done: <output>`.
- `decision needed`: nothing is written. The reply gives the question, its options and a
  recommendation:

  ```
  Options: <option A> | <option B>
  Recommendation: <option> - <why>
  decision needed: <question>
  ```

  Two questions exist. A bug whose observed behaviour fits two [severity](severity.md) levels: the
  question names both levels and recommends one, with the reason from the reproduction. And the
  formal-model question `draft-design` returns, passed on as it is. The caller adds the answer to
  `decisions` and runs the skill again.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable, or no `output` was passed.
  - `missing design`: `deferred` is not `yes` and no `design` was passed.
  - `output overwrites <input>`: a port is the path of one of the inputs.
  - `decisions is malformed`: a line of `decisions` is not an answer line.
  - `reproduction and slice both passed`.
  - `draft-design: <reason>`: `draft-design` ended `blocked`.

## Steps

### 1. Preconditions

In this order, ending the run at the first that fails: a missing required input or `output`; `design`
missing while design is not deferred; a port that is one of the inputs; both `reproduction` and
`slice`.

### 2. Read

Read every input. The issue is a **bug** when `reproduction` was passed, a **slice** when `slice` was,
and a **single issue** otherwise. A slice's requirements, seams, blocking edges and value test come
from the slice; a single issue's and a bug's scope comes from `decisions`, the restatement and the
reproduction. For a bug, read [bug.md](bug.md) now: it adds to this step and the next two.

### 3. Body

Fill each section of the [issue template](issue-template.md), following its section rules:

- **First line**: `links` with `· Covers: <the requirements>`, for an issue under an epic.
- **Title** and **What to build**: the end-to-end behaviour from the user's point of view, in the
  glossary's vocabulary (from the area notes).
- **Current behaviour**: what happens today that makes each criterion false.
- **Acceptance criteria**: `AC1`, `AC2`, … under the [EARS rules](ears.md), each false today. One
  derived from a requirement cites it (`AC2 (R5)`), and every requirement the issue covers is cited by at
  least one. Behaviour the parent PRD does not describe yet takes the PRD's next free `R` number, listed
  in `report` as an amendment. A prefactoring slice states, as guards, the behaviour that must stay the
  same, plus the observable change that unblocks the next slice. Add the `Repo DoD` line when the area
  notes name a definition of done.
- **Out of scope**: the adjacent work a reader might assume, and the slices of the breakdown that cover
  the rest.
- **Sources**: on an issue without an epic, each source and decision a fact came from.
- **WSJF**: `Inherits <epic>'s priority.` for a slice the breakdown marks as a task. Otherwise left
  empty, for the `wsjf` block the caller adds.

### 4. Design sections

- **Deferred**: `## Key interfaces` holds only `[add key interfaces]` and `## Testing seams` only
  `[add testing seams]`. Draft no formal model.
- Otherwise, run `draft-design` (read [../draft-design/SKILL.md](../draft-design/SKILL.md) directly, not
  via the `Skill` tool) with `item` set to the slice, reproduction or `decisions`, `prd`, `area-notes`, `adrs`, `decisions`, `output` at
  `<design>/design.md` and `model` at `<design>/model/`. Its result routes the run:
  - `done`: take its key interfaces, testing seams, rollout and new criteria into the body. A slice's
    approved seams are binding: a seam the draft adds beyond them stays an open choice in the draft.
  - `decision needed`: end the run with it, as it is.
  - `blocked: <reason>`: end the run `blocked: draft-design: <reason>`.

Every criterion except `Repo DoD` sits under a seam, unless the design is deferred.

### 5. Labels

When `available-labels` was passed, plan the labels by piping the body in:

```bash
node <skill-dir>/scripts/labels.mjs plan --level issue --deferred <yes|no> --ui-design <yes|no> [--type <type>] \
  --current <current-labels> --available <available-labels> [--map <label-map>] --text - <<'BODY'
<the body>
BODY
```

`--ui-design` is `yes` when the last `Does this need a UI design? -> needed` line of `decisions` holds
(a `settled (<link>)` or `none` answer is `no`) and, for a slice, its entry reads `UI: yes`; otherwise `no`.

It prints `add`, `remove` and `missing`: `ready-for-agent`, or `needs-info` while a placeholder is
left in the criteria; `needs-tech-design` instead of `ready-for-agent` when the design is deferred;
`needs-ui-design` beside either, which only a designer removes; the
type label; and every added label the target lacks, as `missing`, for the caller to offer for creation.
Each replaces the label that contradicts it.

### 6. Ground

Re-read each statement of the draft against its source: the decision, the area note, the reproduction,
the PRD requirement or the document behind every line, the current behaviour above all. Correct a
statement that misquotes its source, and list each correction for `report`. A correction that changes
a settled decision is listed as a question, not made.

Done when every statement has been re-read against its source.

### 7. Write

Write the title and body to `output`, the plan to `labels`, and to `report` the corrections, the
placeholders left open and any PRD amendment (or `none` for each). Then `done: <output>`.
