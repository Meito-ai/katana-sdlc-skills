---
name: draft-design
description: "Triage whether an issue's or epic's design is settled, and draft key interfaces, testing seams, EARS criteria, proposed ADRs and optional formal models when not. Use when design may be unsettled."
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/codebase-design"
---

# Draft design

Decide whether an issue's or epic's **design** is already settled; if so, return `Design: settled` with
its rationale immediately. Otherwise draft the design the item is built from: what changes at which
interface, where tests attach, one-off rollout steps, new criteria, proposed ADRs, optional formal model
verification, and open choices with options and recommendations. The skill reads the code and returns the
verdict or draft, leaving edits and history to its caller.

## Requirements

- **`codebase-design`** from `mattpocock/skills` >= v1.3.2, whose vocabulary the draft uses (modules,
  interfaces, depth, seams). This skill's `apm.yml` declares it, but a repo pinning `mattpocock/skills`
  keeps its own pin and subset silently: when not deployed, end `blocked: missing codebase-design`.

## Inputs

- **`item`** (required): inline text or file path of what is being evaluated or designed: an issue, an
  epic's PRD, a slice of an epic, a bug's reproduction report, or the decisions an item is drafted from.
- **`level`** (optional): `issue` or `epic`; `issue` by default. An epic's draft names implementation
  decisions and requirements where an issue's names key interfaces and criteria.
- **`prd`** (optional): inline text or file path of the parent epic's PRD, or the epic's own when `item`
  is not it.
- **`area-notes`** (optional): inline text or file path of the area notes `survey-area` wrote: where
  reading the code starts.
- **`adrs`** (optional): paths of the accepted ADRs, and those proposed on the branch.
- **`label-map`** (optional): `<katana name>=<label>,…`, when the repo names `needs-tech-design`
  otherwise.
