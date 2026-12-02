---
name: draft-issue
description: "Draft one agent-sized issue in the katana issue template, from a decisions file, a bug's reproduction report or one approved slice of an epic: EARS acceptance criteria citing the requirements they cover, the design sections, a bug's severity, the labels to apply, and every statement grounded against its source. Use when an issue, a bug fix or a slice needs its ticket written, or as the drafting step of an unattended run."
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
reads files and writes files; it never publishes anything and never asks anyone anything.

## Inputs

- **`decisions`** (required): the path of the run's decisions file, one line per settled answer:
  `<question> -> <answer> (<who answered>)`. A line answering a question this skill returned earlier
  settles it. When a question has several lines, the last one holds; a `(provisional)` line holds only
  until a person answers.
- **`area-notes`** (optional): the path of the area notes `survey-area` wrote.
- **`restatement`** (optional): the path of the restatement `restate-input` wrote.
- **`reproduction`** (optional): the path of a reproduction report `reproduce-bug` wrote. Passing it
  makes the issue a bug.
- **`triage-notes`** (optional): the path of the triage notes `reproduce-bug` wrote. Passed with a
  report that is not `confirmed`, it makes the draft the **unconfirmed** form.
- **`slice`** (optional): the path of a file holding one approved slice of `draft-slices`' breakdown.
  Never passed together with `reproduction`.
- **`prd`** (optional): the path of the parent epic's PRD.
- **`links`** (optional): the issue's first line as the caller has it, `Epic: <epic link> · Spec: <PRD
  link>`. The skill appends `· Covers: …`.
- **`current`** (optional): the path of the issue's current text, when an existing issue is redrafted.
- **`sources`** (optional): the paths of the documents the facts come from: a log, a screenshot's
  description, a support thread.
- **`adrs`** (optional): the paths of the accepted ADRs.
- **`deferred`** (optional): `yes` when the design is left to the engineer who refines the issue
  later; `no` by default.
- **`formal-model`** (optional): `yes` or `no`, passed on to `draft-design`.
- **`type`** (optional): `product`, `tech`, `compliance` or `bug`, for the type label. A bug is always
  `bug`; a slice has none.
- **`current-labels`** (optional): the issue's labels now, comma-separated. Empty for a new issue.
- **`available-labels`** (optional): the labels the target holds, comma-separated. With it, the skill
  plans the labels.
- **`label-map`** (optional): `<katana name>=<label>,…`, when the repo names these labels otherwise.

A missing or unreadable required input ends the run as `blocked: missing <input>`. The skill never
infers one.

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

The skill writes its ports only when it ends `done`, and overwrites a file already at a port's path.
After any other result, every port's path is as the caller left it: anything `draft-design` wrote into
`design` during the run is removed. It writes no other file: the body goes to the labels script on
stdin.

## Results

The skill ends with exactly one result, as the last lines of its reply.

- `done`: `done: <output>`.
- `decision needed`: nothing is written. The reply gives the question, its options and a
  recommendation:

  ```
  decision needed: <question>
  Options: <option A> | <option B>
  Recommendation: <option> - <why>
  ```

  Two questions exist. A bug whose observed behaviour fits two [severity](severity.md) levels: the
  question names both levels and recommends one, with the reason from the reproduction. And the
  formal-model question `draft-design` returns, passed on as it is. The caller adds the answer to
  `decisions` and runs the skill again.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable, or no `output` was passed.
  - `missing design`: `deferred` is not `yes` and no `design` was passed.
  - `output overwrites <input>`: a port is the path of one of the inputs.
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
reproduction.

For a bug, settle the `Severity:` line first, from the [severity table](severity.md) and the observed
behaviour: the level with its reach and a one-line rationale. When the observed behaviour fits two
levels and `decisions` does not settle it, end with `decision needed`. An unconfirmed bug takes the
level the report describes, or `[add severity]`.

### 3. Body

Fill each section of the [issue template](issue-template.md), following its section rules:

- **First line**: `links` with `· Covers: <the requirements>`, for an issue under an epic.
- **Title** and **What to build**: the end-to-end behaviour from the user's point of view, in the
  glossary's vocabulary (from the area notes). A bug's is the fixed behaviour.
- **Current behaviour**: what happens today that makes each criterion false.
  - A **confirmed bug**: the `Severity:` line, then the reproduction's steps, the observed and the
    expected behaviour, and the code path, named by its interfaces.
  - An **unconfirmed bug**: the `Severity:` line, then the restated report under a heading line
    `Unconfirmed:`. Every criterion that depends on a fact the triage notes ask for keeps its
    placeholder.
- **Acceptance criteria**: `AC1`, `AC2`, … under the [EARS rules](ears.md), each false today. One
  derived from a requirement cites it (`AC2 (R5)`), and every requirement the issue covers is cited by at
  least one. Behaviour the parent PRD does not describe yet takes the PRD's next free `R` number, listed
  in `report` as an amendment. A bug adds a `(guard)` for neighbouring behaviour the area notes show at
  risk; a prefactoring slice states, as guards, the behaviour that must stay the same, plus the
  observable change that unblocks the next slice. Add the `Repo DoD` line when the area notes name a
  definition of done.
- **Out of scope**: the adjacent work a reader might assume, the slices of the breakdown that cover the
  rest, and for a bug other defects noticed on the way and any redesign beyond the fix.
- **Sources**: on an issue without an epic, each source and decision a fact came from, and for a bug
  the reproduction: what was run, and when.
- **WSJF**: `Inherits <epic>'s priority.` for a slice the breakdown marks as a task. Otherwise left
  empty, for the `wsjf` block the caller adds.

### 4. Design sections

- **Deferred**: `## Key interfaces` holds only `[add key interfaces]` and `## Testing seams` only
  `[add testing seams]`. Draft no formal model.
- Otherwise, run `draft-design` with `item` set to the slice, the reproduction or `decisions` (whichever
  the issue is drafted from), `prd`, `area-notes`, `adrs`, `formal-model` when passed, `output` at
  `<design>/design.md` and `model` at `<design>/model/`. Its result routes the run:
  - `done`: take its key interfaces, testing seams, rollout and new criteria into the body. A slice's
    approved seams are binding: a seam the draft adds beyond them stays an open choice in the draft.
    A bug's seam is the highest public interface that reaches the wrong behaviour.
  - `decision needed`: end the run with it, as it is.
  - `blocked: <reason>`: end the run `blocked: draft-design: <reason>`.

Every criterion except `Repo DoD` sits under a seam, unless the design is deferred.

### 5. Labels

When `available-labels` was passed, plan the labels by piping the body in:

```bash
node <skill-dir>/scripts/labels.mjs plan --level issue --deferred <yes|no> [--type <type>] \
  --current <current-labels> --available <available-labels> [--map <label-map>] --text - <<'BODY'
<the body>
BODY
```

It prints `add`, `remove` and `missing`: `ready-for-agent`, or `needs-info` while a placeholder is
left in the criteria; `needs-design` instead of `ready-for-agent` when the design is deferred; the
type label; and a missing label it offers to create only when it is `needs-design` or a type label.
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
