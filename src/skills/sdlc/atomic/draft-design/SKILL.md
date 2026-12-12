---
name: draft-design
description: "Draft interfaces, testing seams, rollout, criteria, proposed ADRs and optional formal models for an issue or epic when technical design is requested."
metadata:
  requires: "https://github.com/mattpocock/skills/tree/v1.3.2/skills/engineering/codebase-design"
---

# Draft design

Draft the technical design requested by the caller. Preserve valid approved choices and
focus on the remaining gaps. Always produce a draft on success, even when only documenting
an existing interface or regression seam.

## Requirements

- **`codebase-design`** from `mattpocock/skills` >= v1.3.2, whose vocabulary the draft uses (modules,
  interfaces, depth, seams). This skill's `apm.yml` declares it, but a repo pinning `mattpocock/skills`
  keeps its own pin and subset silently: when needed for drafting but absent, end `blocked: missing codebase-design`.

## Inputs

- **`item`** (required): inline text or file path of what is being designed: an issue, an
  epic's PRD, a slice of an epic, a bug's reproduction report, or proposed scope, criteria and decisions before publication.
- **`gaps`** (optional): inline text or file path with open technical decisions and evidence from the caller.
- **`level`** (optional): `issue` or `epic`; `issue` by default. An epic's draft names implementation
  decisions and requirements where an issue's names key interfaces and criteria.
- **`prd`** (optional): inline text or file path of the parent epic's PRD, or the epic's own when `item`
  is not it.
- **`area-notes`** (optional): inline text or file path of the area notes `survey-area` wrote: where
  reading the code starts.
- **`adrs`** (optional): paths of the accepted ADRs, and those proposed on the branch.
- **`decisions`** (optional): inline text or file path with one `<question> -> <answer> (<who answered>)`
  line per settled answer (last line for a question holds; `(provisional)` holds until a person answers;
  normalized published Markdown: unwrap one code fence, unescape `\` before punctuation). Any other
  non-blank line ends `blocked: decisions is malformed`. The one question this skill returns,
  `Generate a formal model of this design?`, is settled by `yes` or `no`: the **model answer**.
- **`tool`** (optional): the value of the `Formal model:` line; TLA+ when absent.

A missing or unreadable required input ends the run as `blocked: missing <input>`.

## Outputs

Returns the [design draft](#design-draft) inline by default.

- **`output`** (optional): path to write the design draft instead of returning inline.
- **`model`** (optional): directory for the formal model specification, checker configuration/output, and
  `report.md`. Required when the model answer is `yes`.

Writes `output` and `model` only on `done`, overwriting any file at `output` and no other file outside
`model`. A run that ends otherwise removes whatever it wrote into `model`.

## Results

Ends with exactly one result on the last line of its reply.

- `done`: return the draft inline and end `done`, or write it to `output` and end `done: <output>`.
- `decision needed`: when the design involves concurrency, distributed state, a protocol or a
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
  - `missing codebase-design`: drafting needs `codebase-design` and it is missing.
  - `decisions is malformed`: a non-blank line of `decisions` does not match the answer format.
  - `no checker for <tool>`: the modelling tool's checker is not installed (names the install command).

## Steps

### 1. Preconditions

Check in order, ending at the first failure: missing required input; `output` or `model` matching an
input path; malformed `decisions`; model answer of `yes` without `model`.
Confirm `codebase-design` is deployed (`blocked: missing codebase-design` if absent).

### 2. Ground the draft

Read `item`, `gaps`, `prd`, `adrs`, `area-notes` and `decisions`. Locate the affected interfaces
and tests in the code. Use the evidence to constrain the proposal. Flag conflicts and
new decisions under open choices instead of silently changing accepted requirements.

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