- **`decisions`** (optional): inline text or file path with one `<question> -> <answer> (<who answered>)`
  line per settled answer (last line for a question holds; `(provisional)` holds until a person answers;
  normalized published Markdown: unwrap one code fence, unescape `\` before punctuation). Any other
  non-blank line ends `blocked: decisions is malformed`. The one question this skill returns,
  `Generate a formal model of this design?`, is settled by `yes` or `no`: the **model answer**.
- **`tool`** (optional): the value of the `Formal model:` line; TLA+ when absent.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

Returns `Design: settled` with its rationale, or the [design draft](#design-draft), inline by default.

- **`output`** (optional): path to write the verdict or design draft instead of returning inline.
- **`model`** (optional): directory for the formal model specification, checker configuration/output, and
  `report.md`. Required when the model answer is `yes`.

Writes `output` and `model` only on `done`, overwriting any file at `output` and no other file outside
`model`. A run that ends otherwise removes whatever it wrote into `model`.

## Results

Ends with exactly one result on the last line of its reply.

- `done`: returns the verdict or draft inline and ends `done`, or writes it to `output` and ends
  `done: <output>`.
  - When settled: first line `Design: settled`, followed by the rationale.
  - When drafted: first line `Design: needed` with the reason, followed by the design draft (open choices
    included).
- `decision needed`: when design is needed, involves concurrency, distributed state, a protocol or a
  state machine whose invariants tests can't cover well, and `decisions` holds no model answer. Comes
  before drafting; nothing is written.

  ```
  Options: yes | no
  Recommendation: <option> - <why>
  decision needed: Generate a formal model of this design? <the trigger, and what a model would check>
  ```

  The caller adds the answer to `decisions` and runs the skill again. The modelling tool is `tool`, else
  TLA+.
- `blocked`: `blocked: <reason>`:
  - `missing <input>`: a required input is absent or unreadable.
  - `missing model`: the model answer is `yes` and no `model` directory was passed.
  - `output overwrites <input>`: `output` or `model` matches an input file path.
  - `missing codebase-design`: `codebase-design` is not deployed.
  - `decisions is malformed`: a non-blank line of `decisions` does not match the answer format.
  - `no checker for <tool>`: the modelling tool's checker is not installed (names the install command).

## Steps

### 1. Preconditions

Check in order, ending at the first failure: missing required input; `output` or `model` matching an
input path; malformed `decisions`; model answer of `yes` without `model`.

### 2. Read and triage

Read `item`, `prd`, `adrs` and `area-notes`, then read the code down to each testing seam `item` lists
(or where its behaviour lives). Note existing seams and tests as prior art.

When `item` is an existing issue or an epic's PRD (not raw decisions, a slice, or a reproduction report), check
whether its design is already settled:

- **`Design: settled`** holds when ALL are true:
  1. No design placeholder (`[add key interfaces]`, `[add testing seams]`,
     `[add implementation decisions]`, with or without backslash escapes) and no `needs-tech-design`
     label (using `label-map` when passed) remain;
  2. Every testing seam reaches its criteria and exists in today's code or is defined by
     `## Key interfaces` (an epic's `## Implementation decisions`);
  3. No significant decision remains open. Recheck approved choices (patterns, libraries,
     module boundaries and ADR reversals) against current code and ADRs. An approved proposal
     awaiting its ADR commit is settled unless the evidence changed or conflicts.
- If settled, output `Design: settled` and its rationale (inline, or to `output` when passed) and end
  `done` (or `done: <output>`). Stop here.
- Otherwise, retain valid decisions and note only what is open (`Design: needed`: placeholder, uncovered seam, or decision).

When drafting is needed (including when `item` is raw decisions, a slice, or a reproduction report),
confirm `codebase-design` is deployed (`blocked: missing codebase-design` if not) and continue to step 3.

### 3. Formal model question

Decide whether the design involves concurrency, distributed state, a protocol or a state machine whose
invariants tests can't cover well. When it does and `decisions` holds no model answer, end with the
`decision needed` block above. With a model answer of `no` or no trigger, skip step 5.

### 4. Draft

In `codebase-design`'s vocabulary, draft each part of the [design draft](#design-draft):

- **Key interfaces**: delta to types, signatures and config, by interface rather than by file.
- **Testing seams**: each with the criteria verified there. Prefer an existing seam, take the highest
  that reaches the behaviour, use as few as possible, and note prior art.
- **Rollout**: one-off steps a deploy or consumer needs. A repeatable procedure is a knowledge-base doc
  instead, and goes under open choices.
- **New criteria** uncovered by the design, under `draft-spec`'s [EARS rules](../draft-spec/ears.md), as
  the item's next `AC` numbers. With a PRD, each also takes the PRD's next free `R` number, cited
  (`AC4 (R7)`); keep existing numbers intact. An epic's new requirements are `R` numbers only.
- **Proposed ADRs**: one for each decision of significant impact (new pattern, library or module boundary,
  reversal of an accepted ADR, or accepted answer no ADR records yet). Follow the repo's ADR format when
  passed ADRs show one.
- **Open choices**: each decision the inputs do not settle, with options and a recommendation.

### 5. Formal model

Only with a model answer of `yes`: follow [model.md](model.md).

### 6. Emit

Return the draft inline and end `done`, or write it to `output` and end `done: <output>`.

## Design draft

```markdown
Design: needed — <what was open>

## Key interfaces
- `<TypeName>`: <what changes, and why>

## Testing seams
- <seam>: AC1, AC3; prior art: <a similar test>

## Rollout
- <one-off step> | none

## New criteria
- [ ] AC4 (R7). When <trigger>, the <system> shall <response>.

## Proposed ADRs
- <title>: <the decision, its context and the options weighed> | none

## Open choices
- <choice>: <option A> | <option B>. Recommendation: <option> - <why> | none

## Formal model
<the invariants, the check's result and scope, and the criteria they add, from `<model>/report.md`> | none
```

For an epic, `## Key interfaces` is `## Implementation decisions`: the modules built or changed, their
interfaces, schema changes, API contracts and architectural decisions. Open choices travel in the draft
to the caller's gate, each with options and a recommendation.
